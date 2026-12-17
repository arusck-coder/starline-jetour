CREATE TABLE IF NOT EXISTS warmup_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('requested','running','finished')),
  requested_at TEXT NOT NULL,
  started_at TEXT,
  stopped_at TEXT,
  planned_minutes INTEGER NOT NULL,
  engine_temperature_start REAL,
  engine_temperature_end REAL,
  battery_voltage_start REAL,
  battery_voltage_end REAL
);
CREATE INDEX IF NOT EXISTS idx_warmup_sessions_requested_at ON warmup_sessions(requested_at);
