#!/usr/bin/env node
// Idempotent schema applier run during production deploys
// (`npm run build`) or manually (`npm run prisma:deploy:safe`).
//
// Reads the exact idempotent SQL in the migrations below (additive setup
// plus the approved destructive cleanups that remove retired features) and
// executes each statement safely without requiring a baselined
// `_prisma_migrations` table on legacy Django-origin Neon databases. Skips
// cleanly during offline/placeholder builds.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationPaths = [
  path.resolve(
    __dirname,
    "../prisma/migrations/20261102000000_add_product_barcodes/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261205000000_add_barcode_sold_state/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261205010000_add_supermarkets/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261205020000_add_product_supermarket/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261206000000_add_category_supermarket/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261206020000_remove_customer_feature/migration.sql",
  ),
  // Retired-feature cleanup (destructive but idempotent/guarded) must run
  // before the demo-data cleanup below, which no longer references the
  // dropped procurement tables.
  path.resolve(
    __dirname,
    "../prisma/migrations/20261206030000_remove_supplier_feature/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261206040000_add_notifications/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261206050000_add_push_subscriptions/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261207000000_add_supermarket_subscription/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261207010000_add_performance_indexes/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261207020000_add_login_lockout/migration.sql",
  ),
  path.resolve(
    __dirname,
    "../prisma/migrations/20261207030000_add_last_login_device/migration.sql",
  ),
  // Per-product printed barcode card size (30x20mm or 40x25mm).
  path.resolve(
    __dirname,
    "../prisma/migrations/20261210010000_add_barcode_label_size/migration.sql",
  ),
  // Compact per-unit printed codes; old long codes are kept as legacy aliases.
  path.resolve(
    __dirname,
    "../prisma/migrations/20261210020000_add_short_unit_barcodes/migration.sql",
  ),
  // Data cleanup runs after the additive schema and is idempotent (matches
  // nothing once done).
  path.resolve(
    __dirname,
    "../prisma/migrations/20261206010000_remove_demo_products/migration.sql",
  ),
  // RLS must run after every table above exists, so it is registered last.
  path.resolve(
    __dirname,
    "../prisma/migrations/20261209000000_apply_row_level_security/migration.sql",
  ),
  // Corrective SELECT policies for INSERT ... RETURNING under RLS.
  path.resolve(
    __dirname,
    "../prisma/migrations/20261209010000_fix_rls_returning_policies/migration.sql",
  ),
  // Additional load indexes for hot query paths.
  path.resolve(
    __dirname,
    "../prisma/migrations/20261209020000_add_load_indexes/migration.sql",
  ),
];

function isUsableDatabaseUrl(url) {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith("postgres://") && !trimmed.startsWith("postgresql://")) {
    return false;
  }
  if (trimmed.includes("placeholder:placeholder")) return false;
  return true;
}

/**
 * Split a PostgreSQL migration file into individual statements while keeping
 * `DO $$ ... $$;` dollar-quoted blocks intact.
 */
function splitSqlStatements(sql) {
  const statements = [];
  let current = "";
  let inDollarQuote = false;
  const lines = sql.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!inDollarQuote && (trimmed === "" || trimmed.startsWith("--"))) {
      continue;
    }

    const dollarMatches = rawLine.match(/\$\$/g);
    if (dollarMatches && dollarMatches.length % 2 === 1) {
      inDollarQuote = !inDollarQuote;
    }

    current += `${rawLine}\n`;

    if (!inDollarQuote && trimmed.endsWith(";")) {
      const cleaned = current.trim().replace(/;$/, "").trim();
      if (cleaned) statements.push(cleaned);
      current = "";
    }
  }

  const tail = current.trim().replace(/;$/, "").trim();
  if (tail) statements.push(tail);
  return statements;
}

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (!isUsableDatabaseUrl(dbUrl)) {
    console.log(
      "[ensure-schema] Skipping schema sync (no live DATABASE_URL configured).",
    );
    return;
  }

  const statements = migrationPaths.flatMap((migrationPath) =>
    splitSqlStatements(fs.readFileSync(migrationPath, "utf8")).map((sql) => ({
      sql,
      source: path.basename(path.dirname(migrationPath)),
    })),
  );
  const prisma = new PrismaClient();

  try {
    console.log(
      `[ensure-schema] Applying ${statements.length} idempotent schema statements...`,
    );
    let failures = 0;
    for (const [index, statement] of statements.entries()) {
      try {
        await prisma.$executeRawUnsafe(statement.sql);
      } catch (error) {
        // Keep going: one failed statement must never block later,
        // independent migrations (this masked the notifications tables
        // when the supplier cleanup hit a dependent-FK error).
        failures += 1;
        console.warn(
          `[ensure-schema] WARNING statement ${index + 1}/${statements.length} from ${statement.source} failed; continuing.`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    if (failures > 0) {
      console.warn(
        `[ensure-schema] Finished with ${failures} failed statement(s) — see warnings above. Tables & columns may be incomplete until the failing migration is fixed.`,
      );
    } else {
      console.log("[ensure-schema] Tables & columns are up to date.");
    }
  } catch (error) {
    console.warn(
      "[ensure-schema] Warning: could not reach database during build; runtime auto-bootstrap will retry on first request.",
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    await prisma.$disconnect();
  }
}

await main();
