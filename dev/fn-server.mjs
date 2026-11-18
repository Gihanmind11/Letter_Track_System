// Local development host: serves index.html and the real app Function with an
// in-memory database. Local testing only — nothing here is published.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] ?? '.');
const port = Number(process.argv[3] ?? 5174);
const { handleApp } = await import(pathToFileURL(resolve(root, 'functions/handler.mjs')).href);

const PK = { users: 'u', sessions: 'token', letters: 'id', audit: 'id', syslog: 'id', outbox: 'id', kv: 'key' };
const store = {};

class Builder {
  constructor(rows, pk) { this.rows = rows; this.pk = pk; this.ops = []; this.orders = []; this.cols = []; }
  select(cols) { this.cols = String(cols || "").split(",").map((s) => s.trim()).filter(Boolean); return this; }
  // Honour the column list the handler asks for, so .select("u,name") cannot hand
  // the client stored fields such as password hashes.
  _proj(rows) {
    if (!this.cols.length || this.cols.indexOf("*") > -1) return rows;
    return rows.map((r) => { const o = {}; for (const c of this.cols) if (r && c in r) o[c] = r[c]; return o; });
  }
  eq(c, v) { this.ops.push((r) => String(r[c]) === String(v)); return this; }
  neq(c, v) { this.ops.push((r) => String(r[c]) !== String(v)); return this; }
  lt(c, v) { this.ops.push((r) => String(r[c]) < String(v)); return this; }
  in(c, vs) { this.ops.push((r) => vs.map(String).includes(String(r[c]))); return this; }
  order(c) { this.orders.push(c); return this; }
  limit(n) { this.limitN = n; return this; }
  maybeSingle() { this.single = true; return this._run(); }
  update(patch) { this._patch = patch; return this; }
  delete() { this._del = true; return this; }
  upsert(rows) { this._upsert = Array.isArray(rows) ? rows : [rows]; return this; }
  insert(rows) { this._insert = Array.isArray(rows) ? rows : [rows]; return this; }
  then(res, rej) { return this._run().then(res, rej); }
  async _run() {
    try {
      if (this._upsert) {
        for (const row of this._upsert) {
          const i = this.rows.findIndex((r) => String(r[this.pk]) === String(row[this.pk]));
          if (i > -1) this.rows[i] = row; else this.rows.push(row);
        }
        return { data: this._upsert, error: null };
      }
      if (this._insert) { this.rows.push(...this._insert); return { data: this._insert, error: null }; }
      let out = this.rows.filter((r) => this.ops.every((f) => f(r)));
      if (this._patch) { out.forEach((r) => Object.assign(r, this._patch)); return { data: this._proj(out), error: null }; }
      if (this._del) { this.rows.splice(0, this.rows.length, ...this.rows.filter((r) => !this.ops.every((f) => f(r)))); return { data: null, error: null }; }
      for (const c of this.orders) out = out.slice().sort((a, b) => (String(a[c]) < String(b[c]) ? -1 : 1));
      if (this.limitN !== undefined) out = out.slice(0, this.limitN);
      out = this._proj(out);
      return { data: this.single ? (out[0] ?? null) : out, error: null };
    } catch (e) { return { data: null, error: { message: String(e) } }; }
  }
}

const supabase = {
  from(name) {
    if (!PK[name]) throw new Error('unknown table ' + name);
    store[name] = store[name] || [];
    return new Builder(store[name], PK[name]);
  },
};

const page = await readFile(resolve(root, 'index.html'));

createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, 'http://127.0.0.1');
    if (url.pathname === '/functions/v1/app') {
      const chunks = [];
      for await (const c of incoming) chunks.push(c);
      const body = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [k, v] of Object.entries(incoming.headers)) { try { headers.set(k, v); } catch { /* skip invalid */ } }
      if (body.length) headers.set('content-length', String(body.length));
      const request = new Request(url, { method: incoming.method, headers, body: body.length ? body : undefined });
      const response = await handleApp({ request, supabase });
      const buf = Buffer.from(await response.arrayBuffer());
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(buf);
      return;
    }
    if ((url.pathname === '/' || url.pathname === '/index.html') && incoming.method === 'GET') {
      outgoing.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      outgoing.end(page);
      return;
    }
    if (url.pathname === '/supabase-config.js' && incoming.method === 'GET') {
      const config = await readFile(resolve(root, 'supabase-config.js'));
      outgoing.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      outgoing.end(config);
      return;
    }
    outgoing.writeHead(404);
    outgoing.end();
  } catch {
    outgoing.writeHead(500, { 'content-type': 'application/json' });
    outgoing.end('{"error":"local_preview_failed"}');
  }
}).listen(port, '127.0.0.1', () => console.log(`LetterTrack local server with in-memory backend: http://127.0.0.1:${port}/`));
