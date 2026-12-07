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
ALTER TABLE aviator.tracker_state
  ADD COLUMN IF NOT EXISTS round_sequence_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS start_after_round bigint,
  ADD COLUMN IF NOT EXISTS round_score_version smallint NOT NULL DEFAULT 0;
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

ALTER TABLE aviator.rounds
  ADD COLUMN IF NOT EXISTS total_wins bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS provider_sequence bigint,
  ADD COLUMN IF NOT EXISTS round_order numeric GENERATED ALWAYS AS (
    COALESCE(provider_sequence::numeric, extract(epoch FROM COALESCE(crash_at, observed_at) AT TIME ZONE 'UTC'))
  ) STORED;

CREATE INDEX IF NOT EXISTS rounds_order_idx ON aviator.rounds (round_order, id);
CREATE INDEX IF NOT EXISTS rounds_outcome_order_idx ON aviator.rounds (outcome, round_order, id);
DROP INDEX IF EXISTS aviator.rounds_timeline_idx;
DROP INDEX IF EXISTS aviator.rounds_outcome_timeline_idx;

DO $$
BEGIN
  IF to_regclass('aviator.multiplier_counts') IS NULL THEN
    LOCK TABLE aviator.rounds IN SHARE ROW EXCLUSIVE MODE;
    CREATE TABLE aviator.multiplier_counts (
      multiplier numeric PRIMARY KEY,
      occurrences bigint NOT NULL CHECK (occurrences >= 0)
    );
    INSERT INTO aviator.multiplier_counts (multiplier, occurrences)
    SELECT multiplier, count(*) FROM aviator.rounds GROUP BY multiplier;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS multiplier_counts_repeats_idx
  ON aviator.multiplier_counts (occurrences DESC, multiplier)
  WHERE occurrences > 1;

CREATE OR REPLACE FUNCTION aviator.sync_multiplier_counts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    TRUNCATE aviator.multiplier_counts;
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.multiplier = OLD.multiplier THEN RETURN NULL; END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE aviator.multiplier_counts SET occurrences = occurrences - 1 WHERE multiplier = OLD.multiplier;
    DELETE FROM aviator.multiplier_counts WHERE multiplier = OLD.multiplier AND occurrences = 0;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    INSERT INTO aviator.multiplier_counts AS counts (multiplier, occurrences) VALUES (NEW.multiplier, 1)
    ON CONFLICT (multiplier) DO UPDATE SET occurrences = counts.occurrences + 1;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE TRIGGER rounds_multiplier_counts
  AFTER INSERT OR UPDATE OF multiplier OR DELETE ON aviator.rounds
  FOR EACH ROW EXECUTE FUNCTION aviator.sync_multiplier_counts();

CREATE OR REPLACE TRIGGER rounds_clear_multiplier_counts
  AFTER TRUNCATE ON aviator.rounds
  FOR EACH STATEMENT EXECUTE FUNCTION aviator.sync_multiplier_counts();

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
    SELECT id, CASE WHEN multiplier <= 1.4 THEN 'loss' ELSE 'win' END AS outcome,
           provider_sequence, lag(provider_sequence) OVER timeline AS prior_sequence,
           row_number() OVER timeline AS position
    FROM aviator.rounds
    WINDOW timeline AS (ORDER BY round_order, id)
  ), streaks AS (
    SELECT *, (position - COALESCE(max(CASE
      WHEN outcome = 'win' THEN position
      WHEN provider_sequence - prior_sequence > 1 THEN position - 1
    END) OVER (ORDER BY position ROWS UNBOUNDED PRECEDING), 0))::integer AS losses,
    count(*) FILTER (WHERE outcome = 'win') OVER (ORDER BY position ROWS UNBOUNDED PRECEDING) AS total_wins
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
  SET outcome = s.outcome, cycle = s.cycle, cycle_wins = s.wins,
      cycle_losses = s.losses, cycle_closed = s.losses = 10, total_wins = s.total_wins
  FROM scores s
  WHERE r.id = s.id
    AND (r.outcome, r.cycle, r.cycle_wins, r.cycle_losses, r.cycle_closed, r.total_wins)
      IS DISTINCT FROM (s.outcome, s.cycle, s.wins, s.losses, s.losses = 10, s.total_wins);

  WITH latest AS (
    SELECT cycle, cycle_wins, cycle_losses, cycle_closed
    FROM aviator.rounds ORDER BY round_order DESC, id DESC LIMIT 1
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
    DROP INDEX IF EXISTS aviator.rounds_outcome_id_idx;
  END IF;
  IF (SELECT round_score_version FROM aviator.tracker_state WHERE singleton) = 0 THEN
    PERFORM aviator.rebuild_round_scores();
    UPDATE aviator.tracker_state SET round_score_version = 1 WHERE singleton;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION aviator.enable_round_sequence() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  enabled boolean;
BEGIN
  SELECT round_sequence_enabled INTO STRICT enabled FROM aviator.tracker_state WHERE singleton FOR UPDATE;
  IF enabled THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM aviator.rounds WHERE round_id !~ '^[0-9]{1,18}$') THEN
    RAISE EXCEPTION 'This history contains non-numeric round IDs';
  END IF;
  UPDATE aviator.rounds SET provider_sequence = round_id::bigint;
  PERFORM aviator.rebuild_round_scores();
  UPDATE aviator.tracker_state SET round_sequence_enabled = true WHERE singleton;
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
  inserted_order numeric;
  sequence_number bigint;
  latest_sequence bigint;
  latest_order numeric;
BEGIN
  SELECT * INTO STRICT current_state
  FROM aviator.tracker_state WHERE singleton FOR UPDATE;

  IF current_state.round_sequence_enabled THEN
    sequence_number := p_round_id::bigint;
    IF sequence_number <= current_state.start_after_round THEN RETURN false; END IF;
  END IF;

  SELECT provider_sequence, round_order INTO latest_sequence, latest_order
  FROM aviator.rounds ORDER BY round_order DESC, id DESC LIMIT 1;

  round_outcome := CASE WHEN p_multiplier <= 1.4 THEN 'loss' ELSE 'win' END;
  next_wins := current_state.cycle_wins + (round_outcome = 'win')::integer;
  next_losses := CASE WHEN round_outcome = 'loss' THEN current_state.cycle_losses + 1 ELSE 0 END;
  IF round_outcome = 'loss' AND sequence_number - latest_sequence > 1 THEN next_losses := 1; END IF;
  closed := next_losses = 10;

  INSERT INTO aviator.rounds (
    round_id, multiplier, crash_at, source_timestamp, observed_at,
    outcome, cycle, cycle_wins, cycle_losses, cycle_closed, total_wins, provider_sequence
  ) VALUES (
    p_round_id, p_multiplier, p_crash_at, p_source_timestamp, p_observed_at,
    round_outcome, current_state.cycle, next_wins, next_losses, closed,
    current_state.total_wins + (round_outcome = 'win')::integer, sequence_number
  ) ON CONFLICT (round_id) DO NOTHING RETURNING id, round_order INTO inserted_id, inserted_order;

  IF inserted_id IS NULL THEN
    IF sequence_number IS NOT NULL AND p_crash_at IS NOT NULL THEN
      UPDATE aviator.rounds SET crash_at = p_crash_at, source_timestamp = p_source_timestamp
      WHERE round_id = p_round_id AND crash_at IS NULL;
    END IF;
    RETURN false;
  END IF;

  -- The collector can replay a buffered result after a newer round is saved.
  IF inserted_order < latest_order THEN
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
