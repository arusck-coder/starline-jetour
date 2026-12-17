# Jetour Connect API Worker

This Worker keeps StarLine credentials off the public GitHub Pages site.

## Required Worker secrets

Configure these as Cloudflare Worker **Secrets**, never as [vars] or committed files:
- STARLINE_APP_ID
- STARLINE_APP_SECRET
- STARLINE_LOGIN
- STARLINE_PASSWORD
- APP_ACCESS_KEY (a long random private key used by the app)

Set ALLOWED_ORIGIN to https://arusck-coder.github.io.

## Hourly telemetry history (Cloudflare D1)

The Worker collects battery voltage and engine temperature once per hour using a Cron Trigger, even when the app is closed. It also stores readings whenever the app requests /api/status. The last 30 days are retained; /api/battery-history?hours=24 returns hourly samples with `voltage` and `engineTemperature` fields.

The Worker also imports StarLine's device event journal (`POST /json/v2/device/{device_id}/events`) and resolves event names through the official event library (`GET /json/v3/library/events`). Events are deduplicated and retained for 90 days in D1; `/api/events?days=30` serves the app's Events tab.

One-time Cloudflare setup:
1. Create a D1 database named `jetour-battery-history`.
2. Apply `migrations/0001_battery_readings.sql`, `migrations/0002_engine_temperature.sql`, and `migrations/0003_starline_events.sql` using the D1 console or Wrangler.
3. Copy the D1 database ID into the `[[d1_databases]]` binding in `wrangler.toml`, with binding name `DB`.
4. Deploy the Worker with the existing secrets and the Cron Trigger from `wrangler.toml`.

Until D1 is bound and the migration is applied, the hourly scheduled collector cannot persist readings. The normal StarLine status endpoint remains usable; the app falls back to local history.
