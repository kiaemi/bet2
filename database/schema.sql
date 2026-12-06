BEGIN;

CREATE SCHEMA IF NOT EXISTS aviator;

CREATE TABLE IF NOT EXISTS aviator.tracker_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  cycle integer NOT NULL DEFAULT 1,
  cycle_wins integer NOT NULL DEFAULT 0,
  cycle_losses integer NOT NULL DEFAULT 0
    CONSTRAINT tracker_state_nonnegative_loss_streak CHECK (cycle_losses >= 0),
  total_wins bigint NOT NULL DEFAULT 0,
  total_losses bigint NOT NULL DEFAULT 0,
  total_neutral bigint NOT NULL DEFAULT 0
);

LOCK TABLE aviator.tracker_state IN ACCESS EXCLUSIVE MODE;
INSERT INTO aviator.tracker_state DEFAULT VALUES ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS aviator.rounds (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  round_id text NOT NULL UNIQUE,
  multiplier numeric NOT NULL CHECK (multiplier >= 1),
  crash_at timestamptz,
  source_timestamp text,
  observed_at timestamptz NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('win', 'loss', 'neutral')),
  cycle integer NOT NULL,
  cycle_wins integer NOT NULL,
  cycle_losses integer NOT NULL,
  cycle_closed boolean NOT NULL
);

CREATE INDEX IF NOT EXISTS rounds_timeline_idx
  ON aviator.rounds ((COALESCE(crash_at, observed_at)), id);
CREATE INDEX IF NOT EXISTS rounds_outcome_timeline_idx
  ON aviator.rounds (outcome, (COALESCE(crash_at, observed_at)), id);

CREATE TABLE IF NOT EXISTS aviator.collector_status (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  status text NOT NULL CHECK (status IN ('connecting', 'waiting', 'collecting', 'reconnecting', 'stopped')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aviator.collector_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  requested bigint NOT NULL DEFAULT 0,
  handled bigint NOT NULL DEFAULT 0 CHECK (handled <= requested),
  refreshed_at timestamptz
);

INSERT INTO aviator.collector_control DEFAULT VALUES ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION aviator.rebuild_round_scores() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  WITH ordered AS (
    SELECT id, outcome, row_number() OVER (ORDER BY COALESCE(crash_at, observed_at), id) AS position
    FROM aviator.rounds
  ), streaks AS (
    SELECT *, (position - COALESCE(max(position) FILTER (WHERE outcome <> 'loss') OVER (
      ORDER BY position ROWS UNBOUNDED PRECEDING
    ), 0))::integer AS losses
    FROM ordered
  ), cycles AS (
    SELECT *, (1 + count(*) FILTER (WHERE losses = 10) OVER (
      ORDER BY position ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ))::integer AS cycle
    FROM streaks
  ), scores AS (
    SELECT *, (count(*) FILTER (WHERE outcome = 'win') OVER (
      PARTITION BY cycle ORDER BY position ROWS UNBOUNDED PRECEDING
    ))::integer AS wins
    FROM cycles
  )
  UPDATE aviator.rounds r
  SET cycle = s.cycle, cycle_wins = s.wins, cycle_losses = s.losses, cycle_closed = s.losses = 10
  FROM scores s
  WHERE r.id = s.id
    AND (r.cycle, r.cycle_wins, r.cycle_losses, r.cycle_closed)
      IS DISTINCT FROM (s.cycle, s.wins, s.losses, s.losses = 10);

  WITH latest AS (
    SELECT cycle, cycle_wins, cycle_losses, cycle_closed
    FROM aviator.rounds ORDER BY COALESCE(crash_at, observed_at) DESC, id DESC LIMIT 1
  ), totals AS (
    SELECT count(*) FILTER (WHERE outcome = 'win') AS wins,
           count(*) FILTER (WHERE outcome = 'loss') AS losses,
           count(*) FILTER (WHERE outcome = 'neutral') AS neutral
    FROM aviator.rounds
  )
  UPDATE aviator.tracker_state s
  SET cycle = COALESCE(l.cycle + l.cycle_closed::integer, 1),
      cycle_wins = CASE WHEN l.cycle_closed THEN 0 ELSE COALESCE(l.cycle_wins, 0) END,
      cycle_losses = COALESCE(l.cycle_losses, 0),
      total_wins = t.wins, total_losses = t.losses, total_neutral = t.neutral
  FROM totals t LEFT JOIN latest l ON true
  WHERE s.singleton;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'aviator.tracker_state'::regclass
      AND conname = 'tracker_state_cycle_losses_check'
  ) THEN
    ALTER TABLE aviator.tracker_state DROP CONSTRAINT tracker_state_cycle_losses_check;
    ALTER TABLE aviator.tracker_state ADD CONSTRAINT tracker_state_nonnegative_loss_streak CHECK (cycle_losses >= 0);
    PERFORM aviator.rebuild_round_scores();
    DROP INDEX IF EXISTS aviator.rounds_outcome_id_idx;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION aviator.record_round(
  p_round_id text,
  p_multiplier numeric,
  p_crash_at timestamptz,
  p_source_timestamp text,
  p_observed_at timestamptz
) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  current_state aviator.tracker_state%ROWTYPE;
  round_outcome text;
  next_wins integer;
  next_losses integer;
  closed boolean;
  inserted_id bigint;
BEGIN
  SELECT * INTO STRICT current_state
  FROM aviator.tracker_state WHERE singleton FOR UPDATE;

  round_outcome := CASE
    WHEN p_multiplier < 1.4 THEN 'loss'
    WHEN p_multiplier > 1.4 THEN 'win'
    ELSE 'neutral'
  END;
  next_wins := current_state.cycle_wins + (round_outcome = 'win')::integer;
  next_losses := CASE WHEN round_outcome = 'loss' THEN current_state.cycle_losses + 1 ELSE 0 END;
  closed := next_losses = 10;

  INSERT INTO aviator.rounds (
    round_id, multiplier, crash_at, source_timestamp, observed_at,
    outcome, cycle, cycle_wins, cycle_losses, cycle_closed
  ) VALUES (
    p_round_id, p_multiplier, p_crash_at, p_source_timestamp, p_observed_at,
    round_outcome, current_state.cycle, next_wins, next_losses, closed
  ) ON CONFLICT (round_id) DO NOTHING RETURNING id INTO inserted_id;

  IF inserted_id IS NULL THEN
    RETURN false;
  END IF;

  -- The collector can replay a buffered result after a newer round is saved.
  IF EXISTS (
    SELECT 1 FROM aviator.rounds
    WHERE COALESCE(crash_at, observed_at) > COALESCE(p_crash_at, p_observed_at)
  ) THEN
    PERFORM aviator.rebuild_round_scores();
    RETURN true;
  END IF;

  UPDATE aviator.tracker_state SET
    cycle = current_state.cycle + closed::integer,
    cycle_wins = CASE WHEN closed THEN 0 ELSE next_wins END,
    cycle_losses = next_losses,
    total_wins = current_state.total_wins + (round_outcome = 'win')::integer,
    total_losses = current_state.total_losses + (round_outcome = 'loss')::integer,
    total_neutral = current_state.total_neutral + (round_outcome = 'neutral')::integer
  WHERE singleton;

  RETURN true;
END;
$$;

COMMIT;
