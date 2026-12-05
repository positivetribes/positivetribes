// Rosie & Roxy vaccine tracker API. All /api/* requests require the DOGS_PIN secret in x-dogs-pin.
// Paperwork (photos and PDFs of vet records) is stored privately in R2 (FILES) and served only through /api/docs/:id.
const DOGS = ["Rosie", "Roxy"];
const STATUSES = ["done", "scheduled", "tbd"];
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
    db.prepare("CREATE TABLE IF NOT EXISTS record_docs (record_id INTEGER NOT NULL, doc_id TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (record_id, doc_id))")
  ]);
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

function clean(body) {
  const text = (v, max) => String(v ?? "").trim().slice(0, max);
  const r = { dog: text(body.dog, 20), item: text(body.item, 120), date: text(body.date, 10), status: text(body.status, 12),
    vendor: text(body.vendor, 120), weight: text(body.weight, 20), notes: text(body.notes, 500) };
  if (!DOGS.includes(r.dog)) return null;
  if (!r.item) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || Number.isNaN(Date.parse(r.date))) return null;
  if (!STATUSES.includes(r.status)) return null;
  if (body.docs !== undefined) {
    if (!Array.isArray(body.docs) || body.docs.length > MAX_DOCS_PER_RECORD) return null;
    const ids = body.docs.map(d => String(d && typeof d === "object" ? d.id : d));
    if (ids.some(id => !DOC_ID.test(id)) || new Set(ids).size !== ids.length) return null;
    r.docs = ids;
  }
  return r;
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
      const m = url.pathname.match(/^\/api\/records(?:\/(\d+))?$/);
      if (!m) return json({ error: "Not found." }, 404);
      const id = m[1] ? Number(m[1]) : null;
      if (!id && request.method === "GET") {
        const { results } = await env.DB.prepare("SELECT id,dog,item,date,status,vendor,weight,notes FROM records ORDER BY date,id").all();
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
          const res = await env.DB.prepare("INSERT INTO records (dog,item,date,status,vendor,weight,notes) VALUES (?,?,?,?,?,?,?) RETURNING id").bind(r.dog, r.item, r.date, r.status, r.vendor, r.weight, r.notes).first();
          if (r.docs && r.docs.length) await env.DB.batch(linkStmts(env.DB, res.id, r.docs));
        }
        return json({ ok: true }, 201);
      }
      if (id && request.method === "PUT") {
        const r = clean(await request.json().catch(() => ({})));
        if (!r) return json({ error: "Check the dog, name, date and status." }, 400);
        if (!(await docsExist(env.DB, r.docs))) return json({ error: "One of the attached files is missing." }, 400);
        const res = await env.DB.prepare("UPDATE records SET dog=?,item=?,date=?,status=?,vendor=?,weight=?,notes=? WHERE id=?").bind(r.dog, r.item, r.date, r.status, r.vendor, r.weight, r.notes, id).run();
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
