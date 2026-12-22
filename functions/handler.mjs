// LetterTrack shared backend. The function is the only writer; every action
// below requires a valid session token except login and ping.
// The bundled adapter strips the Authorization header, so the app token
// travels in the custom x-app-token header supplied by the page itself.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const KEYS = ["acc", "em", "prof", "insts", "set", "mem"];
const SESSION_MS = 12 * 3600 * 1000;
const BODY_CAP = 24 * 1024 * 1024;
const LETTER_CAP = 4 * 1024 * 1024;
// Kept in step with RETAIN_MS in office-server.mjs. Once the server has archived a
// year of audit rows away, an office PC still holding the old list in its browser
// must not be able to push it straight back into the live store on the next save.
const RETAIN_MS = 730 * 864e5;
const agedOut = (at) => { const a = Date.parse(at); return !Number.isFinite(a) || Date.now() - a >= RETAIN_MS; };
const ID_RE = /^\d{12,15}(-[0-9a-z]{1,8})?$/i;
// Sign-in lowercases what is typed, so account keys are stored lowercase and
// shown uppercased by the client. Staff IDs keep their slashes and dots.
const U_RE = /^[a-z0-9][a-z0-9./_-]{1,39}$/;
const ADMIN_RE = /^admin([1-9][0-9]*)$/;
const RETAINED_MEMBER_RANGES = [[5, 20], [26, 28], [31, 34]];
const PERM_DEFAULT = ["letters", "analytics", "alerts", "reports", "sign"];
const PL = ["users", "letters", "analytics", "alerts", "reports", "settings", "backup", "sign", "delete"];
// Account names bootstrapped into a brand-new database. No password material is
// kept here: the rows are created with an empty hash, so a fresh install must set
// each password before anyone can sign in (the reset-password action, or
// dev/set-admin1-pw.mjs). An install that already holds accounts keeps its salted
// PBKDF2 hashes in the data file, and this list is never used again once users exist.
const DEFAULT_USERS = [
  { u: "admin1", name: "Admin 1", h: "" },
  { u: "admin2", name: "Admin 2", h: "" },
  { u: "admin3", name: "Admin 3", h: "" },
  { u: "admin4", name: "Admin 4", h: "" },
  { u: "admin5", name: "Admin 5", h: "" },
  { u: "admin6", name: "Admin 6", h: "" },
  { u: "admin7", name: "Admin 7", h: "" },
  { u: "admin8", name: "Admin 8", h: "" },
  { u: "admin9", name: "Admin 9", h: "" },
];

const json = (body, status = 200, headers = {}) => Response.json(body, {
  status,
  headers: { "cache-control": "no-store", ...headers },
});
const iso = (ms) => new Date(ms).toISOString();
const str = (v, cap) => (typeof v === "string" ? v.slice(0, cap) : "");
const ms = (t) => { const n = new Date(t).getTime(); return Number.isFinite(n) ? n : 0; };

async function dbCall(p) {
  const r = await p;
  if (r && r.error) throw new Error("database_request_failed");
  return r ? r.data : null;
}

async function sha(pw) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("lt:" + pw));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Password storage. New hashes are salted PBKDF2-SHA256 written self-describing
// into the existing `hash` column, so no schema change is needed:
//     pbkdf2$<iterations>$<salt b64>$<derived b64>
// Records seeded before this change hold a bare 64-hex unsalted digest; they are
// still accepted, and a successful sign-in upgrades them in place.
const KDF_ITER = 150000;
const KDF_RE = /^pbkdf2\$(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;
const LEGACY_RE = /^[0-9a-f]{64}$/;
const b64enc = (bytes) => btoa(String.fromCharCode.apply(null, bytes));
const b64dec = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pw, salt, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, key, 256);
  return new Uint8Array(bits);
}

async function hashPw(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return "pbkdf2$" + KDF_ITER + "$" + b64enc(salt) + "$" + b64enc(await derive(pw, salt, KDF_ITER));
}

function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// -> { ok, upgrade }  upgrade means the stored form is legacy and should be rewritten.
async function checkPw(stored, pw) {
  const s = String(stored || "");
  const m = KDF_RE.exec(s);
  if (m) {
    const want = m[3];
    const got = b64enc(await derive(pw, b64dec(m[2]), Number(m[1]) || KDF_ITER));
    return { ok: safeEq(got, want), upgrade: false };
  }
  if (LEGACY_RE.test(s)) return { ok: safeEq((await sha(pw)).toLowerCase(), s.toLowerCase()), upgrade: true };
  return { ok: false, upgrade: false };
}

// Rewrite a legacy digest now that the plaintext is known to be correct.
async function upgradeHash(supabase, u, pw) {
  try { await dbCall(supabase.from("users").update({ hash: await hashPw(pw) }).eq("u", u)); } catch { /* best effort */ }
}

// Per-user fields that must never leave the account they belong to, unless the
// reader administers accounts: the TOTP secret, sign-in history, device list,
// security alerts and last-seen stamps.
const PRIVATE_ACC = ["tfa", "hist", "sess", "sec", "prev", "last", "pw_tmp", "cool"];
function redactAcc(accDoc, caller, maySeeUsers) {
  const out = {};
  for (const u in accDoc) {
    const a = accDoc[u];
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    if (u === caller || maySeeUsers) { out[u] = a; continue; }
    const c = Object.assign({}, a);
    for (const k of PRIVATE_ACC) delete c[k];
    out[u] = c;
  }
  return out;
}

function b32dec(t) {
  let bits = "";
  const o = [];
  for (let i = 0; i < t.length; i++) bits += ("00000" + B32.indexOf(t[i]).toString(2)).slice(-5);
  for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.substr(i, 8), 2));
  return new Uint8Array(o);
}

async function totp(sec, c) {
  const m = new ArrayBuffer(8), v = new DataView(m);
  v.setUint32(0, Math.floor(c / 4294967296));
  v.setUint32(4, c >>> 0);
  const k = await crypto.subtle.importKey("raw", b32dec(sec), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const g = await crypto.subtle.sign("HMAC", k, m);
  const h = new Uint8Array(g), o = h[19] & 15;
  const n = (((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6;
  return String(n).padStart(6, "0");
}

async function tOk(sec, code) {
  const c = Math.floor(Date.now() / 3e4);
  const a = await Promise.all([c - 1, c, c + 1].map((x) => totp(sec, x)));
  return /^\d{6}$/.test(code) && a.indexOf(code) > -1;
}

async function readBody(request) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > BODY_CAP) return null;
  const buf = await request.arrayBuffer();
  if (buf.byteLength > BODY_CAP) return null;
  try { return JSON.parse(new TextDecoder().decode(buf)); } catch { return null; }
}

// ---- the alert layer ------------------------------------------------------
// Two documents decide when a notification is allowed to interrupt somebody:
//
//   set.alerts            the office-wide default, owned by whoever holds the
//                         "settings" permission (Admin 1 in this office)
//   acc.<user>.prefs.alert  that officer's own override, edited on My profile
//
// An override leaves a key unset to inherit the default, so "quiet" blocks carry
// nulls rather than a copy of the defaults - if the default later changes, the
// officer follows it. A malformed block is normalised instead of refused: the
// worst a bad payload should be able to do is fall back to sensible settings,
// not wedge the account's whole preferences document.
const ALERT_MODES = ["inherit", "all", "urgent", "quiet", "off"];
const ALERT_CATS = ["assign", "approval", "overdue", "security", "account", "system"];
const QUIET_RE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

// root=true builds the office default (every key filled, no inheritance);
// root=false builds one account's override (unset keys stay null or absent).
function alertBlock(raw, root) {
  const a = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  const md = String(a.mode || "");
  out.mode = ALERT_MODES.indexOf(md) > -1 ? md : root ? "all" : "inherit";
  if (root) out.on = a.on !== false;
  for (const k of ["sound", "desktop", "pin"]) {
    out[k] = a[k] === true || a[k] === false ? a[k] : root ? (k === "sound" ? true : false) : null;
  }
  const q = typeof a.quiet === "string" ? a.quiet.trim() : null;
  out.quiet = q === null ? (root ? "" : null) : QUIET_RE.test(q) ? q : "";
  if (root) {
    const w = Number(a.snooze);
    out.snooze = Number.isFinite(w) ? Math.max(5, Math.min(720, Math.round(w))) : 60;
    // How often a notice that has reached an officer but is still unread is put in
    // front of that same officer again. Office default only: an officer cannot make
    // more noise than the office allows, and going quiet or off in their own settings
    // already stops the announcements. 0 switches reminding off for everybody.
    const rm = Number(a.remind);
    out.remind = Number.isFinite(rm) ? Math.max(0, Math.min(1440, Math.round(rm))) : 45;
  }
  const src = a.cats && typeof a.cats === "object" && !Array.isArray(a.cats) ? a.cats : {};
  out.cats = {};
  for (const c of ALERT_CATS) {
    if (root) out.cats[c] = src[c] !== false;
    else if (src[c] === false) out.cats[c] = false;
  }
  return out;
}

function accFor(acc, u) {
  let a = acc && typeof acc[u] === "object" && acc[u] ? acc[u] : {};
  a = JSON.parse(JSON.stringify(a));
  if (a.created === undefined) a.created = Date.now();
  const full = u === "admin1";
  if (!a.perms || typeof a.perms !== "object") a.perms = {};
  for (const p of PL) if (a.perms[p] === undefined) a.perms[p] = full || PERM_DEFAULT.indexOf(p) > -1;
  if (!a.prefs || typeof a.prefs !== "object") a.prefs = {};
  const f = a.prefs;
  if (!f.theme) f.theme = "auto";
  if (!f.lang) f.lang = "en";
  if (!f.tz) f.tz = "Asia/Colombo";
  if (!f.scope) f.scope = "all";
  if (!f.n || typeof f.n !== "object") f.n = {};
  if (!f.dash || typeof f.dash !== "object") f.dash = {};
  f.alert = alertBlock(f.alert, false);
  if (!Array.isArray(a.sess)) a.sess = [];
  if (!Array.isArray(a.hist)) a.hist = [];
  if (!Array.isArray(a.sec)) a.sec = [];
  if (!a.status) a.status = "Active";
  // Role used to be implied by the username (adminN). It is stored now so an
  // administrator can promote a member without touching their staff ID; accounts
  // written before this keep behaving exactly as they did.
  if (a.role !== "admin" && a.role !== "member") a.role = ADMIN_RE.test(u) ? "admin" : "member";
  return a;
}

async function loadAcc(supabase) {
  const r = await dbCall(supabase.from("kv").select("key,doc").eq("key", "acc").maybeSingle());
  const d = r && r.doc;
  return d && typeof d === "object" && !Array.isArray(d) ? d : {};
}

async function saveAcc(supabase, accDoc, by) {
  await dbCall(supabase.from("kv").upsert({ key: "acc", doc: accDoc, updated_at: iso(Date.now()), updated_by: by }));
}

async function appendSys(supabase, t, by) {
  await dbCall(supabase.from("syslog").insert({ id: "srv-" + crypto.randomUUID(), at: iso(Date.now()), by: by || "", t: String(t).slice(0, 300) }));
}

async function appendOutbox(supabase, to, sub, body) {
  // The row key has to be the notification's own id. push() mirrors the browser's whole
  // outbox back as { id: o.id, doc: o }, and o.id is doc.id, so keying this insert by a
  // second, unrelated uuid wrote every server-created notice twice: once under the uuid,
  // once under the doc id as soon as any browser pushed. Only the doc-id copy can ever be
  // updated again, so the uuid copy stayed read=false and sent=false forever, the delivery
  // log doubled, and the office reached 466 rows for about 130 real notifications.
  const id = "srv-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  await dbCall(supabase.from("outbox").insert({
    id, at: iso(Date.now()),
    doc: { id, at: Date.now(), to, sub, body, read: false, sent: false },
  }));
}

async function ensureUsers(supabase) {
  const r = await dbCall(supabase.from("users").select("u").limit(1));
  if (Array.isArray(r) && r.length) return;
  await dbCall(supabase.from("users").upsert(DEFAULT_USERS.map((d) => ({ u: d.u, name: d.name, hash: d.h }))));
}

export async function sessionOf(request, supabase) {
  const tok = (request.headers.get("x-app-token") || "").trim();
  if (!/^[0-9a-fA-F-]{36}$/.test(tok)) return null;
  const r = await dbCall(supabase.from("sessions").select("token,u,expires_at").eq("token", tok).maybeSingle());
  if (!r || !r.u) return null;
  if (ms(r.expires_at) <= Date.now()) return null;
  return r;
}

function canP(accDoc, u, p) {
  return !!accFor(accDoc, u).perms[p];
}

async function recordFail(supabase, acc, u, name) {
  try {
    const a = accFor(acc, u);
    a.hist.push({ at: Date.now(), ok: false, m: "Wrong password or code", d: "" });
    if (a.hist.length > 20) a.hist.shift();
    const fails = a.hist.filter((x) => !x.ok).length;
    // Password guessing has to be slower than a typo. Six failures inside a quarter
    // of an hour start a cooldown that doubles with each one, capped at 15 minutes.
    // It expires by itself and never disables the account, because the office has no
    // self-service recovery and a permanent lock would need someone to edit the data
    // file by hand.
    const recent = a.hist.filter((x) => !x.ok && Date.now() - x.at < 15 * 60 * 1000).length;
    if (recent >= 6) a.cool = Date.now() + Math.min(900000, 30000 * Math.pow(2, Math.min(4, recent - 6)));
    acc[u] = a;
    await saveAcc(supabase, acc, u);
    await appendSys(supabase, "Failed sign-in attempt", name);
    if (fails === 3) {
      a.sec.push({ at: Date.now(), t: "3 failed sign-in attempts on your account" });
      if (a.sec.length > 20) a.sec.shift();
      acc[u] = a;
      await saveAcc(supabase, acc, u);
      await appendOutbox(supabase, name, "Security alert: 3 failed sign-in attempts on your account", "3 failed sign-in attempts on your account");
    }
    if (a.cool) await appendSys(supabase, "Sign-in cooldown until " + new Date(a.cool).toLocaleString('en-GB', { hour12: false }) + " for " + name, "server");
  } catch { /* best effort */ }
}

async function login(body, request, supabase) {
  const u = str(body.u, 40).toLowerCase().trim();
  const pw = typeof body.pw === "string" ? body.pw.slice(0, 200) : "";
  const code = str(body.code, 10).trim();
  const dev = str(body.dev, 80) || "unknown device";
  if (!u || !pw) return json({ error: "invalid" }, 400);
  await ensureUsers(supabase);
  const ur = await dbCall(supabase.from("users").select("u,name,hash").eq("u", u).maybeSingle());
  if (!ur || !ur.u) return json({ error: "invalid" }, 401);
  const acc = await loadAcc(supabase);
  const a = accFor(acc, u);
  if (a.status !== "Active") return json({ error: "inactive" }, 403);
  const cool = Number(a.cool) || 0;
  if (cool > Date.now()) return json({ error: "slow_down", wait: Math.ceil((cool - Date.now()) / 1000) }, 429);
  const chk = await checkPw(ur.hash, pw);
  if (!chk.ok) { await recordFail(supabase, acc, u, ur.name); return json({ error: "invalid" }, 401); }
  if (chk.upgrade) await upgradeHash(supabase, u, pw);
  if (a.tfa) {
    if (!(await tOk(a.tfa, code))) { await recordFail(supabase, acc, u, ur.name); return json({ error: "code" }, 401); }
  }
  const now = Date.now();
  if (cool) delete a.cool;
  const token = crypto.randomUUID();
  await dbCall(supabase.from("sessions").insert({ token, u, dev: dev.slice(0, 80), created_at: iso(now), expires_at: iso(now + SESSION_MS) }));
  // Expired session rows are retired by the office server on its own clock, so a
  // login no longer pays for a hygiene delete on the sessions table.
  a.prev = a.last || null;
  a.last = now;
  a.hist.push({ at: now, ok: true, m: a.tfa ? "Password + 2FA" : "Password", d: dev });
  if (a.hist.length > 20) a.hist.shift();
  acc[u] = a;
  await saveAcc(supabase, acc, u);
  // The client learns the office user list from the snapshot that follows every
  // successful login, so the login response itself no longer carries it: one
  // users-table read per sign-in disappears.
  await appendSys(supabase, "Logged in (" + (a.tfa ? "Password + 2FA" : "Password") + ")", ur.name);
  return json({ ok: true, token, u, name: ur.name, acc: a, t: now, mustChange: !!a.pw_tmp });
}

// "Delivered" means this officer's own browser collected the notice. Both the live
// snapshot and an older-history page are a hand-over, so both use this one server-side
// stamp. An administrator reading Everyone never stamps anybody else's notice, and a
// failed stamp must never turn an otherwise readable page into an error.
async function stampHandover(supabase, rows, meName) {
  const firstSeen = Date.now(), stamped = [];
  for (const r of rows || []) {
    const d = r && r.doc;
    if (!d || d.to !== meName || d.seenAt) continue;
    d.seenAt = firstSeen;
    // A legacy row that arrived already read has no trustworthy read time. Leave that
    // blank rather than inventing evidence; the UI says "read, time not recorded".
    stamped.push({ id: r.id, at: r.at, doc: d });
  }
  if (stamped.length) { try { await dbCall(supabase.from("outbox").upsert(stamped)); } catch { /* a read must not fail over a stamp */ } }
}

async function snapshot(request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const L = await dbCall(supabase.from("letters").select("id,doc").limit(2000));
  // Apply the newest-first ordering before the cap; ascending order would select only
  // the oldest activity once the table grows past this payload guard.
  const A = await dbCall(supabase.from("audit").select("id,at,by,lid,ref,t").order("at", { ascending: false }).order("id", { ascending: false }).limit(1200));
  const K = await dbCall(supabase.from("kv").select("key,doc"));
  const U = await dbCall(supabase.from("users").select("u,name").order("u"));
  const kv = {};
  for (const r of K || []) kv[r.key] = r.doc;
  const accDoc = kv.acc && typeof kv.acc === "object" ? kv.acc : {};
  const maySeeAll = canP(accDoc, s.u, "users");
  // Activity and notifications are addressed by display name, so scope them to
  // the reader unless they administer accounts.
  const meRow = (U || []).filter((r) => r.u === s.u)[0];
  const meName = (meRow && meRow.name) || s.u;
  // Newest first, and only then capped. Read in ascending order a cap is a trap:
  // once a table outgrows it an admin gets the OLDEST rows and today's activity
  // silently never reaches the browser, while the server file still looks fine.
  // The cap is kept as a payload guard, now that it protects the newest rows.
  const S = await dbCall(supabase.from("syslog").select("id,at,by,t").order("at", { ascending: false }).order("id", { ascending: false }).limit(maySeeAll ? 1500 : 2500));
  // A member's recipient predicate belongs in the query, BEFORE the cap. Filtering a
  // capped office-wide result in JavaScript lets several thousand notices for other
  // officers push this member's own undelivered notice out of the payload entirely.
  let oq = supabase.from("outbox").select("id,at,doc").order("at", { ascending: false }).order("id", { ascending: false });
  if (!maySeeAll) oq = oq.contains("doc", { to: meName });
  const O = await dbCall(oq.limit(maySeeAll ? 1200 : 2500));
  await stampHandover(supabase, O, meName);
  return json({
    ok: true, t: Date.now(), you: s.u,
    users: U || [],
    letters: (L || []).map((r) => r.doc),
    audit: (A || []).map((r) => ({ aid: r.id, at: ms(r.at), by: r.by, id: r.lid, ref: r.ref, t: r.t })),
    sys: (S || []).map((r) => ({ sid: r.id, at: ms(r.at), by: r.by, t: r.t })).filter((r) => maySeeAll || r.by === meName),
    outbox: (O || []).map((r) => r.doc).filter((d) => maySeeAll || (d && d.to === meName)),
    acc: redactAcc(accDoc, s.u, maySeeAll),
    em: kv.em && typeof kv.em === "object" ? kv.em : {},
    prof: kv.prof && typeof kv.prof === "object" ? kv.prof : {},
    insts: Array.isArray(kv.insts) ? kv.insts : [],
    mem: Array.isArray(kv.mem) ? kv.mem : [],
    set: kv.set && typeof kv.set === "object" ? kv.set : {},
  });
}

// Keyset-paginated notification history. The browser's snapshot is deliberately bounded;
// this endpoint is how "All" becomes the whole retained history instead of only the newest
// 1200 office rows. Two ordinary indexed predicates replace a fragile OR cursor: first the
// remaining ids at the cursor timestamp, then older timestamps. No row is skipped when many
// notices share one millisecond, and every page remains scoped before its limit is applied.
async function notificationHistory(request, supabase, params) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const U = await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle());
  const meName = (U && U.name) || s.u;
  const accDoc = await loadAcc(supabase);
  const everyone = params.get("scope") === "all" && canP(accDoc, s.u, "users");
  const requested = Number(params.get("limit") || 100);
  const limit = Number.isFinite(requested) ? Math.max(25, Math.min(200, Math.floor(requested))) : 100;
  const before = Number(params.get("before") || 0);
  const beforeId = String(params.get("beforeId") || "").slice(0, 80);
  if ((before || beforeId) && (!(before > 0) || !beforeId)) return json({ error: "invalid_cursor" }, 400);
  const base = () => {
    let q = supabase.from("outbox").select("id,at,doc");
    if (!everyone) q = q.contains("doc", { to: meName });
    return q;
  };
  let rows = [];
  if (before > 0) {
    const at = iso(before);
    rows = await dbCall(base().eq("at", at).lt("id", beforeId)
      .order("id", { ascending: false }).limit(limit + 1));
    if (rows.length <= limit) {
      const older = await dbCall(base().lt("at", at)
        .order("at", { ascending: false }).order("id", { ascending: false }).limit(limit + 1 - rows.length));
      rows = rows.concat(older);
    }
  } else {
    rows = await dbCall(base().order("at", { ascending: false }).order("id", { ascending: false }).limit(limit + 1));
  }
  const hasMore = rows.length > limit, page = rows.slice(0, limit), last = page[page.length - 1];
  await stampHandover(supabase, page, meName);
  return json({
    ok: true,
    scope: everyone ? "all" : "mine",
    outbox: page.map((r) => r.doc).filter((d) => everyone || (d && d.to === meName)),
    next: hasMore && last ? { at: ms(last.at), id: String(last.id) } : null,
  });
}

function checkLetter(l) {
  if (!l || typeof l !== "object" || Array.isArray(l)) return false;
  const id = String(l.id === undefined || l.id === null ? "" : l.id);
  if (!ID_RE.test(id)) return false;
  const L = (v, n) => typeof v !== "string" || v.length > n;
  if (L(l.ref, 64) || L(l.subject || "", 1000) || L(l.serial || "", 40) || L(l.refNo || "", 20)) return false;
  if (L(l.admin || "", 40) || L(l.section || "", 40) || L(l.type || "", 20) || L(l.status || "", 20) || L(l.institution || "", 200)) return false;
  // Section, type and status are painted straight into the page's class names and
  // badges, so they must never carry markup. Without this an officer could store a
  // letter whose section is "<img src=x onerror=...>" and have it execute inside
  // every other admin's browser, where the session token sits in localStorage.
  // Office text never needs angle brackets, so this rejects the vector instead of
  // only the known field names.
  const MARK = (v) => typeof v === "string" && /[<>]/.test(v);
  if (MARK(l.ref) || MARK(l.subject) || MARK(l.serial) || MARK(l.refNo) || MARK(l.admin)
    || MARK(l.section) || MARK(l.type) || MARK(l.status) || MARK(l.institution)) return false;
  for (const k of ["steps", "emails", "files", "sigs", "apprs", "ev", "via"]) {
    if (l[k] !== undefined && (!Array.isArray(l[k]) || l[k].length > 500)) return false;
  }
  if (l.files !== undefined && Array.isArray(l.files)) {
    for (const f of l.files) if (f && typeof f === "object" && (MARK(f.name) || MARK(f.url))) return false;
  }
  if (JSON.stringify(l).length > LETTER_CAP) return false;
  return true;
}

// ACC holds authorization-bearing fields (perms, status). A push may freely
// change the caller's own record except self-granting "users" or self-reactivating;
// other users' records must arrive unchanged unless the caller holds "users".
function sanitizeAcc(cur, next, caller) {
  const hasUsers = canP(cur, caller, "users");
  const out = {};
  for (const k in cur) if (typeof cur[k] === "object" && cur[k]) out[k] = cur[k];
  for (const u in next) {
    const nv = next[u];
    if (!nv || typeof nv !== "object" || Array.isArray(nv)) return { error: "invalid_acc" };
    if (JSON.stringify(nv) === JSON.stringify(out[u])) continue;
    if (u === caller) {
      const merged = Object.assign({}, out[u] || {}, nv);
      // pw_tmp is server-owned: only newuser/resetpw set it and only setpw clears it,
      // so a client cannot dismiss its own forced password-change prompt.
      merged.pw_tmp = !!(out[u] && out[u].pw_tmp);
      // Role is server-owned too: only the setrole action (Admin 1) moves it, so
      // neither self-promotion nor a users-permission holder editing the document
      // can grant administrator rights.
      merged.role = accFor(out, u).role;
      if (!hasUsers) {
        merged.perms = Object.assign({}, (out[u] || {}).perms || {});
        merged.perms.users = accFor(out, u).perms.users;
        merged.status = (out[u] || {}).status || "Active";
      }
      // Alert settings are the one preferences block with a shape worth checking: it is
      // read back by the server itself, so junk in it would only ever hurt its owner.
      merged.prefs = Object.assign({}, merged.prefs || {});
      merged.prefs.alert = alertBlock(merged.prefs.alert, false);
      out[u] = merged;
    } else if (!hasUsers) {
      /* caller without "users" cannot change other accounts: ignore their copy, keep server truth (a hard failure here would wedge the client's whole sync queue) */
    } else {
      const other = Object.assign({}, nv, { role: accFor(out, u).role });
      other.prefs = Object.assign({}, other.prefs || {});
      other.prefs.alert = alertBlock(other.prefs.alert, false);
      out[u] = other;
    }
  }
  return { doc: out };
}

async function push(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const caller = s.u, now = Date.now();
  // A rejected push is worse than a skipped row: the browser keeps the whole queue
  // dirty and retries forever, and while the queue is dirty poll() and esPull() do
  // nothing, so that PC silently stops receiving letters and notifications. This
  // happened in the office when one bad test letter 400'd 56 pushes in a row. So
  // every part of the batch is validated on its own, the good rows are written, and
  // what was dropped is named back to the browser instead of failing the request.
  const skipped = [];
  let outSkippedDocs = [];
  const deny = (what) => skipped.push({ part: what, why: "not permitted" });
  // Permission checks are made here, not only in the page, because any signed-in
  // user can call this endpoint directly. Loading ACC is skipped when the write
  // needs no gate.
  const gated = body.letters !== undefined || body.delIds !== undefined || body.delOutbox !== undefined
    || !!(body.docs && (body.docs.set !== undefined || body.docs.em !== undefined || body.docs.insts !== undefined || body.docs.prof !== undefined));
  const accDoc = gated ? await loadAcc(supabase) : null;
  if (body.letters !== undefined) {
    if (!canP(accDoc, caller, "letters")) deny("letters");
    else if (!Array.isArray(body.letters)) deny("letters");
    else {
      const rows = [], over = [];
      for (const l of body.letters.slice(0, 120)) {
        if (!checkLetter(l)) { over.push(String(l && l.id != null ? l.id : "?")); continue; }
        rows.push({ id: String(l.id), doc: l, updated_at: iso(now), updated_by: caller });
      }
      if (body.letters.length > 120) for (const l of body.letters.slice(120)) over.push(String(l && l.id != null ? l.id : "?"));
      if (over.length) skipped.push({ part: "letters", why: "rejected by the server", ids: over.slice(0, 60) });
      if (rows.length) {
        // Letters are upserted whole, so two officers editing the same letter at the
        // same moment silently overwrite each other — last save wins and the other
        // one's steps disappear. Nothing here merges them, but a write landing on top
        // of a different account's changed copy is now named in the system log, so the
        // office can see the collision instead of discovering it a week later. It is
        // deliberately not reported in "skipped": the row really was written, and the
        // browser would treat a skipped id as a refusal and drop its queue entry.
        let cur = [];
        try {
          cur = await dbCall(supabase.from("letters").select("id,doc,updated_by").in("id", rows.map((r) => r.id))) || [];
        } catch { cur = []; }
        for (const r of rows) {
          const old = cur.find((x) => String(x.id) === r.id);
          const safeLetter = { ...r.doc };
          if (old && old.doc && typeof old.doc === "object" && Number.isFinite(old.doc.createdAt)) {
            safeLetter.createdAt = old.doc.createdAt;
          } else {
            safeLetter.createdAt = Number.isFinite(safeLetter.createdAt) ? safeLetter.createdAt : now;
          }
          r.doc = safeLetter;
        }
        // Members cannot create/enter new letters. They may only update letters
        // already entered and assigned to them.
        const callerAcc = accDoc ? accFor(accDoc, caller) : null;
        if (callerAcc && callerAcc.role === "member") {
          let meName = null;
          try {
            const ur = await dbCall(supabase.from("users").select("name").eq("u", caller).maybeSingle());
            meName = ur && ur.name ? String(ur.name) : null;
          } catch { meName = null; }
          const allow = [], blocked = [];
          for (const r of rows) {
            const old = cur.find((x) => String(x.id) === r.id);
            const assigned = old && old.doc && String(old.doc.admin || "") === String(meName || "");
            if (!old || !meName || !assigned) blocked.push(r.id); else allow.push(r);
          }
          if (blocked.length) skipped.push({ part: "letters", why: "not permitted", ids: blocked.slice(0, 60) });
          rows.length = 0; rows.push(...allow);
        }
        try {
          const over2 = [];
          for (const r of rows) {
            const old = cur.find((x) => String(x.id) === r.id);
            if (!old || !old.doc || String(old.updated_by || "") === String(caller)) continue;
            if (JSON.stringify(old.doc) === JSON.stringify(r.doc)) continue;
            over2.push(String(old.doc.ref || r.doc.ref || r.id));
          }
          if (over2.length) {
            await appendSys(supabase, over2.length + " letter(s) re-saved over another account's copy: " + over2.slice(0, 5).join(", "), caller);
          }
        } catch { /* the write matters more than the notice */ }
        if (rows.length) await dbCall(supabase.from("letters").upsert(rows));
      }
    }
  }
  if (body.delIds !== undefined) {
    if (!canP(accDoc, caller, "delete")) deny("delete");
    else if (!Array.isArray(body.delIds)) deny("delete");
    else {
      const ok = body.delIds.map(String).filter((x) => ID_RE.test(x)).slice(0, 120);
      const bad = body.delIds.map(String).filter((x) => !ID_RE.test(x));
      if (bad.length) skipped.push({ part: "delete", why: "bad id", ids: bad.slice(0, 60) });
      if (ok.length) await dbCall(supabase.from("letters").delete().in("id", ok));
    }
  }
  if (body.delOutbox !== undefined) {
    // Permanent deletion is deliberately narrower than the whole-outbox mirror: an
    // officer can remove only notices addressed to them, while an account administrator
    // can clean up office rows. The query is addressed to the requested row keys, so
    // neither role needs to read or rewrite anybody else's notification history.
    if (!Array.isArray(body.delOutbox)) deny("delete notifications");
    else {
      // Letter ids are clock-based, but notification ids also include srv-/selftest-
      // and legacy values. Accept the existing outbox's bounded id shape, not ID_RE.
      const valid = (x) => typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,59}$/.test(x);
      const requested = body.delOutbox, bad = requested.filter((x) => !valid(x));
      const ok = [...new Set(requested.filter(valid))].slice(0, 120);
      if (bad.length || requested.length > 120) skipped.push({ part: "delete notifications", why: "bad id or past the cap" });
      if (ok.length) {
        const targets = await dbCall(supabase.from("outbox").select("id,doc").in("id", ok)) || [];
        const ur = await dbCall(supabase.from("users").select("name").eq("u", caller).maybeSingle());
        const meName = ur && ur.name ? String(ur.name) : "", all = canP(accDoc, caller, "users");
        const allow = targets.filter((r) => all || (r && r.doc && r.doc.to === meName));
        const blocked = targets.filter((r) => !all && !(r && r.doc && r.doc.to === meName)).map((r) => String(r.id));
        if (blocked.length) skipped.push({ part: "delete notifications", why: "not permitted", ids: blocked });
        if (allow.length) {
          await dbCall(supabase.from("outbox").delete().in("id", allow.map((r) => String(r.id))));
          await appendSys(supabase, "Deleted " + allow.length + " notification(s)", meName || caller);
        }
      }
    }
  }
  if (body.audit !== undefined) {
    if (!Array.isArray(body.audit)) deny("audit");
    else {
      const rows = body.audit.slice(0, 400).map((e) => ({
        id: str(e && e.aid, 60), at: iso(Number(e && e.at) || Date.now()), by: str(e && e.by, 40),
        lid: String(e && e.id !== undefined ? e.id : "").slice(0, 40), ref: str(e && e.ref, 64), t: str(e && e.t, 300),
      }));
      const fresh = rows.filter((r) => r.id && !agedOut(r.at));
      // Aged rows are dropped quietly. Telling the browser about them would make it
      // treat its own audit queue as refused work and shed log lines that are safe to
      // keep in the browser.
      if (fresh.length !== Math.min(body.audit.length, 400)) skipped.push({ part: "audit", why: "rows without an id" });
      if (fresh.length) await dbCall(supabase.from("audit").upsert(fresh));
    }
  }
  if (body.sys !== undefined) {
    if (!Array.isArray(body.sys)) deny("syslog");
    else {
      const rows = body.sys.slice(0, 400).map((e) => ({
        id: str(e && e.sid, 60), at: iso(Number(e && e.at) || Date.now()), by: str(e && e.by, 40), t: str(e && e.t, 300),
      }));
      const fresh = rows.filter((r) => r.id && !agedOut(r.at));
      if (fresh.length !== Math.min(body.sys.length, 400)) skipped.push({ part: "syslog", why: "rows without an id" });
      if (fresh.length) await dbCall(supabase.from("syslog").upsert(fresh));
    }
  }
  if (body.outbox !== undefined) {
    // The page mirrors the whole outbox it was given by snapshot() and re-sends the
    // entire array whenever a notification arrives, so this cap has to stay above what
    // snapshot can hand back. With the old 300 the office passed it and every push from
    // an admin browser failed with invalid_outbox, which left the client queue stuck
    // dirty forever.
    if (!Array.isArray(body.outbox)) deny("outbox");
    else {
      const named = body.outbox.filter((o) => o && typeof o === "object" && typeof o.id === "string" && o.id.length <= 60)
        .slice(0, 2500);
      // Notifications stored before appendOutbox was corrected sit under a row key that
      // is not their own id. The mirror below addresses rows by document id, so one of
      // those old rows would be re-inserted as a second copy every time any browser
      // pushed, and only one of the pair could ever be marked read. Where the document
      // already lives under a legacy key, that row is the one that gets updated instead.
      const live = await dbCall(supabase.from("outbox").select("id,doc"));
      const keys = new Set((live || []).map((r) => String(r.id)));
      const legacy = {};
      for (const r of live || []) {
        const d = r && r.doc;
        if (d && typeof d.id === "string" && String(r.id) !== d.id) legacy[d.id] = String(r.id);
      }
      // readAt is recorded here rather than trusted from the payload: the office needs
      // to know WHEN an officer took notice, and a browser has no reason to be honest
      // about a time it could make up. Only a copy that really was unread on the
      // server counts as the moment it was read.
      const wasRead = {};
      for (const r of live || []) {
        const d = r && r.doc;
        if (!d) continue;
        if (d.read === true) wasRead[String(r.id)] = true;
        if (d.read === true && typeof d.id === "string") wasRead[d.id] = true;
      }
      // The stamps themselves are only ever written here or by the server's own passes.
      // Dropping a browser's copy costs nothing, because the office server's upsert puts
      // the stored value back on any row that already exists — so what is actually being
      // prevented is a forged one: a PC could otherwise invent a delivery time for a
      // notice it never received, start the reminder ladder early, or supply a "read"
      // timestamp for a notice whose real read time the server never recorded.
      const rows = named.map((o) => {
        const doc = Object.assign({}, o);
        for (const k of ["seenAt", "readAt", "reminders", "remindAt"]) delete doc[k];
        if (doc.read === true && !wasRead[String(o.id)] && !wasRead[legacy[String(o.id)] || ""]) doc.readAt = Date.now();
        return { id: o.id, at: iso(Number(o.at) || Date.now()), doc };
      })
        // Same reason as the audit and syslog filter: a notification the server has
        // already archived must not be re-inserted by a browser still holding it.
        .filter((r) => !agedOut(r.at))
        .map((r) => (!keys.has(r.id) && legacy[r.doc.id] ? { id: legacy[r.doc.id], at: r.at, doc: r.doc } : r));
      // Only the named count is compared, so aging a row out is not reported back to
      // the browser as a refusal — that would make it shed real notifications.
      if (body.outbox.length > named.length) skipped.push({ part: "outbox", why: "rows without an id or past the cap" });
      if (rows.length) await dbCall(supabase.from("outbox").upsert(rows));
    }
  }
  if (body.docs && typeof body.docs === "object" && !Array.isArray(body.docs)) {
    const droppedDocs = [];
    if (body.docs.set !== undefined || body.docs.em !== undefined || body.docs.insts !== undefined) {
      if (!canP(accDoc, caller, "settings")) {
        deny("settings");
        for (const k of ["set", "em", "insts"]) {
          if (body.docs[k] !== undefined) droppedDocs.push(k);
          delete body.docs[k];
        }
      }
    }
    for (const key of KEYS) {
      if (body.docs[key] === undefined) continue;
      let doc = body.docs[key];
      if (key === "acc") {
        const cur = await loadAcc(supabase);
        const r = sanitizeAcc(cur, doc && typeof doc === "object" ? doc : {}, caller);
        if (r.error) { droppedDocs.push(key); skipped.push({ part: "doc:" + key, why: r.error }); continue; }
        doc = r.doc;
      }
      if (doc === null || typeof doc !== "object") { droppedDocs.push(key); skipped.push({ part: "doc:" + key, why: "not an object" }); continue; }
      if (key === "set") {
        // The office alert defaults live in this same document, so they get the same
        // normalisation here: the permission to write `set` is the permission to set them.
        doc = Object.assign({}, doc, { alerts: alertBlock(doc.alerts, true) });
      }
      if (JSON.stringify(doc).length > 4 * 1024 * 1024) { droppedDocs.push(key); skipped.push({ part: "doc:" + key, why: "too large" }); continue; }
      await dbCall(supabase.from("kv").upsert({ key, doc, updated_at: iso(now), updated_by: caller }));
    }
    if (droppedDocs.length) outSkippedDocs = droppedDocs;
  }
  // Sliding session refresh for active writers.
  if (ms(s.expires_at) - now < 2 * 3600 * 1000) {
    try { await supabase.from("sessions").update({ expires_at: iso(now + SESSION_MS) }).eq("token", s.token); } catch { /* best effort */ }
  }
  return json(skipped.length ? { ok: true, t: now, skipped, skippedDocs: outSkippedDocs } : { ok: true, t: now, skippedDocs: outSkippedDocs });
}

async function setpw(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const o = typeof body.o === "string" ? body.o : "", n = typeof body.n === "string" ? body.n : "";
  if (n.length < 8 || n.length > 200) return json({ error: "invalid_password" }, 400);
  if (o === n) return json({ error: "same_password" }, 400);
  const ur = await dbCall(supabase.from("users").select("u,name,hash").eq("u", s.u).maybeSingle());
  if (!ur || !ur.u) return json({ error: "unauthorized" }, 401);
  if (!(await checkPw(ur.hash, o)).ok) return json({ error: "wrong_password" }, 403);
  await dbCall(supabase.from("users").update({ hash: await hashPw(n) }).eq("u", s.u));
  // A successful change is what lifts a forced first-login change.
  const acc = await loadAcc(supabase);
  if (acc[s.u] && acc[s.u].pw_tmp) {
    const a = accFor(acc, s.u);
    a.pw_tmp = false;
    acc[s.u] = a;
    await saveAcc(supabase, acc, s.u);
  }
  await appendSys(supabase, "Changed password", ur.name || s.u);
  return json({ ok: true });
}

async function verify(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const pw = typeof body.pw === "string" ? body.pw.slice(0, 200) : "";
  const ur = await dbCall(supabase.from("users").select("u,name,hash").eq("u", s.u).maybeSingle());
  if (!ur || !ur.u) return json({ error: "unauthorized" }, 401);
  if (!(await checkPw(ur.hash, pw)).ok) return json({ error: "wrong_password" }, 403);
  return json({ ok: true });
}

// A hand-out password for member accounts. Ambiguous characters are excluded
// because it is read over the phone or written on paper by an administrator.
function tempPw() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ", a = "abcdefghijkmnpqrstuvwxyz", d = "23456789";
  const pick = (s) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
  return "Pp" + pick(d) + pick(d) + pick(d) + pick(d) + "@" + pick(A) + pick(a) + pick(a) + pick(d);
}

async function newuser(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const acc = await loadAcc(supabase);
  if (!canP(acc, s.u, "users")) return json({ error: "forbidden" }, 403);
  // Creating administrator accounts is reserved for the developer account (admin1).
  const wantAdmin = body.admin === true;
  if (wantAdmin && s.u !== "admin1") return json({ error: "forbidden" }, 403);
  const u = str(body.u, 40).toLowerCase().trim();
  const name = str(body.name, 60).trim();
  const pw = typeof body.pw === "string" ? body.pw : "";
  if (!U_RE.test(u) || !name) return json({ error: "invalid" }, 400);
  // A display name is painted into tables, avatars and print headers. Staff names
  // never need angle brackets, so they are refused rather than trusted to every
  // renderer getting the escaping right.
  if (/[<>]/.test(name)) return json({ error: "invalid_name" }, 400);
  if (!wantAdmin && ADMIN_RE.test(u)) return json({ error: "reserved" }, 400);
  if (pw.length < 8 || pw.length > 200) return json({ error: "invalid_password" }, 400);
  const clash = await dbCall(supabase.from("users").select("u").eq("u", u).maybeSingle());
  let replaced = false;
  if (clash && clash.u) {
    // Re-creating an existing staff ID is allowed only when the old account was
    // never signed in: it is replaced outright with the new details.
    if (body.replace !== true) return json({ error: "user_exists" }, 409);
    if (acc[u] && acc[u].last) return json({ error: "user_in_use" }, 409);
    const sess = await dbCall(supabase.from("sessions").select("token").eq("u", u));
    if (sess && sess.length) return json({ error: "user_in_use" }, 409);
    replaced = true;
    await dbCall(supabase.from("users").update({ name, hash: await hashPw(pw) }).eq("u", u));
  } else {
    await dbCall(supabase.from("users").insert({ u, name, hash: await hashPw(pw) }));
  }
  const na = accFor(acc, u);
  if (wantAdmin) {
    // New administrators inherit the standard admin permission pack (admin2 as template).
    // On a fresh install admin2 may not exist yet, so fall back to admin1's full pack —
    // otherwise a promoted admin silently ends up with member-level permissions.
    const tpl = (acc["admin2"] || {}).perms || accFor(acc, "admin1").perms || {};
    for (const p of Object.keys(tpl)) na.perms[p] = tpl[p];
  }
  acc[u] = Object.assign(na, { status: "Active", pw_tmp: true });
  await saveAcc(supabase, acc, s.u);
  const caller = await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle());
  const callerName = (caller && caller.name) || s.u;
  const users = await dbCall(supabase.from("users").select("u,name").order("u"));
  await appendSys(supabase, (replaced ? "Replaced unused account " : "Created " + (wantAdmin ? "administrator" : "member") + " account ") + u + " (" + name + ")", callerName);
  await appendOutbox(supabase, name, "Your LetterTrack account is ready",
    wantAdmin
      ? "An administrator account was created for you by " + callerName + ". Sign in using Admin login, then change your password on your profile."
      : "An account was created for you by " + callerName + ". Sign in using Member login, then change your password on your profile.");
  return json({ ok: true, u, name, users, replaced });
}

async function resetpw(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const acc = await loadAcc(supabase);
  if (!canP(acc, s.u, "users")) return json({ error: "forbidden" }, 403);
  const u = str(body.u, 40).toLowerCase().trim();
  const m = ADMIN_RE.exec(u);
  if (!m && !U_RE.test(u)) return json({ error: "unknown_user" }, 400);
  const target = await dbCall(supabase.from("users").select("u,name").eq("u", u).maybeSingle());
  if (!target || !target.u) return json({ error: "unknown_user" }, 400);
  const caller = await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle());
  const callerName = (caller && caller.name) || s.u;
  // Every reset gets a fresh, unguessable password that is returned only to the
  // administrator who asked for it. The old Admin<N>@2026 convention meant anyone
  // who had read the source could take over an admin account after a reset.
  // An administrator can also hand over a chosen password — this is how the
  // registration form reissues an existing staff ID without a dead-end error.
  const given = typeof body.pw === "string" ? body.pw : "";
  const pw = given.length >= 8 && given.length <= 200 ? given : tempPw();
  await dbCall(supabase.from("users").update({ hash: await hashPw(pw) }).eq("u", u));
  if (!m) {
    const a = accFor(acc, u);
    a.pw_tmp = true;
    acc[u] = a;
    await saveAcc(supabase, acc, s.u);
  }
  // A reset is also how the office clears a sign-in cooldown, so it never has to
  // wait out the timer for an account that has just been handed a new password.
  if (acc[u] && acc[u].cool) {
    const c = accFor(acc, u);
    delete c.cool;
    acc[u] = c;
    await saveAcc(supabase, acc, s.u);
  }
  await appendSys(supabase, "Reset password of " + u, callerName);
  await appendOutbox(supabase, target.name, "Security alert: Your password was reset by " + callerName, "Your password was reset by " + callerName + ". Collect your new password from the administrator and change it at your next sign-in.");
  return json({ ok: true, pw: pw });
}

// A status change or demotion must close sessions that are already open. Clearing
// acc[u].sess alone did nothing: sessionOf() validates the sessions table, not that
// list, so an officer kept full access for the rest of the 12-hour token life.
async function revokeSessions(supabase, u) {
  try { await supabase.from("sessions").delete().eq("u", u); } catch { /* best effort */ }
}

async function setstatus(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const acc = await loadAcc(supabase);
  if (!canP(acc, s.u, "users")) return json({ error: "forbidden" }, 403);
  const u = str(body.u, 40).toLowerCase().trim();
  const st = body.st === "Active" || body.st === "Inactive" ? body.st : "";
  if (!u || !st || u === s.u) return json({ error: "invalid" }, 400);
  const target = await dbCall(supabase.from("users").select("u,name").eq("u", u).maybeSingle());
  if (!target || !target.u) return json({ error: "unknown_user" }, 400);
  const caller = await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle());
  const callerName = (caller && caller.name) || s.u;
  const a = accFor(acc, u);
  a.status = st;
  if (st === "Inactive") { a.sess = []; await revokeSessions(supabase, u); }
  acc[u] = a;
  await saveAcc(supabase, acc, s.u);
  await appendSys(supabase, (st === "Active" ? "Activated" : "Deactivated") + " user " + u, callerName);
  await appendOutbox(supabase, target.name, "Security alert: Your account was " + (st === "Active" ? "activated" : "deactivated") + " by " + callerName, "Your account was " + (st === "Active" ? "activated" : "deactivated") + " by " + callerName + ".");
  return json({ ok: true, acc });
}

async function cleanupmembers(request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  if (s.u !== "admin1") return json({ error: "forbidden" }, 403);
  const users = await dbCall(supabase.from("users").select("u,name").order("u")) || [];
  const acc = await loadAcc(supabase);
  const remove = users.filter((row) => {
    const u = String(row && row.u || "").toLowerCase();
    const id = /^sp\/psc\/(\d+)$/i.exec(u);
    if (!id || ADMIN_RE.test(u) || (acc[u] && acc[u].role === "admin")) return false;
    const n = Number(id[1]);
    return !RETAINED_MEMBER_RANGES.some(([from, to]) => n >= from && n <= to);
  });
  if (!remove.length) return json({ ok: true, removed: 0, removedUsers: [], users, acc });
  const ids = remove.map((row) => String(row.u).toLowerCase());
  await dbCall(supabase.from("sessions").delete().in("u", ids));
  await dbCall(supabase.from("users").delete().in("u", ids));
  ids.forEach((u) => { delete acc[u]; });
  await saveAcc(supabase, acc, s.u);
  const remainingNames = new Set(users.filter((row) => !ids.includes(String(row.u).toLowerCase())).map((row) => String(row.name || "")));
  const removedNames = new Set(remove.map((row) => String(row.name || "")).filter((name) => name && !remainingNames.has(name)));
  for (const key of ["prof", "em"]) {
    const row = await dbCall(supabase.from("kv").select("key,doc").eq("key", key).maybeSingle());
    if (!row || !row.doc || typeof row.doc !== "object" || Array.isArray(row.doc)) continue;
    const doc = { ...row.doc };
    let changed = false;
    removedNames.forEach((name) => {
      if (Object.prototype.hasOwnProperty.call(doc, name)) { delete doc[name]; changed = true; }
    });
    if (changed) await dbCall(supabase.from("kv").upsert({ key, doc, updated_at: iso(Date.now()), updated_by: s.u }));
  }
  const caller = await dbCall(supabase.from("users").select("name").eq("u", s.u).maybeSingle());
  await appendSys(supabase, "Removed " + ids.length + " out-of-range SP/PSC member account(s)", (caller && caller.name) || s.u);
  const remainingUsers = await dbCall(supabase.from("users").select("u,name").order("u"));
  return json({ ok: true, removed: ids.length, removedUsers: remove.map((row) => ({ u: row.u, name: row.name })), users: remainingUsers, acc });
}

// Promote a member to Administrator, or move an administrator back to a member
// account, without touching anyone's username or password.
async function setrole(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  // Same rule as creating an administrator: this is the developer account's job.
  if (s.u !== "admin1") return json({ error: "forbidden" }, 403);
  const acc = await loadAcc(supabase);
  const u = str(body.u, 40).toLowerCase().trim();
  const role = body.role === "admin" || body.role === "member" ? body.role : "";
  // Admin 1 cannot change their own role, so the one account that can administer
  // accounts can never lock itself out of the app.
  if (!u || !role || u === s.u) return json({ error: "invalid" }, 400);
  const target = await dbCall(supabase.from("users").select("u,name").eq("u", u).maybeSingle());
  if (!target || !target.u) return json({ error: "unknown_user" }, 400);
  const a = accFor(acc, u);
  if (a.role === role) return json({ ok: true, unchanged: true, acc });
  const caller = await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle());
  const callerName = (caller && caller.name) || s.u;
  if (role === "admin") {
    // The same pack a newly created administrator gets.
    const tpl = (acc["admin2"] && acc["admin2"].perms) ? acc["admin2"].perms : accFor(acc, "admin1").perms;
    for (const p of PL) if (tpl[p] !== undefined) a.perms[p] = tpl[p];
    a.status = "Active";
  } else {
    // Demotion drops the elevated pack and every live session, so the change
    // takes effect on screens that are already open.
    for (const p of PL) a.perms[p] = PERM_DEFAULT.indexOf(p) > -1;
    a.sess = [];
    await revokeSessions(supabase, u);
  }
  a.role = role;
  acc[u] = a;
  await saveAcc(supabase, acc, s.u);
  await appendSys(supabase, (role === "admin" ? "Promoted " : "Demoted ") + u + " to " + (role === "admin" ? "administrator" : "member account"), callerName);
  await appendOutbox(supabase, target.name, "Your role was changed by " + callerName,
    role === "admin"
      ? "You are now an administrator of LetterTrack. Sign in using Admin login with the same username. Your permissions are listed on My profile."
      : "Your LetterTrack administrator rights were removed by " + callerName + ". Sign in using Member login with the same username.");
  return json({ ok: true, acc });
}

// Correcting a display name. Names are typed by hand when an account is created, and a
// stray comma or spelling follows that officer through the directory and every notice
// addressed to them, so Admin 1 can fix it without re-creating the account. The username,
// password, permissions, sessions and history all stay exactly as they were.
async function setname(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  // Same rule as roles and creating administrators: the developer account's job alone.
  if (s.u !== "admin1") return json({ error: "forbidden" }, 403);
  const u = str(body.u, 40).toLowerCase().trim();
  const name = str(body.name, 60).trim();
  if (!u || !name) return json({ error: "invalid" }, 400);
  if (/[<>]/.test(name)) return json({ error: "invalid_name" }, 400);
  // Admin 1's own name is edited on My profile, together with the rest of their details.
  if (u === s.u) return json({ error: "self" }, 400);
  const target = await dbCall(supabase.from("users").select("u,name").eq("u", u).maybeSingle());
  if (!target || !target.u) return json({ error: "unknown_user" }, 400);
  const old = target.name;
  if (old === name) return json({ ok: true, unchanged: true, u, name });
  const taken = await dbCall(supabase.from("users").select("u").eq("name", name));
  if (taken && taken.length) return json({ error: "name_taken" }, 409);
  await dbCall(supabase.from("users").update({ name }).eq("u", u));
  // The profile document and the address book are keyed by display name, so those two
  // entries move with the account. Anything stored under the new name already belonged to
  // no live account (the check above), so the renamed officer's entry wins.
  for (const key of ["prof", "em"]) {
    const r = await dbCall(supabase.from("kv").select("key,doc").eq("key", key).maybeSingle());
    const doc = r && r.doc && typeof r.doc === "object" && !Array.isArray(r.doc) ? r.doc : null;
    if (!doc || doc[old] === undefined) continue;
    const next = {};
    for (const k in doc) if (k !== old && k !== name) next[k] = doc[k];
    next[name] = doc[old];
    await dbCall(supabase.from("kv").upsert({ key, doc: next, updated_at: iso(Date.now()), updated_by: s.u }));
  }
  // Notices already delivered are addressed by name, so re-point them or the officer
  // loses the list of everything ever sent to them the moment the name changes.
  const OB = await dbCall(supabase.from("outbox").select("id,at,doc"));
  const move = (OB || []).filter((x) => x && x.doc && x.doc.to === old);
  if (move.length) {
    await dbCall(supabase.from("outbox").upsert(move.map((x) => ({
      id: x.id, at: x.at, doc: Object.assign({}, x.doc, { to: name }),
    }))));
  }
  const caller = await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle());
  const callerName = (caller && caller.name) || s.u;
  await appendSys(supabase, "Renamed account " + u + " (" + old + " to " + name + ")", callerName);
  await appendOutbox(supabase, name, "Your account name was corrected",
    "An administrator updated the display name on your LetterTrack account to " + name
    + ". Your username, password and permissions are unchanged.");
  return json({ ok: true, u, name, previous: old, moved: move.length });
}

// Who is allowed to interrupt an officer, and how loudly. An account sets its own
// block; an administrator holding the "users" permission may set it for somebody
// else, which is what the Alerts column on the accounts table drives. Only one
// record is touched, so unlike a full preferences-document push this cannot race
// another PC's edit of the same account.
async function alertpref(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const u = str(body.u, 40).toLowerCase().trim() || s.u;
  const forOther = u !== s.u;
  const acc = await loadAcc(supabase);
  if (forOther && !canP(acc, s.u, "users")) return json({ error: "forbidden" }, 403);
  const target = await dbCall(supabase.from("users").select("u,name").eq("u", u).maybeSingle());
  if (!target || !target.u) return json({ error: "unknown_user", u }, 400);
  const a = accFor(acc, u);
  const block = alertBlock(body.prefs, false);
  if (JSON.stringify(a.prefs.alert) === JSON.stringify(block)) return json({ ok: true, unchanged: true, u, alert: block, acc });
  a.prefs.alert = block;
  acc[u] = a;
  await saveAcc(supabase, acc, s.u);
  const caller = await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle());
  const callerName = (caller && caller.name) || s.u;
  // What the officer's own screen shows back, in words rather than keys.
  const how = { inherit: "the office default", all: "every notification", urgent: "only urgent notifications", quiet: "silent - the list only", off: "no alerts" }[block.mode];
  await appendSys(supabase, (forOther ? "Set the alerts of " + u + " to " : "Updated my alert settings to ") + how, callerName);
  if (forOther) {
    await appendOutbox(supabase, target.name, "Your alert settings were changed by " + callerName,
      "An administrator set your LetterTrack alerts to " + how + ". You can change this yourself on My profile, under Preferences.");
  }
  return json({ ok: true, u, alert: block, acc });
}

async function restore(body, request, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ error: "unauthorized" }, 401);
  const acc = await loadAcc(supabase);
  if (!canP(acc, s.u, "backup")) return json({ error: "forbidden" }, 403);
  if (!Array.isArray(body.data) || body.data.length > 2000) return json({ error: "invalid_data" }, 400);
  for (const l of body.data) if (!checkLetter(l)) return json({ error: "invalid_letter" }, 400);
  const A = Array.isArray(body.audit) && body.audit.length <= 1500 ? body.audit : [];
  const O = Array.isArray(body.outbox) && body.outbox.length <= 500 ? body.outbox : [];
  const Y = Array.isArray(body.sys) && body.sys.length <= 800 ? body.sys : [];
  for (const e of A) if (!e || typeof e !== "object") return json({ error: "invalid_audit" }, 400);
  for (const e of O) if (!e || typeof e !== "object") return json({ error: "invalid_outbox" }, 400);
  const now = Date.now(), stamp = iso(now);
  await dbCall(supabase.from("letters").delete().neq("id", ""));
  if (body.data.length) await dbCall(supabase.from("letters").upsert(body.data.map((l) => ({ id: String(l.id), doc: l, updated_at: stamp, updated_by: s.u }))));
  await dbCall(supabase.from("audit").delete().neq("id", ""));
  if (A.length) await dbCall(supabase.from("audit").upsert(A.map((e) => ({
    id: "rst-" + crypto.randomUUID(), at: iso(Number(e.at) || now), by: str(e.by, 40),
    lid: String(e.id !== undefined ? e.id : "").slice(0, 40), ref: str(e.ref, 64), t: str(e.t, 300),
  }))));
  await dbCall(supabase.from("syslog").delete().neq("id", ""));
  if (Y.length) await dbCall(supabase.from("syslog").upsert(Y.map((e) => ({
    id: "rst-" + crypto.randomUUID(), at: iso(Number(e.at) || now), by: str(e.by, 40), t: str(e.t, 300),
  }))));
  await dbCall(supabase.from("outbox").delete().neq("id", ""));
  if (O.length) await dbCall(supabase.from("outbox").upsert(O.filter((o) => o && typeof o.id === "string" && o.id.length <= 60).map((o) => ({ id: o.id, at: iso(Number(o.at) || now), doc: o }))));
  if (body.em && typeof body.em === "object" && !Array.isArray(body.em)) await dbCall(supabase.from("kv").upsert({ key: "em", doc: body.em, updated_at: stamp, updated_by: s.u }));
  if (body.prof && typeof body.prof === "object" && !Array.isArray(body.prof)) await dbCall(supabase.from("kv").upsert({ key: "prof", doc: body.prof, updated_at: stamp, updated_by: s.u }));
  if (body.set && typeof body.set === "object" && !Array.isArray(body.set)) await dbCall(supabase.from("kv").upsert({ key: "set", doc: body.set, updated_at: stamp, updated_by: s.u }));
  await appendSys(supabase, "Restored backup (" + body.data.length + " letters)", (await dbCall(supabase.from("users").select("u,name").eq("u", s.u).maybeSingle()) || {}).name || s.u);
  return json({ ok: true });
}

async function logout(request, body, supabase) {
  const s = await sessionOf(request, supabase);
  if (!s) return json({ ok: true });
  try { await supabase.from("sessions").delete().eq("token", s.token); } catch { /* best effort */ }
  return json({ ok: true });
}

export async function handleApp({ request, supabase }) {
  const params = new URL(request.url).searchParams;
  const q = params.get("action") || "";
  try {
    if (request.method === "GET") {
      if (q === "ping") return json({ ok: true, t: Date.now() });
      if (q === "snapshot") return await snapshot(request, supabase);
      if (q === "notifications") return await notificationHistory(request, supabase, params);
      return json({ error: "not_found" }, 404);
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { allow: "GET, POST" });
    const body = await readBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_body" }, 400);
    const act = q || String(body.action || "");
    switch (act) {
      case "login": return await login(body, request, supabase);
      case "logout": return await logout(request, body, supabase);
      case "push": return await push(body, request, supabase);
      case "setpw": return await setpw(body, request, supabase);
      case "verify": return await verify(body, request, supabase);
      case "resetpw": return await resetpw(body, request, supabase);
      case "newuser": return await newuser(body, request, supabase);
      case "setstatus": return await setstatus(body, request, supabase);
      case "cleanupmembers": return await cleanupmembers(request, supabase);
      case "setrole": return await setrole(body, request, supabase);
      case "setname": return await setname(body, request, supabase);
      case "alertpref": return await alertpref(body, request, supabase);
      case "restore": return await restore(body, request, supabase);
      default: return json({ error: "not_found" }, 404);
    }
  } catch (e) {
    // Never swallow a logic error as a database failure without a trace: on an
    // offline office server this console is the only place a fault can be seen.
    console.error("app request failed:", q || "unknown", e && (e.stack || e.message || e));
    return json({ error: "database_request_failed" }, 503);
  }
}
