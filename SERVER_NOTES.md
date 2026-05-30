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
```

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
- Workflow: `.github/workflows/deploy.yml`
- **Migration strategy**: migrations run in a dedicated `migrate` docker-compose service that exits cleanly before the `backend` service starts. This prevents the app from crashing if a migration fails — the migration failure is isolated and visible in logs without taking down the backend.
- Startup order: `db` (healthy) → `migrate` (completed successfully) → `backend` (starts)
- The `backend` container only runs `node dist/index.prod.js` — no migration logic inside it.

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
