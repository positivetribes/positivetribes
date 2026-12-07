// Queries on client-owned tables go through forClient(env, scope), written as tagged templates:
//
//   const db = forClient(env, user);
//   await db.all`SELECT id, title FROM items WHERE client_id = ${CLIENT} AND id = ${id}`;
//   await db.first`INSERT INTO items (client_id, title) VALUES (${CLIENT}, ${title}) RETURNING id`;
//
// Every ${...} becomes a bound value, so request values can never become SQL. CLIENT stands for the scope's
// client_id (the signed-in user's, or a client row's in a cron), never a value from the request.
//
// check() is a guard against the common slips, not a proof. It refuses SQL unless each table it names (FROM, JOIN,
// UPDATE, INTO) has its own `client_id = ${CLIENT}` in a WHERE or ON (the clients table: `id = ${CLIENT}`; an INSERT
// counts when it writes CLIENT into client_id). It also refuses OR, NOT, UNION and friends, upserts, comments,
// semicolons, comma joins, client_id in SET, other comparisons on client_id, and placeholders inside quotes.
// What it can't see: an id from the request that points at another client-owned row (a foreign key). Check that
// row in the same client first, or write it as INSERT ... SELECT ${CLIENT}, i.id FROM items i WHERE
// i.client_id = ${CLIENT} AND i.id = ${itemId}. Only db.js and users.js call env.DB.prepare (a test checks this).
export const CLIENT = Symbol('client_id');

const C = '\u0000C', V = '\u0000V';
const refuse = why => { throw new Error('forClient: ' + why); };
const count = (s, re) => [...s.matchAll(re)].length;

function check(raw) {
  // String literals: drop them, but a placeholder inside one would put a bound value where the shape can't see it.
  if (/'[^']*\u0000[^']*'|"[^"]*\u0000[^"]*"/.test(raw)) refuse('no ${} inside quotes');
  const shape = raw.replace(/'[^']*'/g, "''");
  if (/\bOR\b|\bNOT\b|\bUNION\b|\bINTERSECT\b|\bEXCEPT\b|--|\/\*|;/i.test(shape)) refuse('no OR, NOT, UNION/INTERSECT/EXCEPT, comments or ; (they can undo the client filter); use IN (...) or two queries');
  if (/\bON\s+CONFLICT\b|\bREPLACE\b|\bUPSERT\b/i.test(shape)) refuse('no upserts (they can overwrite another client\'s row by id); check, then INSERT or UPDATE');
  if (/["`[]client_id|client_id["`\]]/i.test(shape)) refuse('write client_id without quotes or brackets');
  if (/\bSET\b(?:(?!\bWHERE\b)[\s\S])*\bclient_id\b/i.test(shape)) refuse('client_id never changes after INSERT: keep it out of SET');
  if (/\bclient_id\s*(?:==|<>|!=|<|>|\bIN\b|\bIS\b|\bLIKE\b|\bGLOB\b|\bBETWEEN\b)/i.test(shape)) refuse('compare client_id only with = ${CLIENT}');
  if (/\bFROM\s+\w+(?:\s+(?:AS\s+)?(?!WHERE|JOIN|ORDER|GROUP|LIMIT)\w+)?\s*,/i.test(shape)) refuse('no comma joins; use JOIN ... ON ... AND x.client_id = ${CLIENT}');

  // Each `client_id =` must be CLIENT, sit in a WHERE/ON condition, and end there (not `= ${CLIENT} + 1`, not `AS x`).
  const FILTER = new RegExp(`(\\bWHERE|\\bAND|\\bON|\\()\\s*(?:\\w+\\.)?client_id\\s*=\\s*\\u0000C(?=\\s*(?:\\bAND\\b|\\)|\\bWHERE\\b|\\bJOIN\\b|\\bLEFT\\b|\\bINNER\\b|\\bORDER\\b|\\bGROUP\\b|\\bLIMIT\\b|\\bRETURNING\\b|$))`, 'gi');
  const filters = count(shape, FILTER);
  if (count(shape, /\bclient_id\s*=/gi) !== filters) refuse('every client_id = must be ${CLIENT}, in a WHERE or ON condition, and end there');
  const clientsFilters = count(shape, new RegExp(`(\\bWHERE|\\bAND|\\bON|\\()\\s*(?:\\w+\\.)?id\\s*=\\s*\\u0000C(?=\\s*(?:\\bAND\\b|\\)|\\bWHERE\\b|\\bJOIN\\b|\\bLEFT\\b|\\bINNER\\b|\\bORDER\\b|\\bGROUP\\b|\\bLIMIT\\b|\\bRETURNING\\b|$))`, 'gi'));

  const tables = [...shape.matchAll(/\b(FROM|JOIN|UPDATE|INTO)\s+(\w+)/gi)].map(m => m[2].toLowerCase());
  if (!tables.length) refuse('SQL must name a table');
  const insert = /^\s*INSERT\s+INTO\s+\w+\s*\(\s*client_id\b[^)]*\)\s*(?:VALUES\s*\(|SELECT)\s*\u0000C/i.test(shape);
  if (/^\s*INSERT\b/i.test(shape) && !insert) refuse('an INSERT must write ${CLIENT} into client_id, as the first column');
  const clientsTables = tables.filter(t => t === 'clients').length;
  if (clientsFilters < clientsTables) refuse('the clients table needs id = ${CLIENT}');
  if (filters + (insert ? 1 : 0) < tables.length - clientsTables) refuse('each table (FROM, JOIN, UPDATE, INTO, subqueries too) needs its own client_id = ${CLIENT}');
  if (!shape.includes(C)) refuse('SQL must filter on client_id = ${CLIENT}');
}

export function forClient(env, scope) {
  if (!Number.isInteger(scope?.client_id)) throw new Error('forClient: scope needs a client_id');
  const prepare = (strings, values) => {
    if (!Array.isArray(strings?.raw)) throw new Error('forClient: call it as a tagged template, db.all`...`, not db.all(`...`)');
    const shape = strings.reduce((s, part, i) => s + part + (i < values.length ? (values[i] === CLIENT ? C : V) : ''), '');
    check(shape);
    const sql = strings.reduce((s, part, i) => s + part + (i < values.length ? `?${i + 1}` : ''), '');
    return env.DB.prepare(sql).bind(...values.map(v => (v === CLIENT ? scope.client_id : v)));
  };
  return {
    all: (strings, ...values) => prepare(strings, values).all().then(r => r.results),
    first: (strings, ...values) => prepare(strings, values).first(),
    run: (strings, ...values) => prepare(strings, values).run(),
  };
}
