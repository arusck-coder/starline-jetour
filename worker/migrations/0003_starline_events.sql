CREATE TABLE IF NOT EXISTS starline_events (
  event_key TEXT PRIMARY KEY NOT NULL,
  event_timestamp INTEGER NOT NULL,
  event_id INTEGER NOT NULL,
  group_id INTEGER,
  description TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_starline_events_timestamp ON starline_events(event_timestamp);
