#!/usr/bin/env node
// Restore a full database backup produced by scripts/backup-database.mjs.
//
// Usage:
//   node scripts/restore-database.mjs [backupFolder]
//   (default: newest Backup\<yyyymmdd-hhmmss> folder)
//
// DATABASE_URL resolution matches the backup script: process env,
// Backup/.env.backup, .env.local, .env. The target database schema must
// already exist (fresh databases: `npx prisma db push` then
// `node scripts/ensure_additive_schema.mjs`).
//
// Safety: refuses to run when target app tables already contain rows,
// unless RESTORE_FORCE=1 is set. `_prisma_migrations` is never imported.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backupRoot = path.join(repoRoot, "Backup");
const SKIP_TABLES = new Set(["_prisma_migrations"]);
const BATCH_SIZE = 50;

function readEnvValue(file, key) {
  try {
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(new RegExp(`^\\s*${key}\\s*=\\s*(.*)\\s*$`));
      if (match) return match[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    // missing file — try next source
  }
  return null;
}

function resolveDatabaseUrl() {
  return (
    process.env.DATABASE_URL ||
    readEnvValue(path.join(backupRoot, ".env.backup"), "DATABASE_URL") ||
    readEnvValue(path.join(repoRoot, ".env.local"), "DATABASE_URL") ||
    readEnvValue(path.join(repoRoot, ".env"), "DATABASE_URL")
  );
}

function latestBackupFolder() {
  const entries = fs
    .readdirSync(backupRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d{8}-\d{6}$/.test(e.name))
    .map((e) => e.name)
    .sort();
  return entries.length ? path.join(backupRoot, entries[entries.length - 1]) : null;
}

/** Parent tables before children, from the backup's foreign-key metadata. */
function importOrder(tableNames, foreignKeys) {
  const parents = new Map(tableNames.map((t) => [t, new Set()]));
  for (const fk of foreignKeys ?? []) {
    const child = String(fk.from_table).replace(/^"|"$/g, "");
    const parent = String(fk.to_table).replace(/^"|"$/g, "");
    if (parents.has(child) && parents.has(parent) && child !== parent) {
      parents.get(child).add(parent);
    }
  }
  const ordered = [];
  const placed = new Set();
  let progress = true;
  while (ordered.length < tableNames.length && progress) {
    progress = false;
    for (const table of tableNames) {
      if (placed.has(table)) continue;
      if ([...parents.get(table)].every((p) => placed.has(p))) {
        ordered.push(table);
        placed.add(table);
        progress = true;
      }
    }
  }
  for (const table of tableNames) {
    if (!placed.has(table)) ordered.push(table);
  }
  return ordered;
}

/**
 * Convert a backup JSON value to a driver parameter matching the column
 * type. The backup serializes BigInt/Decimal/Date as strings, which
 * Postgres rejects for typed columns without explicit casts.
 */
function dbValue(value, column) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value; // Postgres ARRAY columns (e.g. roles)
  if (typeof value === "object") {
    if (typeof value.$bytes_base64 === "string") {
      return Buffer.from(value.$bytes_base64, "base64");
    }
    return JSON.stringify(value);
  }
  const type = column?.data_type ?? "";
  if (type === "bigint") return BigInt(value);
  if (type === "integer" || type === "smallint") return Number(value);
  if (type === "numeric" || type === "double precision" || type === "real") {
    return type === "numeric" ? new Prisma.Decimal(value) : Number(value);
  }
  if (type.startsWith("timestamp") || type === "date" || type === "time") {
    return new Date(value);
  }
  if (type === "boolean") return Boolean(value);
  return value;
}

const quoted = (name) => `"${name.replace(/"/g, '""')}"`;

async function main() {
  const databaseUrl = resolveDatabaseUrl();
  if (!databaseUrl) {
    console.error("[restore] DATABASE_URL not found (env, Backup/.env.backup, or .env.local).");
    process.exit(1);
  }
  process.env.DATABASE_URL = databaseUrl;

  const folder = process.argv[2]
    ? path.resolve(process.argv[2])
    : latestBackupFolder();
  if (!folder || !fs.existsSync(path.join(folder, "data.json"))) {
    console.error("[restore] No backup folder with data.json found.");
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(path.join(folder, "data.json"), "utf8"));
  const manifest = JSON.parse(
    fs.readFileSync(path.join(folder, "manifest.json"), "utf8"),
  );
  const schema = JSON.parse(
    fs.readFileSync(path.join(folder, "schema.json"), "utf8"),
  );
  const columnsByTable = new Map();
  for (const col of schema.columns ?? []) {
    const list = columnsByTable.get(col.table_name) ?? [];
    list.push(col);
    columnsByTable.set(col.table_name, list);
  }

  const tableNames = Object.keys(data).filter((t) => !SKIP_TABLES.has(t));
  const ordered = importOrder(tableNames, schema.foreignKeys);
  console.log(`[restore] Backup: ${folder}`);
  console.log(`[restore] Import order: ${ordered.join(", ")}`);

  const prisma = new PrismaClient();
  try {
    // Columns present in the backup but absent from the target schema
    // (legacy columns dropped from the Prisma model) are skipped loudly
    // instead of failing the whole import.
    const targetColumns = await prisma.$queryRawUnsafe(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const targetColumnSet = new Set(
      targetColumns.map((r) => `${r.table_name}.${r.column_name}`),
    );
    const skippedColumns = [];
    for (const [table, cols] of columnsByTable) {
      for (const col of cols) {
        if (!targetColumnSet.has(`${table}.${col.column_name}`)) {
          skippedColumns.push(`${table}.${col.column_name}`);
        }
      }
    }
    if (skippedColumns.length > 0) {
      console.log(
        `[restore] Skipping columns missing from target schema: ${skippedColumns.join(", ")}`,
      );
    }
    if (process.env.RESTORE_FORCE !== "1") {
      for (const table of ordered) {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT COUNT(*)::int AS n FROM ${quoted(table)}`,
        );
        if (rows[0].n > 0) {
          console.error(
            `[restore] Refusing to import: ${table} already has ${rows[0].n} rows. ` +
              "Use a fresh database or set RESTORE_FORCE=1.",
          );
          process.exit(1);
        }
      }
    }

    for (const table of ordered) {
      const rows = data[table] ?? [];
      if (rows.length === 0) {
        console.log(`[restore] ${table}: 0 rows (skipped)`);
        continue;
      }
      const columnMeta = (columnsByTable.get(table) ?? []).filter((c) =>
        targetColumnSet.has(`${table}.${c.column_name}`),
      );
      const columns = columnMeta.map((c) => c.column_name);
      const usable =
        columns.length > 0 ? columns : Object.keys(rows[0]);
      const metaByName = new Map(columnMeta.map((c) => [c.column_name, c]));
      const colsSql = Prisma.join(usable.map((c) => Prisma.raw(quoted(c))));
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const batch = rows.slice(i, i + BATCH_SIZE);
        const valuesSql = Prisma.join(
          batch.map((row) =>
            Prisma.sql`(${Prisma.join(
              usable.map((c) => {
                const meta = metaByName.get(c);
                const v = dbValue(row[c], meta);
                if (
                  v != null &&
                  (meta?.data_type === "jsonb" || meta?.data_type === "json")
                ) {
                  return Prisma.sql`${typeof v === "string" ? v : JSON.stringify(v)}::jsonb`;
                }
                return v;
              }),
            )})`,
          ),
          ",",
        );
        await prisma.$executeRaw(
          Prisma.sql`INSERT INTO ${Prisma.raw(quoted(table))} (${colsSql}) VALUES ${valuesSql}`,
        );
      }
      console.log(`[restore] ${table}: imported ${rows.length} rows`);
    }

    // Reset autoincrement sequences to the imported maxima.
    for (const table of ordered) {
      const idColumn = (columnsByTable.get(table) ?? []).find(
        (c) => c.column_name === "id" && /nextval/.test(c.column_default ?? ""),
      );
      if (!idColumn) continue;
      const rows = await prisma.$queryRawUnsafe(
        `SELECT MAX(id) AS max FROM ${quoted(table)}`,
      );
      const max = rows[0]?.max;
      if (max != null) {
        await prisma.$queryRawUnsafe(
          `SELECT setval(pg_get_serial_sequence('${quoted(table)}', 'id'), ${Number(max)})`,
        );
      }
    }
    // Compact per-unit barcode sequence: continue after the highest code.
    const seqRows = await prisma.$queryRawUnsafe(
      `SELECT 1 AS present FROM pg_sequences WHERE schemaname='public' AND sequencename='supermarketzanzibar_unit_barcode_seq'`,
    ).catch(() => []);
    if (seqRows.length > 0) {
      await prisma.$queryRawUnsafe(
        `SELECT setval('supermarketzanzibar_unit_barcode_seq', GREATEST(
           COALESCE((SELECT MAX(barcode::bigint) FROM "supermarketzanzibar_productbarcode" WHERE barcode ~ '^[0-9]+$'), 900000000001),
           900000000001))`,
      );
    }

    // Verify counts against the backup manifest.
    let failures = 0;
    for (const table of ordered) {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*)::int AS n FROM ${quoted(table)}`,
      );
      const expected = manifest.tables?.[table] ?? (data[table] ?? []).length;
      const ok = rows[0].n === expected;
      if (!ok) failures += 1;
      console.log(
        `[restore] verify ${table}: expected ${expected}, got ${rows[0].n} ${ok ? "OK" : "MISMATCH"}`,
      );
    }
    if (failures > 0) {
      console.error(`[restore] FAILED: ${failures} table(s) do not match the backup.`);
      process.exit(1);
    }
    console.log("[restore] Complete. All table counts match the backup manifest.");
  } finally {
    await prisma.$disconnect();
  }
}

await main();
