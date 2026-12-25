/**
 * The paywall may only promise what the paid report contains.
 *
 * Found 12 Dec 2026: the free result told every visitor the ₹49 report
 * included the seller's live GSTIN status ("Seller Live GSTIN Status
 * Unverified", "Live Status When Available: Locked"). Production has no
 * GSTIN data provider, and both paid reports to date, the first customer's
 * included, recorded that status as source 'offline'. The same page called
 * the PDF "signed" (it is dated, not signed), said the report verifies
 * "seller authenticity" (it checks format and arithmetic), cited an
 * unsourced "2–7 days" marketplace hold, and the report stated a ₹99
 * liability cap "(amount paid)" after the price became ₹49.
 *
 * If live status is ever connected, change the report first, then this test.
 */
import fs from 'fs';
import path from 'path';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};
const root = path.join(__dirname, '..');

/** Customer-facing text only: comments are stripped so the history above them can stay. */
function visibleText(rel: string): string {
    return fs.readFileSync(path.join(root, rel), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
}

const SALES = ['components/CheckResultPreview.tsx', 'components/CheckTool.tsx', 'app/(marketing)/pricing/page.tsx', 'app/check/layout.tsx'];
const BANNED: Array<[string, RegExp]> = [
    ['live GSTIN status', /live\s+(gstin\s+)?status(?![^<]{0,40}gst portal)|live active\/cancelled/i],
    ['a signed PDF or certificate', /\bsigned\b/i],
    ['seller authenticity', /seller authenticit/i],
    ['the unsourced marketplace hold', /2[–-]7 days/],
    ['warranty claims', /warranty/i],
];
for (const rel of SALES) {
    const text = visibleText(rel);
    for (const [what, re] of BANNED) ok(`${rel} does not promise ${what}`, !re.test(text), text.match(re)?.[0]);
}

// The report itself must keep saying live status is not connected, and link
// the portal, whenever the lookup came back offline.
const report = visibleText('components/ReportViewer.tsx');
ok('report says live status is not connected when offline', /aren&apos;t connected yet, so this is structural verification only/.test(report));
ok('report links the GST portal search', /GST_PORTAL_SEARCH_URL/.test(report));

// Liability cap matches the terms (section 8: "the amount you paid us").
for (const rel of ['components/ReportViewer.tsx', 'lib/emailService.ts', 'lib/services/reportBuilder.ts']) {
    const text = visibleText(rel);
    ok(`${rel} states no rupee liability cap`, !/maximum liability:\s*₹/i.test(text));
    ok(`${rel} caps liability at the amount paid`, /maximum liability: the amount you paid/i.test(text));
}
ok('terms still cap liability at the amount paid',
    /shall not exceed the amount you paid us/.test(visibleText('app/(marketing)/terms/page.tsx')));

// Free checks ARE saved: /api/preview-check and /api/bulk-check insert a row, and
// the database deletes it after 7 or 90 days. Four pages said nothing was stored.
const pages = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? pages(`${dir}/${e.name}`) : e.name.endsWith('.tsx') ? [`${dir}/${e.name}`] : []);
const saysNothingStored = /never written to (our|a) database|not written to our database|written to a database|processed (entirely )?in memory/i;
const wrong = [...pages('app'), ...pages('components')]
    .filter((rel) => saysNothingStored.test(visibleText(rel).replace(/\s+/g, ' ')));
ok('no page says free checks are not stored', wrong.length === 0, wrong);
const privacy = visibleText('app/(marketing)/privacy/page.tsx').replace(/\s+/g, ' ');
ok('privacy page gives the 7-day limit', /stored for 7 days/.test(privacy));
ok('privacy page names Google as a processor of uploads', /Google \(Gemini API\)/.test(privacy));

// "Opens your report at any time" is only true if payment clears the expiry.
for (const rel of ['lib/services/checkProcessingService.ts', 'app/api/bulk-process-check/route.ts']) {
    ok(`${rel} keeps a paid check`, /payment_status: 'success'[^}]*auto_delete_at: null/.test(visibleText(rel)));
}

console.log(`\nhonest-claims: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
