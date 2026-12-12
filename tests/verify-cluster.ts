/**
 * The /verify-invoice cluster: the page and the guides that feed it.
 *
 * In December 2026 /verify-invoice visitors checked invoices averaging
 * ₹18.3 lakh and every one who ran a check opened the payment window, so
 * this is the cluster worth growing. These checks keep it honest and linked:
 *   - its FAQ was only ever in the JSON-LD, never on the page, which Google's
 *     structured-data rules forbid — it must render from the same array;
 *   - it said "one digit" of a GSTIN encodes the entity type; it is a letter
 *     inside the PAN, and lib/gstin.ts reads it that way;
 *   - every guide in the registry must have a page, and every internal link
 *     in the cluster must point at a route that exists.
 */
import fs from 'fs';
import path from 'path';
import { GUIDES } from '../lib/guides';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};
const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// ── Registry ↔ pages ───────────────────────────────────────────────────────
for (const g of GUIDES) {
    ok(`guide "${g.slug}" has a page`,
        fs.existsSync(path.join(root, 'app/(marketing)/guides', g.slug, 'page.tsx')));
}
const NEW = ['verify-supplier-invoice-before-payment', 'how-to-check-gstin-on-invoice'];
for (const slug of NEW) {
    const g = GUIDES.find((x) => x.slug === slug);
    ok(`${slug} is registered`, !!g);
    if (!g) continue;
    ok(`${slug} title fits Google's cut (${g.metaTitle.length} ≤ 60)`, g.metaTitle.length <= 60);
    ok(`${slug} description fits the snippet (${g.description.length} ≤ 155)`, g.description.length <= 155);
}

// ── /verify-invoice ────────────────────────────────────────────────────────
const vi = read('app/(marketing)/verify-invoice/page.tsx');
ok('the FAQ JSON-LD is generated from FAQS', /mainEntity: FAQS\.map/.test(vi));
ok('the FAQ is rendered on the page from the same array', /\{FAQS\.map\(\(f\) => \(/.test(vi));
ok('no hand-written Question objects left to drift from the visible FAQ', !/'@type': 'Question',\s*\n\s*name: '/.test(vi));
ok('the GSTIN answer no longer says "one digit" encodes the entity type', !/one digit encodes/i.test(vi));
ok('the title leads with the verification query', /title: 'Verify GST Invoice Online/.test(vi));
ok('the page links both new guides', NEW.every((s) => vi.includes(`/guides/${s}`)));

// ── Every internal link in the cluster resolves ───────────────────────────
const CLUSTER = [
    'app/(marketing)/verify-invoice/page.tsx',
    'app/(marketing)/guides/verify-supplier-invoice-before-payment/page.tsx',
    'app/(marketing)/guides/how-to-check-gstin-on-invoice/page.tsx',
    'app/(marketing)/guides/how-to-check-fake-gst-invoice/page.tsx',
    'app/(marketing)/vendor-invoice-check/page.tsx',
];
/** Does an app route exist for this path? Route groups like (marketing) are transparent. */
function routeExists(urlPath: string): boolean {
    const clean = urlPath.split(/[?#]/)[0].replace(/\/$/, '');
    const segs = clean.split('/').filter(Boolean);
    const search = (dir: string, i: number): boolean => {
        if (i === segs.length) return fs.existsSync(path.join(dir, 'page.tsx'));
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (!e.isDirectory()) continue;
            const p = path.join(dir, e.name);
            if (/^\(.*\)$/.test(e.name) && search(p, i)) return true;
            if (e.name === segs[i] && search(p, i + 1)) return true;
            if (/^\[.*\]$/.test(e.name) && search(p, i + 1)) return true;
        }
        return false;
    };
    return search(path.join(root, 'app'), 0);
}
const broken: string[] = [];
for (const file of CLUSTER) {
    const src = read(file);
    for (const m of src.matchAll(/(?:href=|href:\s*)["'`](\/[^"'`]*)["'`]/g)) {
        if (!routeExists(m[1])) broken.push(`${file}: ${m[1]}`);
    }
}
ok('every internal link in the cluster points at a real page', broken.length === 0, '\n    ' + broken.join('\n    '));

console.log(`\nverify-cluster: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
