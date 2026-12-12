// Rosie & Roxy vaccine tracker API. All /api/* requests require the DOGS_PIN secret in x-dogs-pin.
// Records can carry a vet bill and an insurance claim; each dog can have one insurance policy (the card on its summary).
// Paperwork (photos and PDFs of vet records) is stored privately in R2 (FILES) and served only through /api/docs/:id.
const DOGS = ["Rosie", "Roxy"];
const STATUSES = ["done", "scheduled", "tbd"];
const CLAIMS = ["", "todo", "filed", "paid", "denied"];
const PLANS = ["", "Accident & illness", "Accident only"];
const MAX_CENTS = 100000000; // $1,000,000
const DOC_TYPES = { "image/jpeg": "image", "image/png": "image", "image/webp": "image", "image/heic": "image", "image/heif": "image", "application/pdf": "pdf" };
const MAX_DOC_BYTES = 20 * 1024 * 1024;
const MAX_DOCS_PER_RECORD = 20;
const DOC_ID = /^[a-f0-9]{32}$/;

// Applied once, only when the table is empty. Dates are ISO (yyyy-mm-dd).
const seed = [
  ["Rosie","Distemper/Adenovirus type 1&2","2022-09-19","done","Green Mountain Animal Hospital","52.4",""],
  ["Rosie","Parvo Virus","2022-09-19","done","Green Mountain Animal Hospital","",""],
  ["Rosie","Leptospira","2022-09-19","done","Green Mountain Animal Hospital","",""],
  ["Rosie","Rabies","2022-09-19","done","Green Mountain Animal Hospital","",""],
  ["Rosie","Rabies","2025-09-12","done","Mesa Veterinary Hospital","64",""],
  ["Roxy","DA2PPV","2026-05-26","done","Foothills Animal Shelter","",""],
  ["Roxy","Pyrantel Pamoate","2026-05-26","done","Foothills Animal Shelter","",""],
  ["Roxy","Bordetella","2026-05-26","done","Foothills Animal Shelter","",""],
  ["Roxy","Spayed","2026-05-28","done","Foothills Animal Shelter","14.11",""],
  ["Roxy","Rabies","2026-05-28","done","Foothills Animal Shelter","",""],
  ["Roxy","Pyrantel Pamoate","2026-06-11","done","Foothills Animal Shelter","",""],
  ["Roxy","DA2PP","2026-06-11","done","Foothills Animal Shelter","",""],
  ["Rosie","1 of 2: Leptospirosis","2026-06-24","done","Humane Colorado","",""],
  ["Roxy","1 of 2: Leptospirosis","2026-06-24","done","Humane Colorado","",""],
  ["Roxy","DA2PPV","2026-07-02","done","Foothills Animal Shelter","",""],
  ["Roxy","Pyrantel Pamoate","2026-07-02","done","Foothills Animal Shelter","",""],
  ["Rosie","2 of 2: Leptospirosis","2026-07-18","done","Humane Colorado","",""],
  ["Roxy","2 of 2: Leptospirosis","2026-07-18","done","Humane Colorado","",""],
  ["Rosie","Wellness check up","2026-08-01","done","Humane Colorado","60","Teeth extraction needed ~$550"],
  ["Roxy","Wellness check up","2026-08-01","done","Humane Colorado","30",""],
  ["Roxy","Bordetella","2027-05-26","tbd","Foothills Animal Shelter","",""],
  ["Roxy","Rabies","2027-05-28","tbd","Foothills Animal Shelter","",""],
  ["Rosie","Rabies","2028-09-12","tbd","","",""],
  ["Roxy","DA2PPV","2027-07-02","tbd","Foothills Animal Shelter","",""],
  ["Roxy","Pyrantel Pamoate","2027-07-02","tbd","Foothills Animal Shelter","",""]
];

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function ensureSchema(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY AUTOINCREMENT, dog TEXT NOT NULL, item TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL, vendor TEXT NOT NULL DEFAULT '', weight TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
    db.prepare("CREATE TABLE IF NOT EXISTS app_seeds (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
    db.prepare("CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, label TEXT NOT NULL DEFAULT '', content_type TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
    db.prepare("CREATE TABLE IF NOT EXISTS record_docs (record_id INTEGER NOT NULL, doc_id TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (record_id, doc_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS policies (dog TEXT PRIMARY KEY, insurer TEXT NOT NULL, plan TEXT NOT NULL DEFAULT '', policy_number TEXT NOT NULL DEFAULT '', start_date TEXT NOT NULL DEFAULT '', deductible_cents INTEGER NOT NULL DEFAULT 0, reimbursement INTEGER NOT NULL DEFAULT 0, limit_cents INTEGER NOT NULL DEFAULT 0, premium_cents INTEGER NOT NULL DEFAULT 0, phone TEXT NOT NULL DEFAULT '', claim_days INTEGER NOT NULL DEFAULT 180, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
    db.prepare("CREATE TABLE IF NOT EXISTS policy_docs (dog TEXT NOT NULL, doc_id TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dog, doc_id))")
  ]);
  // Claim columns were added to records after launch; add them once to an older database.
  if (!(await db.prepare("SELECT 1 FROM app_seeds WHERE name = 'claims-v1'").first())) {
    const { results: cols } = await db.prepare("PRAGMA table_info(records)").all();
    const have = new Set(cols.map(c => c.name));
    const add = [
      ["cost_cents", "INTEGER NOT NULL DEFAULT 0"],
      ["claim", "TEXT NOT NULL DEFAULT ''"],
      ["reimbursed_cents", "INTEGER NOT NULL DEFAULT 0"]
    ].filter(([n]) => !have.has(n)).map(([n, t]) => db.prepare(`ALTER TABLE records ADD COLUMN ${n} ${t}`)); // check-ok: sql column names and types come from the fixed list above
    await db.batch([...add, db.prepare("INSERT OR IGNORE INTO app_seeds (name) VALUES ('claims-v1')")]);
  }
  const done = await db.prepare("SELECT 1 FROM app_seeds WHERE name = 'spreadsheet-v1'").first();
  if (done) return;
  const existing = await db.prepare("SELECT COUNT(*) AS n FROM records").first();
  const stmts = [];
  if (!existing.n) {
    for (const r of seed) stmts.push(db.prepare("INSERT INTO records (dog,item,date,status,vendor,weight,notes) VALUES (?,?,?,?,?,?,?)").bind(...r));
  }
  stmts.push(db.prepare("INSERT OR IGNORE INTO app_seeds (name) VALUES ('spreadsheet-v1')"));
  await db.batch(stmts);
}

// Strings and numbers only; any other JSON (objects, arrays, booleans) reads as "" and fails the checks that follow.
const text = (v, max) => (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, max);
// A real calendar date in yyyy-mm-dd (2026-02-31 is refused, not rolled into March).
function isDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
// Whole numbers in a range; a missing value becomes the fallback, anything else invalid becomes NaN.
function int(v, min, max, fallback = 0) {
  if (v === undefined || v === null || v === "") return fallback;
  if (typeof v !== "number" && !(typeof v === "string" && /^\d+$/.test(v))) return NaN;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
}
function cleanDocIds(docs) {
  if (docs === undefined) return undefined;
  if (!Array.isArray(docs) || docs.length > MAX_DOCS_PER_RECORD) return null;
  const ids = docs.map(d => String(d && typeof d === "object" ? d.id : d));
  if (ids.some(id => !DOC_ID.test(id)) || new Set(ids).size !== ids.length) return null;
  return ids;
}

function clean(body) {
  const r = { dog: text(body.dog, 20), item: text(body.item, 120), date: text(body.date, 11), status: text(body.status, 12),
    vendor: text(body.vendor, 120), weight: text(body.weight, 20), notes: text(body.notes, 500),
    cost_cents: int(body.cost_cents, 0, MAX_CENTS), claim: text(body.claim, 10), reimbursed_cents: int(body.reimbursed_cents, 0, MAX_CENTS) };
  if (!DOGS.includes(r.dog)) return null;
  if (!r.item) return null;
  if (!isDate(r.date)) return null;
  if (!STATUSES.includes(r.status)) return null;
  if ((body.claim !== undefined && typeof body.claim !== "string") || !CLAIMS.includes(r.claim) || Number.isNaN(r.cost_cents) || Number.isNaN(r.reimbursed_cents)) return null;
  if (r.cost_cents && r.reimbursed_cents > r.cost_cents) return null;
  const docs = cleanDocIds(body.docs);
  if (docs === null) return null;
  if (docs) r.docs = docs;
  return r;
}

function cleanPolicy(body) {
  if (!body || typeof body !== "object") return null;
  const p = { insurer: text(body.insurer, 80), plan: text(body.plan, 40), policy_number: text(body.policy_number, 40),
    start_date: text(body.start_date, 11), deductible_cents: int(body.deductible_cents, 0, MAX_CENTS),
    reimbursement: int(body.reimbursement, 0, 100), limit_cents: int(body.limit_cents, 0, MAX_CENTS),
    premium_cents: int(body.premium_cents, 0, MAX_CENTS), phone: text(body.phone, 30),
    claim_days: int(body.claim_days, 1, 730, 180), notes: text(body.notes, 500) };
  if (!p.insurer || !PLANS.includes(p.plan)) return null;
  if (p.start_date && !isDate(p.start_date)) return null;
  if (!/^[0-9+()\-. ]*$/.test(p.phone)) return null;
  if (["deductible_cents", "reimbursement", "limit_cents", "premium_cents", "claim_days"].some(k => Number.isNaN(p[k]))) return null;
  const docs = cleanDocIds(body.docs);
  if (docs === null) return null;
  if (docs) p.docs = docs;
  return p;
}
const POLICY_COLS = ["insurer", "plan", "policy_number", "start_date", "deductible_cents", "reimbursement", "limit_cents", "premium_cents", "phone", "claim_days", "notes"];

async function handlePolicies(request, env, url) {
  const m = url.pathname.match(/^\/api\/policies(?:\/(\w+))?$/);
  if (!m) return json({ error: "Not found." }, 404);
  const dog = m[1];
  if (!dog && request.method === "GET") {
    const { results } = await env.DB.prepare(`SELECT dog,${POLICY_COLS.join(",")} FROM policies ORDER BY dog`).all(); // check-ok: sql POLICY_COLS is a constant list of column names
    const { results: links } = await env.DB.prepare("SELECT pd.dog, d.id, d.label, d.content_type FROM policy_docs pd JOIN docs d ON d.id = pd.doc_id ORDER BY pd.dog, pd.position").all();
    return json({ policies: results.map(p => ({ ...p, docs: links.filter(l => l.dog === p.dog).map(l => ({ id: l.id, label: l.label, type: DOC_TYPES[l.content_type] || "image" })) })) });
  }
  if (!dog || !DOGS.includes(dog)) return json({ error: "Not found." }, 404);
  if (request.method === "PUT") {
    const p = cleanPolicy(await request.json().catch(() => null));
    if (!p) return json({ error: "Check the insurer, plan, dates and amounts." }, 400);
    if (!(await docsExist(env.DB, p.docs))) return json({ error: "One of the attached files is missing." }, 400);
    const vals = POLICY_COLS.map(k => p[k]);
    const stmts = [env.DB.prepare(`INSERT INTO policies (dog,${POLICY_COLS.join(",")}) VALUES (?${",?".repeat(POLICY_COLS.length)}) -- check-ok: sql POLICY_COLS is a constant list; values are bound
      ON CONFLICT(dog) DO UPDATE SET ${POLICY_COLS.map(k => `${k}=excluded.${k}`).join(",")}, updated_at=CURRENT_TIMESTAMP`).bind(dog, ...vals)];
    if (p.docs) stmts.push(env.DB.prepare("DELETE FROM policy_docs WHERE dog=?").bind(dog),
      ...p.docs.map((id, i) => env.DB.prepare("INSERT INTO policy_docs (dog,doc_id,position) VALUES (?,?,?)").bind(dog, id, i)));
    await env.DB.batch(stmts);
    return json({ ok: true });
  }
  if (request.method === "DELETE") {
    // The files stay stored; only the policy and its links to them go.
    await env.DB.batch([env.DB.prepare("DELETE FROM policy_docs WHERE dog=?").bind(dog), env.DB.prepare("DELETE FROM policies WHERE dog=?").bind(dog)]);
    return json({ ok: true });
  }
  return json({ error: "Method not allowed." }, 405);
}

// True when every id names a stored doc.
async function docsExist(db, ids) {
  if (!ids || !ids.length) return true;
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM docs WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).first();
  return row.n === ids.length;
}
const linkStmts = (db, recordId, ids) => [
  db.prepare("DELETE FROM record_docs WHERE record_id=?").bind(recordId),
  ...ids.map((id, i) => db.prepare("INSERT INTO record_docs (record_id,doc_id,position) VALUES (?,?,?)").bind(recordId, id, i))
];

// Checks the file's first bytes match its declared type, so a page can't be served as an image.
function sniffOk(type, b) {
  const at = (o, ...v) => v.every((x, i) => b[o + i] === x);
  if (type === "image/jpeg") return at(0, 0xff, 0xd8, 0xff);
  if (type === "image/png") return at(0, 0x89, 0x50, 0x4e, 0x47);
  if (type === "image/webp") return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50);
  if (type === "image/heic" || type === "image/heif") return at(4, 0x66, 0x74, 0x79, 0x70);
  if (type === "application/pdf") return at(0, 0x25, 0x50, 0x44, 0x46);
  return false;
}
function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

async function handleDocs(request, env, url) {
  const m = url.pathname.match(/^\/api\/docs(?:\/([a-f0-9]{32}))?$/);
  if (!m) return json({ error: "Not found." }, 404);
  const id = m[1];
  if (!id && request.method === "POST") {
    const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!DOC_TYPES[type]) return json({ error: "Attach a photo (JPEG, PNG, WebP, HEIC) or a PDF." }, 415);
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MAX_DOC_BYTES) return json({ error: "That file is over 20 MB." }, 413);
    const buf = new Uint8Array(await request.arrayBuffer());
    if (!buf.length) return json({ error: "That file is empty." }, 400);
    if (buf.length > MAX_DOC_BYTES) return json({ error: "That file is over 20 MB." }, 413);
    if (!sniffOk(type, buf)) return json({ error: "That file doesn't look like the type it claims to be." }, 415);
    const label = String(url.searchParams.get("label") || "").trim().slice(0, 120);
    const docId = newId();
    await env.FILES.put(docId, buf, { httpMetadata: { contentType: type } });
    await env.DB.prepare("INSERT INTO docs (id,label,content_type,size) VALUES (?,?,?,?)").bind(docId, label, type, buf.length).run();
    return json({ id: docId, label, type: DOC_TYPES[type] }, 201);
  }
  if (id && request.method === "GET") {
    const doc = await env.DB.prepare("SELECT content_type FROM docs WHERE id=?").bind(id).first();
    if (!doc) return json({ error: "Not found." }, 404);
    const obj = await env.FILES.get(id);
    if (!obj) return json({ error: "Not found." }, 404);
    return new Response(obj.body, { headers: {
      "content-type": doc.content_type,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "content-disposition": "inline"
    } });
  }
  return json({ error: "Method not allowed." }, 405);
}

async function pinOk(request, env) {
  const given = request.headers.get("x-dogs-pin") || "";
  if (!env.DOGS_PIN || !given) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, env.DOGS_PIN].map(v => crypto.subtle.digest("SHA-256", enc.encode(v))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!(await pinOk(request, env))) return json({ error: "Wrong or missing PIN." }, 401);
    try {
      await ensureSchema(env.DB);
      if (url.pathname.startsWith("/api/docs")) return await handleDocs(request, env, url);
      if (url.pathname.startsWith("/api/policies")) return await handlePolicies(request, env, url);
      const m = url.pathname.match(/^\/api\/records(?:\/(\d+))?$/);
      if (!m) return json({ error: "Not found." }, 404);
      const id = m[1] ? Number(m[1]) : null;
      if (!id && request.method === "GET") {
        const { results } = await env.DB.prepare("SELECT id,dog,item,date,status,vendor,weight,notes,cost_cents,claim,reimbursed_cents FROM records ORDER BY date,id").all();
        const { results: links } = await env.DB.prepare("SELECT rd.record_id, d.id, d.label, d.content_type FROM record_docs rd JOIN docs d ON d.id = rd.doc_id ORDER BY rd.record_id, rd.position").all();
        const byRecord = new Map();
        for (const l of links) {
          if (!byRecord.has(l.record_id)) byRecord.set(l.record_id, []);
          byRecord.get(l.record_id).push({ id: l.id, label: l.label, type: DOC_TYPES[l.content_type] || "image" });
        }
        return json({ records: results.map(r => ({ ...r, docs: byRecord.get(r.id) || [] })) });
      }
      if (!id && request.method === "POST") {
        const body = await request.json().catch(() => null);
        // One request may add the same record for several dogs.
        const list = Array.isArray(body) ? body : [body];
        const rows = list.map(b => b && clean(b));
        if (!rows.length || rows.length > 10 || rows.some(r => !r)) return json({ error: "Check the dog, name, date and status." }, 400);
        if (!(await docsExist(env.DB, [...new Set(rows.flatMap(r => r.docs || []))]))) return json({ error: "One of the attached files is missing." }, 400);
        for (const r of rows) {
          const res = await env.DB.prepare("INSERT INTO records (dog,item,date,status,vendor,weight,notes,cost_cents,claim,reimbursed_cents) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id").bind(r.dog, r.item, r.date, r.status, r.vendor, r.weight, r.notes, r.cost_cents, r.claim, r.reimbursed_cents).first();
          if (r.docs && r.docs.length) await env.DB.batch(linkStmts(env.DB, res.id, r.docs));
        }
        return json({ ok: true }, 201);
      }
      if (id && request.method === "PUT") {
        const r = clean(await request.json().catch(() => ({})));
        if (!r) return json({ error: "Check the dog, name, date and status." }, 400);
        if (!(await docsExist(env.DB, r.docs))) return json({ error: "One of the attached files is missing." }, 400);
        const res = await env.DB.prepare("UPDATE records SET dog=?,item=?,date=?,status=?,vendor=?,weight=?,notes=?,cost_cents=?,claim=?,reimbursed_cents=? WHERE id=?").bind(r.dog, r.item, r.date, r.status, r.vendor, r.weight, r.notes, r.cost_cents, r.claim, r.reimbursed_cents, id).run();
        if (!res.meta.changes) return json({ error: "Record not found." }, 404);
        // Leaving docs out keeps the record's paperwork as it is.
        if (r.docs) await env.DB.batch(linkStmts(env.DB, id, r.docs));
        return json({ ok: true });
      }
      if (id && request.method === "DELETE") {
        // The files stay stored; only this record's links to them go.
        await env.DB.batch([env.DB.prepare("DELETE FROM record_docs WHERE record_id=?").bind(id), env.DB.prepare("DELETE FROM records WHERE id=?").bind(id)]);
        return json({ ok: true });
      }
      return json({ error: "Method not allowed." }, 405);
    } catch {
      return json({ error: "Something went wrong. Try again." }, 500);
    }
  }
};
