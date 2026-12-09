#!/usr/bin/env node
// Full database backup: exports every public-schema table (all rows) plus
// schema metadata (columns, indexes, foreign keys, sequences) to
// E:\supermarketzanzibar\Backup\<yyyymmdd-hhmmss>\{data.json,schema.json,manifest.json}.
// Scheduled by Windows Task Scheduler at 12:00, 18:00 and 22:00 (see
// "SupermarketZanzibar DB Backup HH:MM" tasks); can also run manually via
// `npm run backup:db`. DATABASE_URL resolution order: process env,
// Backup/.env.backup (gitignored, local only), .env.local, .env.
// Reads use chunked paging with per-chunk retries (no wrapping transaction:
// slow image transfers would exhaust its timeout); bytea columns (stored
// images) are fetched base64-encoded in small chunks because large raw
// bytea results stall through the pooler. Old backups are pruned after
// BACKUP_RETENTION_DAYS days (default 30).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backupRoot = path.join(repoRoot, "Backup");
const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || "30");

function readEnvValue(file, key) {
  try {
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(new RegExp(`^\\s*${key}\\s*=\\s*(.*)\\s*$`));
      if (match) {
        return match[1].trim().replace(/^["']|["']$/g, "");
      }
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

/** JSON-safe conversion: bytea -> base64 marker, BigInt/Decimal -> string, Date -> ISO. */
function serializeValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) {
    return { $bytes_base64: Buffer.from(value).toString("base64") };
  }
  if (typeof value === "object") {
    if (typeof value.toJSON === "function") return serializeValue(value.toJSON());
    if (Array.isArray(value)) return value.map(serializeValue);
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = serializeValue(v);
    return out;
  }
  return value;
}

function timestampName(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

function pruneOldBackups() {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return;
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let entries = [];
  try {
    entries = fs.readdirSync(backupRoot, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!/^\d{8}-\d{6}$/.test(entry.name)) continue;
    const full = path.join(backupRoot, entry.name);
    try {
      if (fs.statSync(full).mtimeMs < cutoff) {
        fs.rmSync(full, { recursive: true, force: true });
        console.log(`[backup] Pruned old backup ${entry.name}`);
      }
    } catch {
      // ignore prune failures
    }
  }
}

/**
 * Read the full snapshot table by table. No wrapping transaction: image
 * chunks transfer slowly over the pooled connection and would exhaust any
 * interactive-transaction timeout, so each chunk is read (and retried)
 * independently instead.
 */
async function runSnapshot(db) {
  const tx = db;
  {
      const tables = await tx.$queryRawUnsafe(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
      );
      const tableNames = tables.map((t) => t.tablename);

      const columns = await tx.$queryRawUnsafe(
        `SELECT table_name, column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = 'public'
         ORDER BY table_name, ordinal_position`,
      );

      const byteaColumns = new Map();
      for (const col of columns) {
        if (col.data_type === "bytea") {
          const list = byteaColumns.get(col.table_name) ?? [];
          list.push(col.column_name);
          byteaColumns.set(col.table_name, list);
        }
      }

      const data = {};
      const manifestTables = {};
      for (const table of tableNames) {
        const quoted = `"${table.replace(/"/g, '""')}"`;
        const byteaCols = new Set(byteaColumns.get(table) ?? []);
        const tableCols = columns.filter((c) => c.table_name === table);
        const selectList =
          byteaCols.size === 0
            ? "*"
            : tableCols
                .map((c) => {
                  const quotedCol = `"${c.column_name.replace(/"/g, '""')}"`;
                  return byteaCols.has(c.column_name)
                    ? `encode(${quotedCol}, 'base64') AS "${c.column_name}__b64"`
                    : quotedCol;
                })
                .join(", ");
        const pageSize = byteaCols.size > 0 ? 10 : 200;
        const allRows = [];
        for (let offset = 0; ; offset += pageSize) {
          console.log(`[backup] Reading ${table} (offset ${offset})...`);
          let rows = null;
          let chunkError = null;
          for (let attempt = 1; attempt <= 3 && !rows; attempt += 1) {
            try {
              rows = await tx.$queryRawUnsafe(
                `SELECT ${selectList} FROM ${quoted} ORDER BY ctid LIMIT ${pageSize} OFFSET ${offset}`,
              );
            } catch (error) {
              chunkError = error;
              if (attempt < 3) {
                await new Promise((resolve) =>
                  setTimeout(resolve, attempt * 5_000),
                );
              }
            }
          }
          if (!rows) throw chunkError;
          if (rows.length === 0) break;
          for (const rawRow of rows) {
            const out = {};
            for (const [k, v] of Object.entries(rawRow)) {
              if (k.endsWith("__b64")) {
                const col = k.slice(0, -5);
                out[col] = v == null ? null : { $bytes_base64: v };
              } else {
                out[k] = serializeValue(v);
              }
            }
            allRows.push(out);
          }
          if (rows.length < pageSize) break;
        }
        data[table] = allRows;
        manifestTables[table] = allRows.length;
      }

      const indexes = await tx.$queryRawUnsafe(
        `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname`,
      );
      const foreignKeys = await tx.$queryRawUnsafe(
        `SELECT conrelid::regclass::text AS from_table, confrelid::regclass::text AS to_table, conname
         FROM pg_constraint WHERE contype = 'f' ORDER BY 1, 2`,
      );
      let sequences = [];
      try {
        sequences = await tx.$queryRawUnsafe(
          `SELECT sequence_name, data_type, start_value FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1`,
        );
      } catch {
        sequences = [];
      }
      return { tableNames, data, manifestTables, columns, indexes, foreignKeys, sequences };
  }
}

async function main() {
  const databaseUrl = resolveDatabaseUrl();
  if (!databaseUrl) {
    console.error(
      "[backup] DATABASE_URL not found. Set it in the environment or in Backup/.env.backup.",
    );
    process.exit(1);
  }
  process.env.DATABASE_URL = databaseUrl;

  const prisma = new PrismaClient();
  const startedAt = new Date();
  const folderName = timestampName(startedAt);
  const folder = path.join(backupRoot, folderName);
  fs.mkdirSync(folder, { recursive: true });

  try {
    // Retry the whole snapshot a few times: the pooled Neon endpoint can
    // drop connections while the free compute scales up/down.
    let snapshot = null;
    let lastError = null;
    for (let attempt = 1; attempt <= 3 && !snapshot; attempt += 1) {
      try {
        snapshot = await runSnapshot(prisma);
      } catch (error) {
        lastError = error;
        const firstLine = String(error?.message || error).split("\n")[0];
        console.log(`[backup] Snapshot attempt ${attempt} failed: ${firstLine.slice(0, 160)}`);
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, attempt * 10_000));
        }
      }
    }
    if (!snapshot) throw lastError;

    const manifest = {
      createdAt: startedAt.toISOString(),
      database: "public",
      tables: snapshot.manifestTables,
      totalRows: Object.values(snapshot.manifestTables).reduce((a, b) => a + b, 0),
    };

    fs.writeFileSync(path.join(folder, "data.json"), JSON.stringify(snapshot.data));
    fs.writeFileSync(
      path.join(folder, "schema.json"),
      JSON.stringify(
        {
          columns: snapshot.columns,
          indexes: snapshot.indexes,
          foreignKeys: snapshot.foreignKeys,
          sequences: snapshot.sequences,
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(
      path.join(folder, "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );

    console.log(
      `[backup] Saved ${folder} (${manifest.totalRows} rows across ${snapshot.tableNames.length} tables)`,
    );
  } finally {
    await prisma.$disconnect();
  }

  pruneOldBackups();
}

await main();
