BEGIN;

CREATE SCHEMA IF NOT EXISTS aviator;

CREATE TABLE IF NOT EXISTS aviator.tracker_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  cycle integer NOT NULL DEFAULT 1,
  cycle_wins integer NOT NULL DEFAULT 0,
  cycle_losses integer NOT NULL DEFAULT 0 CHECK (cycle_losses BETWEEN 0 AND 9),
  total_wins bigint NOT NULL DEFAULT 0,
  total_losses bigint NOT NULL DEFAULT 0,
  total_neutral bigint NOT NULL DEFAULT 0
);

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

CREATE INDEX IF NOT EXISTS rounds_outcome_id_idx ON aviator.rounds (outcome, id DESC);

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
  next_losses := current_state.cycle_losses + (round_outcome = 'loss')::integer;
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

  UPDATE aviator.tracker_state SET
    cycle = current_state.cycle + closed::integer,
    cycle_wins = CASE WHEN closed THEN 0 ELSE next_wins END,
    cycle_losses = CASE WHEN closed THEN 0 ELSE next_losses END,
    total_wins = current_state.total_wins + (round_outcome = 'win')::integer,
    total_losses = current_state.total_losses + (round_outcome = 'loss')::integer,
    total_neutral = current_state.total_neutral + (round_outcome = 'neutral')::integer
  WHERE singleton;

  RETURN true;
END;
$$;

COMMIT;
