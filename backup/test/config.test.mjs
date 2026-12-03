// Every database in src/config.js must have a d1_databases binding in wrangler.jsonc, and every client check must
// name configured databases. A typo here would otherwise surface only as a failed 1am backup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATABASES, CLIENT_CHECKS } from "../src/config.js";

// Strip // comments outside strings and trailing commas, so the JSONC config parses.
function parseJsonc(text) {
  let s = "", inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { s += c; if (c === "\\") s += text[++i]; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; s += c; continue; }
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; s += "\n"; continue; }
    s += c;
  }
  return JSON.parse(s.replace(/,(\s*[}\]])/g, "$1"));
}

const config = parseJsonc(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
const bindings = new Map(config.d1_databases.map((d) => [d.binding, d]));

test("every configured database has a D1 binding with a name and id", () => {
  for (const [id, { binding }] of Object.entries(DATABASES)) {
    const d = bindings.get(binding);
    assert.ok(d, `${id}: no d1_databases entry for ${binding}`);
    assert.match(d.database_id, /^[0-9a-f-]{36}$/, `${id}: database_id`);
    assert.ok(d.database_name && !/preview/.test(d.database_name), `${id}: should back up the production database`);
  }
});

test("client checks name only configured databases", () => {
  for (const [client, ids] of Object.entries(CLIENT_CHECKS)) {
    for (const id of ids) assert.ok(Object.hasOwn(DATABASES, id), `${client}: ${id} is not in DATABASES`);
  }
});
