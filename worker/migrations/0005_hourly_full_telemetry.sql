DROP INDEX IF EXISTS idx_battery_readings_hour;
CREATE TABLE battery_readings_new (
  hour_key TEXT PRIMARY KEY NOT NULL,
  voltage REAL,
  cabin_temperature REAL,
  engine_temperature REAL,
  recorded_at TEXT NOT NULL
);
INSERT INTO battery_readings_new (hour_key, voltage, engine_temperature, recorded_at)
SELECT hour_key, voltage, NULL, engine_temperature, recorded_at FROM battery_readings;
DROP TABLE battery_readings;
ALTER TABLE battery_readings_new RENAME TO battery_readings;
CREATE INDEX idx_battery_readings_hour ON battery_readings(hour_key);
