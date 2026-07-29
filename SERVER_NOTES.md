# Server Notes

## Production Server
- **Provider**: Hetzner (ubuntu-4gb-nbg1-1)
- **User**: root
- **Project path**: `/root/hojaega/hojaega-backend`

## Docker Containers (Production)
| Container Name           | Image                      | Purpose           | Port        |
|--------------------------|----------------------------|-------------------|-------------|
| `hojaega-backend`        | hojaega-backend-backend    | Backend API       | 3000        |
| `hojaega-backend-db-1`   | postgres:15-alpine         | Production DB     | 5432        |
| `hojaega_caddy`          | caddy:latest               | Reverse Proxy     | 80, 443     |
| `backend-qa`             | hojaega-backend-backend-qa | QA Backend        | 4000        |
| `hojaega-backend-db-qa-1`| postgres:15-alpine         | QA DB             | 5433        |

## Database
- **DB Name**: `hojaega_db`
- **DB User**: `postgres`

## Useful Commands

### Check production DB table structure
```bash
docker exec -it hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "\d service_providers"
```

### Run migration manually (if drift occurs)
```bash
docker exec -it hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "ALTER TABLE service_providers ADD COLUMN IF NOT EXISTS \"cnicFrontPath\" TEXT, ADD COLUMN IF NOT EXISTS \"cnicBackPath\" TEXT;"

## P0 security (deploy checklist)

1. Set `ADMIN_API_KEY` in `.env.prod` / `.env.qa` (required for admin API + Flutter admin panel).
2. Run migrations: `npx prisma migrate deploy` (includes email identity + `login_attempts`).
3. Public `/api/uploads` is removed — admin images: `GET /api/admin/uploads/file/:filename` with `x-admin-key`.
4. `/sms/send` is disabled in production unless `ENABLE_SMS_ROUTE=true`. OTP delivery uses Zoho SMTP (`SMTP_*`), not TextBee.
5. Registration requires consumed **email** OTP within 15 minutes (`GENERIC` purpose after `/api/otp/verify`).
6. Rotate secrets and remove `.env.prod`/`.env.qa` from git tracking: `git rm --cached .env.prod .env.qa`
7. Flutter admin builds: `flutter build apk --dart-define=ADMIN_API_KEY=<same-as-backend>`

## Zoho SMTP (OTP)

Set in `.env.prod` / `.env.qa`:

```
SMTP_HOST=smtp.zoho.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=noreply@yourdomain.com
SMTP_PASS=<zoho-app-password>
SMTP_FROM=Hojaega <noreply@yourdomain.com>
```

Use `smtp.zoho.eu` if the mailbox is on Zoho EU. App-store reviewer bypass: `REVIEWER_TEST_EMAIL` + `REVIEWER_TEST_OTP`.

## P1 JWT auth (deploy checklist)

1. Set `JWT_SECRET` in `.env.prod` / `.env.qa` to a long random string (rotate from placeholder).
2. Sign-in responses (`consumer-signin`, `sp-signin`) return a `token` field (24h JWT).
3. Protected routes require `Authorization: Bearer <token>`:
   - Conversations, messages, notifications, reviews (POST), SP update/delete, user conversation lists
4. Public routes (no token): registration, OTP, sign-in, `sp-list`, `sp-get`, review reads, cities
5. Socket.IO: send `{ token }` on `authenticate` event (not raw userId)
6. Flutter app stores token in SharedPreferences and attaches it via `Network` interceptors

## P2 hardening (deploy checklist)

1. Run migration: `npx prisma migrate deploy` (adds `failedLoginAttempts`, `lockedUntil` on consumers and service providers).
2. Sign-in lockout: 5 failed PIN attempts locks the account for 15 minutes (HTTP 429).
3. Rate limits: sign-in 10/15min/IP; OTP request 3/hour/phone; OTP verify 10/15min/phone; forgot-password 5/hour/phone.
4. Phone numbers normalized to E.164 (`+92...`) on new registrations and OTP records; lookups use exact format variants (no fuzzy `contains`).
5. Uploads: JPEG/PNG/WebP only, max 5 MB per file; CNIC OCR text no longer logged in production.
6. Reviews require an existing conversation between consumer and provider (HTTP 403 otherwise).
7. Postgres port 5432 is not exposed on the host in `docker-compose.prod.yml`; set `POSTGRES_PASSWORD` in `.env.prod`.
8. Deploy workflow avoids `docker compose down`, runs migrate, and waits for `/health` before finishing.

## P3 polish (deploy checklist)

1. **Rotate secrets** — replace placeholders in `.env.prod` / `.env.qa` (`JWT_SECRET`, `ADMIN_API_KEY`, `POSTGRES_PASSWORD`, `TEXTBEE_API_KEY`). Use `.env.prod.example` as a template.
2. **Untrack env files from git:** `git rm --cached .env.prod .env.qa` (files stay on disk; already in `.gitignore`).
3. Run migrations: `npx prisma migrate deploy` (normalizes all `contactNo` to E.164; adds lockout columns if pending).
4. **Swagger** is disabled in production unless `ENABLE_SWAGGER=true`.
5. **Rate limits** added for `/api/admin` (60/15min) and `/sms` (10/hour).
6. **Admin audit log** — JSON lines with `type: "admin_audit"` for consumer/SP views, CNIC file access, etc. Pipe `docker logs` to your log store.
7. **Reviews** now require at least one message in the conversation (not just an empty chat).
8. **QA Docker** — `docker-compose.qa.yml` no longer exposes Postgres on host; uses env-based password.
11. **`.env.prod` on server** — not in git. After `git pull`, the file stays on disk only if it already existed locally. If missing, recreate from `.env.prod.example` before deploy. Deploy workflow fails fast if `.env.prod` is absent.
9. **CORS** middleware runs before routes in dev and prod.
10. Run `npm audit` periodically; remove unused NestJS test artifacts.

### Add lastLoginAt columns manually (if drift occurs)
```bash
docker exec -it hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "ALTER TABLE consumers ADD COLUMN IF NOT EXISTS \"lastLoginAt\" TIMESTAMP; ALTER TABLE service_providers ADD COLUMN IF NOT EXISTS \"lastLoginAt\" TIMESTAMP;"
```

### Check Prisma migration status
```bash
docker exec -it hojaega-backend npx prisma migrate status
```

### View backend logs
```bash
docker logs hojaega-backend --tail 100
```

### Redeploy manually
```bash
cd /root/hojaega/hojaega-backend
git pull origin main
docker compose -f docker-compose.prod.yml down
docker compose -f docker-compose.prod.yml build --no-cache
docker compose -f docker-compose.prod.yml up -d
docker system prune -f
```

## Deployment
- Automatic via GitHub Actions on push to `main`
- Workflow: `.github/workflows/deploy-prod.yml`
- **Migration strategy**: migrations run in a dedicated `migrate` docker-compose service that exits cleanly before the `backend` service starts. This prevents the app from crashing if a migration fails — the migration failure is isolated and visible in logs without taking down the backend.
- Startup order: `db` (healthy) → `migrate` (completed successfully) → `backend` (starts)
- The `backend` container only runs `node dist/index.prod.js` — no migration logic inside it.

## Website (hojaega.pk static site)

> **Cutover order:** update Caddy to serve `/root/hojaega/hojaega-site` **before** deploying a backend build that no longer contains marketing HTML. Otherwise `hojaega.pk` pages will 404 until Caddy is fixed.

Marketing/legal/analytics HTML is **not** served by the backend anymore.

| Item | Value |
|------|--------|
| Local repo | `F:/Desktop/Projects/Website/hojaega-site` |
| Server path | `/root/hojaega/hojaega-site` |
| Caddy mount | `/root/hojaega/hojaega-site` → `/srv/hojaega-site` (read-only) |
| Deploy workflow | website repo `.github/workflows/deploy-prod.yml` (git pull only) |
| Example Caddyfile | website repo `Caddyfile.example` |
| Example Caddy compose | website repo `docker-compose.caddy.example.yml` |

**Caddy responsibilities**
- `file_server` for static pages (`/`, `/about.html`, `/delete-account.html`, `/analytics`, …)
- `rewrite /` → `/coming-soon.html` until launch
- `reverse_proxy` `/api*`, `/socket.io*`, `/health` → `hojaega-backend:3000`

**One-time cutover on the server**
```bash
git clone <hojaega-site-github-url> /root/hojaega/hojaega-site
# 1) Update Caddyfile from Caddyfile.example
# 2) Mount site volume on hojaega_caddy
# 3) docker exec hojaega_caddy caddy reload --config /etc/caddy/Caddyfile
# 4) Verify https://hojaega.pk/ and https://hojaega.pk/api/ (or /health)
# 5) Then deploy backend without marketing public assets
```

**GitHub secrets on the website repo:** `SERVER_HOST`, `SERVER_USER`, `SSH_PRIVATE_KEY`, optional `SERVER_PORT`.

Backend still owns `public/uploads` (CNIC / profile images via Docker volume `uploads`).

## Root Cause: Why Migrations Sometimes Fail on Production

### The core problem
When the app container starts, `index.prod.ts` runs:
```
npx prisma migrate deploy → then starts the Node server
```
`prisma migrate deploy` applies **only** migrations that are listed in `prisma/migrations/` but are **not yet recorded** in the `_prisma_migrations` table in the database.

**Schema drift** happens when the actual database schema and Prisma's migration history get out of sync. This occurs in two ways:

#### Scenario A — Column/table already exists but migration not recorded
Someone (or a previous crash-recovery) manually ran `ALTER TABLE` directly on the production DB, so the column exists in the DB. When Prisma later tries to apply the migration that adds the same column, it crashes with:
```
P3018: column "X" of relation "Y" already exists
```
The container dies. You cannot `docker exec` into it.

#### Scenario B — Migration recorded but schema not updated
The migration row exists in `_prisma_migrations` (possibly with a null `finished_at` from a past failed attempt), but the actual DDL never ran. Prisma thinks it's applied and skips it. The column is missing silently.

#### Scenario C — Migration file exists locally but was never deployed
You ran `prisma migrate dev` locally, pushed the code, but the server's `_prisma_migrations` table is missing those rows. On next deploy, Prisma will try to apply them. If the schema already matches (you fixed manually), you get P3018. If schema doesn't match yet, Prisma applies it correctly — this is the happy path.

### Why the DB and migration history diverge
- Manual `ALTER TABLE` commands run directly on the server DB without a corresponding Prisma migration
- Container crashes mid-migration (partial apply — `started_at` recorded, `finished_at` null)
- Migrations applied on local dev but the prod DB was separately set up from a dump or manually
- A `docker compose down -v` (volume wipe) erases the DB and all migration history, forcing a full replay

---

## Known Issues & Fixes

### Issue 1: P3018 — column already exists (container crashes on startup)

**Symptom:** `docker logs hojaega-backend` shows `P3018` error. Container exits immediately.

**Decision tree:**
```
Does the column/table already exist in the DB?
    │
    ├─ YES → Schema is already correct. Just mark the migration as applied:
    │        → Insert into _prisma_migrations (see command below)
    │        → Restart containers
    │
    └─ NO  → Schema is missing the change. You have 2 options:
             Option A (preferred): run ALTER TABLE manually to match migration SQL, then mark applied
             Option B: delete the failing migration row from _prisma_migrations (if it has null finished_at)
                       so Prisma retries it cleanly next deploy
```

**Check if column exists:**
```bash
docker exec -i hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "
SELECT column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name='<table>' AND column_name='<column>';"
```

**Check if table exists:**
```bash
docker exec -i hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "SELECT to_regclass('public.<table_name>');"
```
→ Returns the table name if it exists, or empty row if it does not.

**Mark migration as applied (when schema already matches):**
```bash
docker exec -i hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "
INSERT INTO \"_prisma_migrations\" (id, migration_name, checksum, finished_at, logs, rolled_back_at, applied_steps_count, started_at)
SELECT gen_random_uuid(), '<migration_name>', '', now(), '', NULL, 0, now()
WHERE NOT EXISTS (SELECT 1 FROM \"_prisma_migrations\" WHERE migration_name = '<migration_name>');"
```
Replace `<migration_name>` with the exact name from the error (e.g. `20260530114820_add_last_login_at`).

**Remove a failed/partial migration row (null finished_at) so Prisma retries it:**
```bash
docker exec -i hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "
DELETE FROM \"_prisma_migrations\" WHERE migration_name = '<migration_name>' AND finished_at IS NULL;"
```

### Issue 2: Migration exists in repo but missing from production _prisma_migrations

**Symptom:** Locally you have a migration folder but the server's `_prisma_migrations` has no row for it. No crash — Prisma just tries to apply it on next deploy.

- If the schema **already reflects the change** (manually applied): mark it as applied (command above). Otherwise Prisma will crash with P3018.
- If the schema **does not reflect the change** (was never applied): this is fine — Prisma will apply it correctly on next deploy. No action needed.

**Check all migrations and their status on production:**
```bash
docker exec -i hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "
SELECT migration_name, started_at, finished_at FROM \"_prisma_migrations\" ORDER BY started_at;"
```

### Issue 3: Duplicate rows in _prisma_migrations for the same migration

**This is normal.** A row with `finished_at = NULL` means a previous attempt started but crashed. The row with a non-null `finished_at` means it eventually succeeded. Prisma uses the row with the latest non-null `finished_at` as the applied state. No action needed.

---

## Golden Rules (to avoid drift)

1. **Never run `ALTER TABLE` directly on production for a change that has (or will have) a Prisma migration.** Pick one method and stick to it.
2. **Always run `prisma migrate dev` locally** to generate migration files before pushing schema changes.
3. **Always back up the DB** before deploying destructive migrations (DROP TABLE, DROP COLUMN).
4. If you must do emergency manual DDL on prod, immediately also mark the corresponding migration as applied (INSERT into `_prisma_migrations`) so Prisma doesn't try to re-apply it later.
5. **Never use `docker compose down -v`** in production unless you intend to wipe the database. Use `docker compose down` (no `-v`) to preserve data volumes.

## Safe deploy & backup (recommended)

- Always back up the database before running destructive migrations (dropping columns) in production.
- Quick DB dump (on server):

```bash
docker exec -i hojaega-backend-db-1 pg_dump -U postgres hojaega_db > /root/hojaega/backup_$(date +%F_%T).sql
```

- Recommended rollout to remove columns safely:

1. Create and test migration locally (prisma migrate dev) and review generated SQL.
2. Create a database backup (see command above).
3. Deploy to production (GitHub Actions or manual deploy). On the server the startup `npx prisma migrate deploy` will apply the migration.
4. If migration fails because of drift (P3018), follow the documented resolve steps (insert migration record or run an ALTER TABLE to match the migration).

- If you prefer to keep historical data, create an archive table before dropping columns:

```sql
CREATE TABLE IF NOT EXISTS service_providers_subscription_archive AS
SELECT id, subscriptionStartDate, subscriptionEndDate, is_payment, expiryWarningNotified FROM service_providers;

ALTER TABLE service_providers DROP COLUMN IF EXISTS subscriptionStartDate;
ALTER TABLE service_providers DROP COLUMN IF EXISTS subscriptionEndDate;
ALTER TABLE service_providers DROP COLUMN IF EXISTS is_payment;
ALTER TABLE service_providers DROP COLUMN IF EXISTS expiryWarningNotified;
```

This preserves historical subscription values while removing live columns.

### Payment data archive (before dropping `service_provider_payments`)

If you want to preserve payment records, run this on the server before deploying the migration that drops the payments table:

```bash
docker exec -it hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "CREATE TABLE IF NOT EXISTS service_provider_payments_archive AS TABLE service_provider_payments;"
```

Migration note: a migration named `20260530125402_drop_payments_table` was created to remove the `service_provider_payments` table — ensure you have a backup or have archived data before deploying.
