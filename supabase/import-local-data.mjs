import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
try { if (process.loadEnvFile) process.loadEnvFile(join(root, ".env")); } catch {}
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const input = resolve(args.find((arg) => arg !== "--dry-run") || join(root, "lettertrack-data.json"));
const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const primaryKeys = { users: "u", sessions: "token", letters: "id", audit: "id", syslog: "id", outbox: "id", kv: "key" };
const importTables = ["users", "kv", "letters", "audit", "syslog", "outbox"];

function assertConfig() {
  if (!dryRun && (!url || !key)) {
    throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before importing.");
  }
  if (url) {
    let project;
    try { project = new URL(url); } catch { throw new Error("SUPABASE_URL is invalid."); }
    if (project.protocol !== "https:" || project.username || project.password || project.pathname !== "/" || project.search || project.hash) {
      throw new Error("SUPABASE_URL must be an HTTPS project origin.");
    }
  }
}

async function request(path, init = {}) {
  const response = await fetch(url + path, {
    ...init,
    headers: {
      apikey: key,
      authorization: "Bearer " + key,
      ...(init.headers || {}),
    },
  });
  if (!response.ok) throw new Error("Supabase request failed (" + response.status + ").");
  return response;
}

async function upsertRows(table, rows, keyColumn) {
  for (let i = 0; i < rows.length; i += 250) {
    await request("/rest/v1/" + table + "?on_conflict=" + encodeURIComponent(keyColumn), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(rows.slice(i, i + 250)),
    });
  }
}

async function importAttachments(letters) {
  const fids = new Set();
  for (const row of letters) {
    const files = row && row.doc && row.doc.files;
    if (Array.isArray(files)) for (const file of files) if (file && typeof file.fid === "string") fids.add(file.fid);
  }
  const uploadDir = join(root, "uploads");
  let imported = 0;
  for (const fid of fids) {
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(fid)) throw new Error("A referenced attachment has an invalid file ID.");
    const names = readdirSync(uploadDir);
    if (!names.includes(fid)) throw new Error("A referenced attachment is missing from uploads: " + fid);
    if (dryRun) { imported++; continue; }
    const bytes = readFileSync(join(uploadDir, fid));
    if (bytes.length > 25 * 1024 * 1024) throw new Error("An attachment exceeds the 25 MB upload limit: " + fid);
    const response = await fetch(url + "/storage/v1/object/letter-attachments/" + encodeURIComponent(fid), {
      method: "POST",
      headers: {
        apikey: key,
        authorization: "Bearer " + key,
        "content-type": "application/octet-stream",
        "x-upsert": "true",
      },
      body: bytes,
    });
    if (!response.ok) throw new Error("Supabase attachment import failed (" + response.status + ").");
    imported++;
  }
  return imported;
}

async function main() {
  assertConfig();
  const backup = JSON.parse(readFileSync(input, "utf8"));
  const tables = backup && backup.tables;
  if (!tables || typeof tables !== "object" || Array.isArray(tables)) throw new Error("Input file has no tables object.");
  for (const table of importTables) {
    const rows = tables[table] || [];
    if (!Array.isArray(rows)) throw new Error("Invalid table data for " + table + ".");
    const keyColumn = primaryKeys[table];
    if (rows.some((row) => !row || typeof row[keyColumn] !== "string")) {
      throw new Error("Invalid row key in table " + table + ".");
    }
    if (rows.length && !dryRun) await upsertRows(table, rows, keyColumn);
    console.log((dryRun ? "Would import " : "Imported ") + rows.length + " " + table + " rows.");
  }
  const attachmentCount = await importAttachments(tables.letters || []);
  console.log((dryRun ? "Would import " : "Imported ") + attachmentCount + " referenced attachments.");
  console.log("Active sessions were intentionally not imported; users must sign in again.");
}

main().catch((error) => {
  console.error(error.message || "Import failed.");
  process.exitCode = 1;
});
