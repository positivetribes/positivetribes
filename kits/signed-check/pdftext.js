// Usage: osascript -l JavaScript pdftext.js <file.pdf>
// Prints the PDF's text, one "=== page N ===" block per page, using macOS PDFKit (no installs).
ObjC.import('Foundation');
ObjC.import('PDFKit');
function run(argv) {
  if (argv.length !== 1) throw new Error('usage: pdftext.js <file.pdf>');
  const url = $.NSURL.fileURLWithPath(argv[0]);
  const doc = $.PDFDocument.alloc.initWithURL(url);
  if (doc.isNil()) throw new Error('cannot open PDF: ' + argv[0]);
  const out = [];
  for (let i = 0; i < doc.pageCount; i++) {
    const s = doc.pageAtIndex(i).string;
    out.push('=== page ' + (i + 1) + ' ===\n' + (s.isNil() ? '' : s.js));
  }
  return out.join('\n');
}
