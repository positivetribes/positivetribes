# Signed-copy check

Every document a client signs and sends back is compared with the PDF we sent before anyone countersigns, files it as signed or acts on it (rule from Eric, 2026-12-12).

```
kits/signed-check/compare.sh "<sent>.pdf" "<signed>.pdf"
```

- Extracts each PDF's text with macOS PDFKit (`pdftext.js`, nothing to install) and compares them word by word, so re-flowed lines don't count as changes.
- Exit 0: identical text. Exit 1: differences, listed with context. Exit 2: the signed copy has no text layer (scanned or flattened), so compare every page by eye.
- Expected differences are only what the signer fills in: signature, printed name, title, date. Anything else (a changed number or word, a deleted or added clause, a missing page) goes to Eric before countersigning.
- Always also look at the signature page and every page image by eye: a strike-through or handwritten note on top of unchanged text doesn't change the text layer.
- The sent PDF is the one in the client's Drive folder named `... (sent).pdf`, or the attachment on the sent email.

First run (Dec 12, 2026): a client's signed proposal against the sent PDF showed only the signer's name, title and date added in the signature block.
