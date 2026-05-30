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
- On startup: runs `npx prisma migrate deploy` then `node dist/index.prod.js`

## Known Issues
- Prisma migrate status may show "up to date" even when actual DB columns are missing (schema drift)
  - Fix: run the ALTER TABLE command manually (see above)

- If a column was added manually (ALTER TABLE) before the Prisma migration runs, the container will **crash on startup** with error `P3018: column already exists`
  - The container will be dead so you cannot `docker exec` into it
  - Fix: insert the migration record directly into the DB container, then restart the app:
    ```bash
    docker exec -it hojaega-backend-db-1 psql -U postgres -d hojaega_db -c "INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count) SELECT gen_random_uuid(), 'resolved', NOW(), '<migration_name>', NULL, NULL, NOW(), 1 WHERE NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '<migration_name>');"
    docker compose -f docker-compose.prod.yml up -d
    docker logs hojaega-backend --tail 30
    ```
  - Replace `<migration_name>` with the failing migration name shown in the error logs (e.g. `20260530114820_add_last_login_at`)
  - Root cause: always use `prisma migrate deploy` (auto-deploy) OR `ALTER TABLE` — never both for the same column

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
