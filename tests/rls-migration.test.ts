// Static regression tests for database Row-Level Security.
//
// These tests do not need a live database: they assert the migration stays
// complete (every store-scoped table has RLS + policies), stays safely
// configured (restricted runtime role, RLS not forced so the owner connection
// can still serve public routes), and that authenticated API routes keep using
// the request-scoped wrapper.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationPath = path.join(
  root,
  "prisma/migrations/20261209000000_apply_row_level_security/migration.sql",
);
const migration = fs.readFileSync(migrationPath, "utf8");

/** Every table that stores tenant data and must be protected by RLS. */
const RLS_TABLES = [
  "supermarketzanzibar_supermarket",
  "supermarketzanzibar_customuser",
  "supermarketzanzibar_category",
  "supermarketzanzibar_product",
  "supermarketzanzibar_productbarcode",
  "supermarketzanzibar_sale",
  "supermarketzanzibar_saleitem",
  "supermarketzanzibar_stockmovement",
  "supermarketzanzibar_payment",
  "supermarketzanzibar_auditlog",
  "supermarketzanzibar_notification",
  "supermarketzanzibar_pushsubscription",
  "refresh_token",
] as const;

/**
 * Routes intentionally left on the owner connection:
 * - auth bootstrap (must work before a tenant context exists)
 * - cron (platform-wide maintenance)
 * - public store chooser / store login metadata
 * - public barcode label SVG + PDF endpoints (used by <img>/<a> without auth)
 */
const PUBLIC_ROUTES = new Set([
  "app/api/auth/login/route.ts",
  "app/api/auth/admin-login/route.ts",
  "app/api/auth/logout/route.ts",
  "app/api/auth/refresh/route.ts",
  "app/api/cron/daily-digest/route.ts",
  "app/api/supermarkets/route.ts",
  "app/api/supermarkets/[id]/route.ts",
  "app/api/barcodes/label/route.ts",
  "app/api/barcodes/label/pdf/route.ts",
  "app/api/barcodes/label/pdf/all/route.ts",
]);

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...routeFiles(full));
    else if (entry.isFile() && entry.name === "route.ts") out.push(full);
  }
  return out;
}

describe("RLS migration", () => {
  it("creates a dedicated NOBYPASSRLS runtime role", () => {
    expect(migration).toContain("CREATE ROLE supermarketzanzibar_rls");
    expect(migration).toMatch(/ALTER ROLE supermarketzanzibar_rls[\s\S]*?NOBYPASSRLS/);
    expect(migration).toContain(
      "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO supermarketzanzibar_rls",
    );
  });

  it("enables RLS without forcing it on every store table", () => {
    for (const table of RLS_TABLES) {
      expect(migration).toContain(
        `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`,
      );
      expect(migration).toContain(
        `ALTER TABLE ${table} NO FORCE ROW LEVEL SECURITY;`,
      );
    }
    // FORCE would apply policies to the owner connection and break public
    // routes, auth bootstrap, and label PDFs.
    expect(migration).not.toMatch(/(?<!NO )FORCE ROW LEVEL SECURITY;/);
  });

  it("defines all four CRUD policies for every store table", () => {
    for (const table of RLS_TABLES) {
      for (const action of ["select", "insert", "update", "delete"]) {
        expect(migration).toContain(
          `CREATE POLICY rls_${action} ON ${table}`,
        );
      }
    }
  });

  it("scopes store staff by supermarket and lets admins cross stores", () => {
    expect(migration).toContain("app_rls.current_supermarket_id()");
    expect(migration).toContain("app_rls.own_store(");
    expect(migration).toContain("app_rls.is_admin()");
    expect(migration).toContain("app_rls.is_platform_read()");
    // Security-definer helpers prevent recursive policy evaluation between
    // sales, sale items, products, users, and notifications.
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain("app_rls.sale_visible(");
    expect(migration).toContain("app_rls.product_in_store(");
    expect(migration).toContain("app_rls.user_in_store(");
  });

  it("is registered last in the production migration runner", () => {
    const runner = fs.readFileSync(
      path.join(root, "scripts/ensure_additive_schema.mjs"),
      "utf8",
    );
    const paths = [...runner.matchAll(/\.\.\/prisma\/migrations\/([^"]+)\/migration\.sql/g)];
    // Load indexes run last; the RETURNING-policy correction and then the
    // RLS setup run immediately before them.
    expect(paths.at(-1)?.[1]).toBe("20261209020000_add_load_indexes");
    expect(paths.at(-2)?.[1]).toBe(
      "20261209010000_fix_rls_returning_policies",
    );
    expect(paths.at(-3)?.[1]).toBe(
      "20261209000000_apply_row_level_security",
    );
  });

  it("lets INSERT ... RETURNING rows satisfy the sale and notification SELECT policies", () => {
    const fix = fs.readFileSync(
      path.join(
        root,
        "prisma/migrations/20261209010000_fix_rls_returning_policies/migration.sql",
      ),
      "utf8",
    );
    // Sale cashier branch must not depend on scanning the sale table.
    expect(fix).toContain(
      "app_rls.is_store() AND app_rls.user_in_store(user_id)",
    );
    expect(fix).toContain("app_rls.sale_visible(id)");
    // Store senders must be able to return rows for same-store recipients.
    expect(fix).toContain("app_rls.user_in_store(recipient_id)");
  });
});

describe("RLS route coverage", () => {
  it("wraps every authenticated API route and leaves public routes open", () => {
    const files = routeFiles(path.join(root, "app/api"));

    for (const file of files) {
      const relative = path
        .relative(root, file)
        .split(path.sep)
        .join("/");
      const source = fs.readFileSync(file, "utf8");
      const hasHandlers = /^export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/m.test(
        source,
      );

      if (PUBLIC_ROUTES.has(relative)) {
        expect(source, `${relative} must stay on the owner connection`).not.toContain(
          "withRls(",
        );
      } else {
        expect(source, `${relative} must use withRls`).toContain("withRls(");
        expect(
          hasHandlers,
          `${relative} must export wrapped handlers, not raw exported functions`,
        ).toBe(false);
      }
    }

    // The allowlist must only contain routes that still exist.
    for (const relative of PUBLIC_ROUTES) {
      expect(files.some((f) => path.relative(root, f).split(path.sep).join("/") === relative)).toBe(true);
    }
  });
});
