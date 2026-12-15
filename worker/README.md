# Jetour Connect API Worker

This Worker keeps StarLine credentials off the public GitHub Pages site. It currently exposes read-only status at GET /api/status.

Configure these as Cloudflare Worker **Secrets**, never as [vars] or committed files:
- STARLINE_APP_ID
- STARLINE_APP_SECRET
- STARLINE_LOGIN
- STARLINE_PASSWORD
- APP_ACCESS_KEY (a long random private key used by the app)

Set ALLOWED_ORIGIN to https://arusck-coder.github.io. Deploy with Wrangler after creating a Cloudflare Workers account. The frontend is not connected until the Worker URL and private access key are configured in the app.

The API flow follows StarLine's published auth examples. No credentials or response payloads are logged. Commands are intentionally not exposed yet; first validate read-only status.
