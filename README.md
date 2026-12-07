# Xtensions Africa

Next.js 15 app: the **Media Network** (journalist news digests, Vercel Blob storage) and the **client portal**
(Studio 105.7 bookings, payments, Creator Pass, back office; PostgreSQL). One sign-in for everyone. The build spec is [PORTAL_SPEC.md](PORTAL_SPEC.md).

## Portal setup

Environment variables (portal features switch on when `DATABASE_URL` is set; without it the Media Network runs as before):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `PAYSTACK_SECRET_KEY` | Paystack secret key; also signs/verifies webhooks |
| `SITE_URL` | Public URL, used in emailed links (e.g. `https://xtensions.live`) |
| `SESSION_SECRET` | Signs file-download links (also used by the Media Network) |
| `RESEND_API_KEY`, `MAIL_FROM` | Email. Without a key, emails are logged, not sent |
| `CRON_SECRET` | Protects `/api/cron` |
| `BLOB_READ_WRITE_TOKEN` | Storage for uploads in production |

```
npm install
npm run migrate                          # applies db/migrations/*.sql
node scripts/migrate.mjs --seed          # dev only: placeholder rate card and hours
node scripts/create-staff.mjs "Name" me@example.com admin    # prints a one-time sign-in link
npm run build && npm start
```

Paystack: set the webhook URL to `https://<site>/api/paystack/webhook`.
Schedule `GET /api/cron?task=portal` (with `Authorization: Bearer $CRON_SECRET`) hourly; the daily `all` task also runs it.
Production starts with **no services or opening hours**: add them at `/admin/settings` before opening bookings.

## Tests

Tests need a real PostgreSQL (the overlap constraint and concurrency can't be faked). They use a database whose name contains `test`
and **drop and recreate its schema on every run**.

```
TEST_DATABASE_URL=postgres://postgres@localhost:5432/xtensions_test npm test
```

On Windows run from a path with a capital drive letter (`C:/...`); a lowercase `c:/...` working directory makes Vitest load two copies of itself.
`scripts/smoke.mjs`, `forms-smoke.mjs`, `admin-smoke.mjs`, `admin-forms-smoke.mjs` drive a running app over HTTP (`scripts/mock-paystack.mjs` stands in for Paystack with `PAYSTACK_API_URL=http://localhost:4010`).
