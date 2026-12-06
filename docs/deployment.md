# Deployment, Migration & Recovery Guide


## 1. Non-Destructive Database Migration

All Phase 6 schema additions are **strictly additive** (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`). Existing `supermarketzanzibar_*` tables and rows are never dropped, truncated, or reset.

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

### Step 2: Apply Pending Additive Migrations


You can also run the non-destructive applier manually at any time (works even on legacy Django-origin Neon databases without a baselined `_prisma_migrations` table):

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

- **Application rollback**: Redeploy the previous Git commit / release build. Because all new database columns are nullable and new tables are independent, older builds remain compatible.
- **Database recovery**: Restore from the pre-migration dump if required:
  ```bash
  pg_restore --clean --if-exists --dbname="$DATABASE_URL" backup_YYYYMMDD_HHMMSS.dump
  ```
