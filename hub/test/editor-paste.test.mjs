import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// hub item 314 (UEP): a staff member moved their own question to the Website project, chose More options > Edit question
// to add screenshots, and could not. The Edit form's screenshot box says "or paste or drop one here", but only the add
// forms and the idea form listened for a paste, so a pasted screenshot (Windows-Shift-S, or a Mac screenshot copied to
// the clipboard, then Ctrl/Command-V) was silently dropped. The "Add screenshot" button and drag-and-drop did work.
// There is no browser DOM in `npm test`, so this reads the page's own code: the editor's form must take a paste.
// The same steps were driven in headless Chrome on the local fake-data hub (verify.mjs --serve) as sam@example.org.
const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

function functionBody(name) {
  const start = page.indexOf('  function ' + name + '(');
  assert.ok(start >= 0, name + ' not found in public/index.html');
  const end = page.indexOf('\n  }\n', start);
  return page.slice(start, end);
}

test('the Edit form takes a pasted screenshot, as its screenshot box says', () => {
  assert.match(page, /'or paste or drop one here'/, 'the screenshot box still promises paste');
  const editor = functionBody('editor');
  // h() turns an `on<event>` attribute into addEventListener, so either way of wiring it counts.
  assert.match(editor, /addEventListener\('paste'|onpaste:/,'editor() never listens for a paste, so a pasted screenshot is dropped');
  assert.match(editor, /pastedImages\(/, 'the paste handler should take the pasted images');
  assert.match(editor, /addItemShots\(item,/, 'a pasted screenshot should save to the item like the Add screenshot button');
});
