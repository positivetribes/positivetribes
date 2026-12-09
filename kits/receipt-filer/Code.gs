/**
 * Receipt filer (Positive Tribes kit). Runs hourly in the Google account that receives receipts:
 * finds receipt emails from allowed senders, saves each PDF to a Drive folder (or a PDF of the email text when it
 * has none), sends the PDFs to QuickBooks' receipt address, and labels the thread so it is handled once.
 * A person still reviews and matches each receipt in QuickBooks; this only removes the filing.
 *
 * Settings live in Script properties (Project Settings > Script properties), never in this file:
 *   RECEIPTS_FOLDER_ID  Drive folder id for the PDFs (required)
 *   QUERY               Gmail search that finds receipt emails (required), e.g.
 *                       (to:you+receipts@example.org OR (from:you@example.com subject:Fwd subject:(receipt OR invoice)))
 *   ALLOWED_SENDERS     comma-separated sender addresses whose mail is filed (required). Gmail's from: search also
 *                       matches display names, so the code checks the address and that its domain passed DKIM or SPF.
 *   QBO_ADDRESS         QuickBooks receipt-forwarding address (optional; without it receipts only go to Drive)
 *   ALERT_TO            internal address for failure emails (optional; defaults to the account running the script)
 *   HC_PING_URL         Healthchecks.io ping URL (optional): pinged after each run, /fail when a run or a receipt fails,
 *                       so a stopped trigger is noticed (kits/automations). Counts only, never email content.
 */

const LABEL_DONE = 'Receipts/Filed';
const LABEL_SKIPPED = 'Receipts/Skipped';
const LABEL_ERROR = 'Receipts/Error';
const LOOKBACK = 'newer_than:14d';
const MAX_THREADS = 20;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const DONE_IDS_KEEP = 500;

/** The hourly job: files receipts, then sends the heartbeat (a run that throws pings /fail and still fails). */
function fileReceipts() {
  let failed;
  try {
    failed = fileAll_();
  } catch (e) {
    ping_(false, 'run failed');
    throw e;
  }
  ping_(!failed, failed ? failed + ' receipt(s) not filed' : 'ok');
}

function ping_(ok, note) {
  const url = (PropertiesService.getScriptProperties().getProperty('HC_PING_URL') || '').trim();
  if (!/^https:\/\/hc-ping\.com\/[\w-]+(\/[\w-]+)?$/.test(url)) return;
  try {
    UrlFetchApp.fetch(ok ? url : url + '/fail', { method: 'post', payload: note, muteHttpExceptions: true });
  } catch (e) {
    console.error('receipt filer: heartbeat not sent');
  }
}

function fileAll_() {
  const cfg = config_();
  const folder = DriveApp.getFolderById(cfg.folderId);
  const props = PropertiesService.getScriptProperties();
  const doneIds = JSON.parse(props.getProperty('DONE_IDS') || '[]');
  const failedLinks = [];
  for (const thread of GmailApp.search(pending_(cfg.query), 0, MAX_THREADS)) {
    let filed = 0;
    try {
      for (const msg of thread.getMessages()) {
        if (doneIds.includes(msg.getId())) { filed++; continue; }
        if (!fileMessage_(msg, folder, cfg)) continue;
        doneIds.push(msg.getId()); // recorded per message, so a retry never sends the same receipt twice
        filed++;
      }
      thread.addLabel(label_(filed ? LABEL_DONE : LABEL_SKIPPED));
    } catch (e) {
      thread.addLabel(label_(LABEL_ERROR));
      failedLinks.push(thread.getPermalink());
      console.error(`receipt filer: thread ${thread.getId()} failed: ${e && e.message}`);
    }
  }
  props.setProperty('DONE_IDS', JSON.stringify(doneIds.slice(-DONE_IDS_KEEP)));
  if (failedLinks.length) {
    GmailApp.sendEmail(cfg.alertTo, `Receipt filer: ${failedLinks.length} receipt(s) not filed`,
      `${failedLinks.join('\n')}\n\nThose threads are labelled ${LABEL_ERROR}; the cause is in the script's ` +
      `Executions log. Fix it, then remove the label to retry.`);
  }
  return failedLinks.length;
}

/** Run once after setting the properties: checks them, makes the labels and the hourly trigger. */
function setup() {
  const cfg = config_();
  DriveApp.getFolderById(cfg.folderId).getName();
  [LABEL_DONE, LABEL_SKIPPED, LABEL_ERROR].forEach(label_);
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === 'fileReceipts') ScriptApp.deleteTrigger(t);
  }
  ScriptApp.newTrigger('fileReceipts').timeBased().everyHours(1).create();
  console.log(`Ready. Pending now: ${GmailApp.search(pending_(cfg.query), 0, 50).length} thread(s). ` +
    `Allowed senders: ${cfg.allowed.length}. QuickBooks forwarding is ${cfg.qbo ? 'on' : 'off (no QBO_ADDRESS)'}.`);
}

/** Optional, before the first run: labels receipts already handled by hand so they aren't filed a second time. */
function markExistingAsFiled() {
  const cfg = config_();
  const threads = GmailApp.search(pending_(cfg.query), 0, 100);
  if (threads.length) label_(LABEL_DONE).addToThreads(threads);
  console.log(`Marked ${threads.length} thread(s) as filed.`);
}

/** Files one message. Returns false when it isn't a receipt to file (draft, our own forward, sender not allowed). */
function fileMessage_(msg, folder, cfg) {
  if (msg.isDraft()) return false;
  if (cfg.qbo && msg.getTo().toLowerCase().includes(cfg.qbo)) return false; // our own send to QuickBooks
  const sender = address_(msg.getFrom());
  if (!cfg.allowed.includes(sender) || !authenticated_(msg, sender, cfg.self)) return false;

  const text = msg.getPlainBody();
  const date = Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const prefix = [date, vendor_(msg, text), amount_(text)].filter(Boolean).join(' ');

  let pdfs = msg.getAttachments({ includeInlineImages: false }).filter(isPdf_);
  if (!pdfs.length) {
    // Receipts sent only as an email body (coffee shops, Square) still need a document on file. Plain text only:
    // rendering the email's HTML would fetch the sender's remote images and trackers.
    const html = `<pre style="font: 11px monospace; white-space: pre-wrap">${escape_(
      `${msg.getSubject()}\nFrom: ${msg.getFrom()}\nDate: ${msg.getDate()}\n\n${text}`)}</pre>`;
    pdfs = [Utilities.newBlob(html, 'text/html', 'email.html').getAs('application/pdf').setName('email.pdf')];
  }
  const saved = pdfs.map((a) => {
    const blob = a.copyBlob().setName(freeName_(folder, `${prefix} (${a.getName().replace(/\.pdf$/i, '')})`));
    folder.createFile(blob);
    return blob;
  });
  if (cfg.qbo) {
    // Stripe-billed vendors attach an invoice and a receipt for one charge; QuickBooks would make two expenses.
    const receipts = saved.filter((b) => /receipt/i.test(b.getName()));
    GmailApp.sendEmail(cfg.qbo, msg.getSubject().replace(/^(fwd?|fw):\s*/i, ''),
      `Receipt filed automatically. ${prefix}`, { attachments: receipts.length ? receipts : saved });
  }
  return true;
}

/** True when Gmail's own Authentication-Results show the sender's domain passed DKIM or SPF. Only the first such
 *  header counts: Gmail puts its own on top, and any below it came with the message and could be forged. Mail the
 *  mailbox sent to itself carries none (Gmail adds it only to mail arriving from outside), so that alone is accepted. */
function authenticated_(msg, sender, self) {
  const raw = msg.getRawContent();
  const end = raw.search(/\r?\n\r?\n/);
  const headers = (end < 0 ? raw : raw.slice(0, end)).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/);
  const first = headers.find((h) => /^Authentication-Results:/i.test(h));
  if (!first) return sender === self;
  const results = first.toLowerCase();
  if (!/^authentication-results:\s*mx\.google\.com;/.test(results)) return false;
  const domain = `(?:[\\w-]+\\.)*${sender.split('@')[1].replace(/\./g, '\\.')}(?=[\\s;)]|$)`;
  return new RegExp(`dkim=pass[^;]*header\\.[id]=@?${domain}`).test(results) ||
    new RegExp(`spf=pass[^;]*smtp\\.mailfrom=(?:[^\\s;@]*@)?${domain}`).test(results);
}

function isPdf_(a) {
  if (a.getSize() > MAX_PDF_BYTES) return false;
  const head = a.getBytes().slice(0, 5).map((b) => String.fromCharCode(b & 0xff)).join('');
  return head === '%PDF-';
}

/** Vendor: the original sender inside a forwarded email, else this email's sender name. */
function vendor_(msg, body) {
  const fwd = body.match(/Forwarded message[\s\S]*?^From:\s*"?([^"<\n]+?)"?\s*</m);
  const raw = fwd ? fwd[1] : msg.getFrom().replace(/<[^>]*>/, '').replace(/"/g, '');
  return raw.replace(/[^\w ,.&'-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** Amount actually charged, only when the email labels it; no guess otherwise. */
function amount_(body) {
  // Strongest label first; \bTotal skips "Subtotal". The value may sit on the next line.
  for (const label of ['Amount paid', 'Amount charged', 'Grand total', 'Total charged', '\\bTotal']) {
    const m = body.match(new RegExp(`${label}[^\\d$]{0,20}\\$\\s?([\\d,]+\\.\\d{2})`, 'i'));
    if (m) return `$${m[1]}`;
  }
  return '';
}

function address_(from) {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

/** "<base>.pdf", or "<base> 2.pdf" and up when a different receipt already has that name. */
function freeName_(folder, base) {
  const clean = base.replace(/[\\/:*?"<>|]/g, '-').slice(0, 170);
  for (let n = 1; ; n++) {
    const name = `${clean}${n > 1 ? ` ${n}` : ''}.pdf`;
    if (!folder.getFilesByName(name).hasNext()) return name;
  }
}

function pending_(query) {
  return `(${query}) -label:${slug_(LABEL_DONE)} -label:${slug_(LABEL_SKIPPED)} -label:${slug_(LABEL_ERROR)} ${LOOKBACK}`;
}

function config_() {
  const p = PropertiesService.getScriptProperties();
  const folderId = p.getProperty('RECEIPTS_FOLDER_ID');
  const query = p.getProperty('QUERY');
  const allowed = (p.getProperty('ALLOWED_SENDERS') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!folderId || !query || !allowed.length) {
    throw new Error('Set RECEIPTS_FOLDER_ID, QUERY and ALLOWED_SENDERS in Script properties first.');
  }
  const self = Session.getEffectiveUser().getEmail().toLowerCase();
  return {
    folderId,
    query,
    allowed,
    self,
    qbo: (p.getProperty('QBO_ADDRESS') || '').trim().toLowerCase(),
    alertTo: p.getProperty('ALERT_TO') || self,
  };
}

function label_(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}

function slug_(name) {
  return name.toLowerCase().replace(/[\s/]+/g, '-');
}

function escape_(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
