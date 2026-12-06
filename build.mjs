import { mkdir, copyFile, readFile, writeFile, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const recipient = process.env.CONTACT_TO;
if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) throw new Error('Set CONTACT_TO to the verified email destination in Cloudflare build variables.');

// Optional GA4 tag for Google Ad Grants conversion tracking; pages ship without it when unset.
const measurementId = process.env.GA_MEASUREMENT_ID;
if (measurementId && !/^G-[A-Z0-9]+$/.test(measurementId)) throw new Error('GA_MEASUREMENT_ID must look like G-XXXXXXXXXX.');
const analytics = measurementId ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${measurementId}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());
let internal=false;try{const f=new URLSearchParams(location.search).get('internal');if(f==='1')localStorage.setItem('pt_internal','1');if(f==='0')localStorage.removeItem('pt_internal');internal=localStorage.getItem('pt_internal')==='1'}catch{}
gtag('config','${measurementId}',internal?{traffic_type:'internal'}:{});
document.addEventListener('click',(event)=>{const link=event.target.closest('a[href^="mailto:"]');if(link)gtag('event','contact_email_click',{link_url:link.href})});</script>
` : '';

// Optional Cloudflare Web Analytics beacon (cookieless; the hub's Monday website digest reads it). Main pages only, so
// client prototypes don't count as our visits, and never on a device tagged with ?internal=1 (same flag as GA above).
const beaconToken = process.env.CF_BEACON_TOKEN;
if (beaconToken && !/^[a-f0-9]{32}$/.test(beaconToken)) throw new Error('CF_BEACON_TOKEN must be the 32-character Web Analytics site token.');
const beacon = beaconToken ? `<script>(()=>{let i=false;try{const f=new URLSearchParams(location.search).get('internal');i=f==='1'||(f!=='0'&&localStorage.getItem('pt_internal')==='1')}catch{}if(i)return;const s=document.createElement('script');s.defer=true;s.src='https://static.cloudflareinsights.com/beacon.min.js';s.setAttribute('data-cf-beacon','{"token":"${beaconToken}"}');document.head.append(s)})()</script>
` : '';

// Donations: "off" (default) leaves the donate page out entirely, "preview" publishes it unlinked and
// hidden from search for testing, "on" also adds Donate to the menu and the donation note to the privacy page.
const donations = process.env.DONATIONS || 'off';
if (!['off', 'preview', 'on'].includes(donations)) throw new Error('DONATIONS must be off, preview or on.');


await mkdir('public', { recursive: true });
await mkdir('public/2026', { recursive: true });
// 2026/index.html is the year in review at /2026/.
const pages = ['index.html', 'about.html', 'projects.html', 'contact.html', 'volunteer.html', 'privacy.html', 'support.html', 'care.html', '2026/index.html'];
if (donations !== 'off') pages.push('donate.html');
for (const page of pages) {
  let html = await readFile(page, 'utf8');
  if (!html.includes('</head>')) throw new Error(`${page} is missing </head>.`);
  html = donations === 'on' ? html.replace(/<!--donations-->|<!--\/donations-->/g, '') : html.replace(/<!--donations-->[\s\S]*?<!--\/donations-->/g, '');
  // The reverse: <!--nodonations--> blocks show only while donations are not on.
  html = donations === 'on' ? html.replace(/<!--nodonations-->[\s\S]*?<!--\/nodonations-->/g, '') : html.replace(/<!--nodonations-->|<!--\/nodonations-->/g, '');
  // Donate is the fourth nav link, just before the Contact button (donate.html carries its own, marked current).
  if (donations === 'on' && page !== 'donate.html') html = html.replace(/(<a class="nav-contact")/, '<a href="/donate.html">Donate</a>$1');
  if (donations === 'preview' && page === 'donate.html') html = html.replace('</head>', '<meta name="robots" content="noindex"></head>');
  await writeFile(`public/${page}`, html.replace('</head>', analytics + beacon + '</head>'));
}
// Shared design layer (site.css, site.js) and the home page's prototype screenshots.
for (const file of ['site.css', 'site.js', 'project-uep.jpg', 'project-coyote.jpg', 'project-safe.jpg']) await copyFile(file, `public/${file}`);
for (const screen of ['workouts', 'training-frequency', 'blood-pressure', 'medicine-tracker']) {
  await copyFile(`pulselift-${screen}.png`, `public/pulselift-${screen}.png`);
}
await copyFile('positive-tribes-community.jpg', 'public/positive-tribes-community.jpg');
for (const file of ['eric-roberts.jpg', 'eric-roberts.webp', 'eric-roberts-headshot.jpg', 'rich-sonnenblick.jpg', 'glenn-hadley.jpg']) await copyFile(file, `public/${file}`);
await cp('fonts', 'public/fonts', { recursive: true });
await cp('brand', 'public/brand', { recursive: true });
await cp('video', 'public/video', { recursive: true });
await copyFile('onesheet/positive-tribes-one-sheet.pdf', 'public/positive-tribes-one-sheet.pdf');
await cp('help-a-friend', 'public/help-a-friend', { recursive: true });
await cp('coyote', 'public/coyote', { recursive: true });
// The prototype is copied as-is, so add the same GA4 tag here to count its visitors.
if (measurementId) {
  const coyote = await readFile('public/coyote/index.html', 'utf8');
  if (!coyote.includes('</head>')) throw new Error('coyote/index.html is missing </head>.');
  await writeFile('public/coyote/index.html', coyote.replace('</head>', analytics + '</head>'));
}
// Up ENDing Parkinson's scheduling prototype, copied as-is with the same GA4 tag as Coyote.
await cp('uep', 'public/uep', { recursive: true });
if (measurementId) {
  for (const page of ['uep/index.html', 'uep/v3/index.html', 'uep/v4/index.html']) {
    const uep = await readFile('public/' + page, 'utf8');
    if (!uep.includes('</head>')) throw new Error(page + ' is missing </head>.');
    await writeFile('public/' + page, uep.replace('</head>', analytics + '</head>'));
  }
}
// United Rocks copy of the same scheduling prototype, with the same GA4 tag.
await cp('unitedrocks', 'public/unitedrocks', { recursive: true });
if (measurementId) {
  const ur = await readFile('public/unitedrocks/index.html', 'utf8');
  if (!ur.includes('</head>')) throw new Error('unitedrocks/index.html is missing </head>.');
  await writeFile('public/unitedrocks/index.html', ur.replace('</head>', analytics + '</head>'));
}
await cp('soberafe', 'public/soberafe', { recursive: true });
// Outdoor Lab "Lab Card, connected" sketch: one self-contained page with sample data, hidden from search.
await cp('outdoorlab', 'public/outdoorlab', { recursive: true });
await cp('card', 'public/card', { recursive: true });
// Optional folder: git drops it when empty, so skip it rather than fail the deploy.
if (existsSync('lutheran-hospital')) await cp('lutheran-hospital', 'public/lutheran-hospital', { recursive: true });
await writeFile('wrangler.json', JSON.stringify({
  name: 'positivetribes', main: 'contact-worker.mjs', compatibility_date: '2026-09-11',
  assets: { directory: './public', binding: 'ASSETS', run_worker_first: true }, observability: { enabled: true },
  vars: { CONTACT_TO: recipient, DONATIONS: donations },
  send_email: [{ name: 'CONTACT_MAIL', destination_address: recipient }],
  ratelimits: [
    { name: 'CONTACT_LIMIT', namespace_id: '914202601', simple: { limit: 5, period: 60 } },
    { name: 'DONATE_LIMIT', namespace_id: '914202602', simple: { limit: 5, period: 60 } },
    { name: 'SUPPORT_LIMIT', namespace_id: '914202603', simple: { limit: 3, period: 60 } }
  ]
}, null, 2));
console.log(`Prepared website assets and contact form configuration${measurementId ? ` with GA4 ${measurementId}` : ' without analytics'}, donations ${donations}.`);
