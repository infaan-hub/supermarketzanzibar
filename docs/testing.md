# Testing & Verification Strategy


## 1. Verification Commands

Run all checks from the project root (`E:\supermarketzanzibar`):

```powershell
# 1. Validate Prisma schema (pass DATABASE_URL if running offline without .env)
$env:DATABASE_URL = "postgresql://placeholder:placeholder@localhost:5432/supermarketzanzibar"
npx prisma validate

# 2. Strict TypeScript check
npm run typecheck

# 3. ESLint static analysis
npm run lint

# 4. Vitest automated test suites
npm test

# 5. Production Next.js build (verifies App Router pages, dynamic imports, and Route Handlers)
npm run build
```

## 2. Automated Test Suites (`tests/`)

| Test File | Coverage |
|---|---|
| `tests/dashboard-timezone.test.ts` | Verifies Africa/Dar_es_Salaam business timezone bucketing for `today`, `week`, `month`, and `year` periods. |
| `tests/visual-item-detection.test.ts` | Verifies camera visual item counter motion-stability and debounce detection logic. |

## 3. Manual End-to-End Verification Checklist (With Live PostgreSQL)

Once `DATABASE_URL` points to your PostgreSQL instance and `npx prisma migrate deploy` has run:

6. **WebGL Fallback & Quality**: Toggle **Low / Balanced / High** graphics quality and **2D Floorplan** mode to confirm responsive operation on low-power devices.

## 4. Honest Limitations

- Live PostgreSQL transaction/concurrency integration tests are not executed in the offline sandbox because no live `.env` / `DATABASE_URL` is configured locally. All transaction guards, conditional stock decrements, and idempotency paths are statically type-checked against Prisma Client and verified by schema validation + build.
- Browser WebGL rendering and GPU frame-rate profiling should be verified visually in Chrome/Edge DevTools after running `npm run dev` or deploying.
