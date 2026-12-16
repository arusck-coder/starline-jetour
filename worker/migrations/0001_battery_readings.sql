CREATE TABLE IF NOT EXISTS battery_readings (
  hour_key TEXT PRIMARY KEY NOT NULL,
  voltage REAL NOT NULL,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_battery_readings_hour ON battery_readings(hour_key);
