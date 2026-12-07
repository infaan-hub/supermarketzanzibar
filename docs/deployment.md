# Deployment, Migration & Recovery Guide


## 1. Database Migration

Schema migrations are idempotent (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`) and never reset or truncate store data. The retired-feature cleanups (customer, supplier/procurement) are the one exception: guarded drops that remove only the retired tables/columns and supplier-role accounts.

### Step 1: Take a Database Backup First

Before applying migrations on production, back up PostgreSQL using the included backup script or `pg_dump`:

```powershell
# Using included backup helper (requires DATABASE_URL in environment)
python scripts/backup_postgres.py
```

Or directly via PostgreSQL tools:

```bash
pg_dump "$DATABASE_URL" --format=custom --file="backup_$(date +%Y%m%d_%H%M%S).dump"
```

### Step 2: Apply Pending Migrations


You can also run the idempotent schema applier manually at any time (works even on legacy Django-origin Neon databases without a baselined `_prisma_migrations` table):

```bash
npm run prisma:deploy:safe
npx prisma generate
```

Or on a Prisma-baselined database:

```bash
npx prisma migrate deploy
npx prisma generate
```

Never run `prisma migrate reset` or `prisma db push --force-reset` against a production database.

## 2. Environment Variables

Ensure the following variables are configured in your hosting environment (never commit `.env` files to Git):

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string (Neon / RDS / self-hosted, with `sslmode=require` in production). |
| `JWT_SECRET` | Yes | Strong random secret (≥ 32 chars) for access & refresh JWT signing. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | Enables digital email receipts on POS checkout. |

## 4. Production Build & Startup

```bash
npm ci
npx prisma generate
npm run build
npm run start
```

### Diagnostics & Database Health Check

Verify database connectivity, timezone, and SMTP status as an authenticated administrator at:

```text
GET /api/settings
```


1. Sign in as an `admin` or `manager`.

## 5. Rollback & Recovery

- **Application rollback**: Redeploy the previous Git commit / release build. Because additive migrations only add nullable columns and independent tables, older builds remain compatible with them; the customer/supplier cleanup migrations are destructive, so rolling back past them also requires restoring the pre-migration database dump for the removed feature.
- **Database recovery**: Restore from the pre-migration dump if required:
  ```bash
  pg_restore --clean --if-exists --dbname="$DATABASE_URL" backup_YYYYMMDD_HHMMSS.dump
  ```
