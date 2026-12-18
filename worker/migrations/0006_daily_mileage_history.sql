CREATE TABLE IF NOT EXISTS mileage_snapshots (
  hour_key TEXT PRIMARY KEY NOT NULL,
  odometer_km REAL NOT NULL CHECK (odometer_km >= 0),
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mileage_snapshots_recorded_at ON mileage_snapshots(recorded_at);
