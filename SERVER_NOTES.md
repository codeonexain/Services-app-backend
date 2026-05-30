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
