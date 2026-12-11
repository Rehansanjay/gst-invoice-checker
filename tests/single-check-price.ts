/**
 * Guards the single-check price against the two ways it has already broken.
 *
 * 1. DRIFT BETWEEN FILES. The price was written out by hand in thirty-odd
 *    places — two API routes, six components, four marketing pages, three
 *    liability disclaimers. Changing it meant finding all of them, and the
 *    liability notices in particular ("Maximum liability: ₹99 (amount paid)")
 *    become false statements the moment one is missed.
 *
 * 2. DRIFT WITHIN ONE REQUEST. app/api/quick-check/route.ts created the
 *    Razorpay order from one literal (9900) and wrote the `payments` row from
 *    another (99). The deployed build changed the first and not the second, so
 *    on 9 Dec 2026 the gateway took ₹49 and the database recorded ₹99 — the
 *    only sale the product has ever made, booked at twice its value.
 *
 * Both are caught the same way the check-count and package-price guards are
 * caught: read the source and compare. This cannot detect a build deployed
 * outside git, which is what actually happened — but it does mean a tree that
 * passes is a tree whose prices agree with each other.
 */
import fs from 'fs';
import path from 'path';
import { QUICK_CHECK_PRICE_RUPEES, QUICK_CHECK_PRICE_PAISA, QUICK_CHECK_PRICE_LABEL, MAX_LIABILITY_LABEL } from '../lib/pricing';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// ─── The constants are internally consistent ──────────────────────────

ok('paisa is rupees × 100', QUICK_CHECK_PRICE_PAISA === QUICK_CHECK_PRICE_RUPEES * 100,
    { rupees: QUICK_CHECK_PRICE_RUPEES, paisa: QUICK_CHECK_PRICE_PAISA });
ok('the label renders the price', QUICK_CHECK_PRICE_LABEL === `₹${QUICK_CHECK_PRICE_RUPEES}`, QUICK_CHECK_PRICE_LABEL);
ok('liability is capped at the price paid', MAX_LIABILITY_LABEL === QUICK_CHECK_PRICE_LABEL,
    { liability: MAX_LIABILITY_LABEL, price: QUICK_CHECK_PRICE_LABEL });
ok('the price is a whole number of rupees', Number.isInteger(QUICK_CHECK_PRICE_RUPEES), QUICK_CHECK_PRICE_RUPEES);
ok('the price is above zero', QUICK_CHECK_PRICE_RUPEES > 0, QUICK_CHECK_PRICE_RUPEES);

// ─── The charge and the record come from the same constant ────────────
// The specific failure: `amount: 9900` next to `amount: 99`, which look
// consistent (one is paisa, one is rupees) right up to the moment one moves.

const quickCheck = read('app/api/quick-check/route.ts');

ok('quick-check imports the price rather than restating it',
    /from '@\/lib\/pricing'/.test(quickCheck));
ok('the Razorpay order is created from QUICK_CHECK_PRICE_PAISA',
    /amount:\s*QUICK_CHECK_PRICE_PAISA,\s*\n\s*currency:/.test(quickCheck));
ok('the payments row is written from QUICK_CHECK_PRICE_RUPEES',
    /amount:\s*QUICK_CHECK_PRICE_RUPEES,/.test(quickCheck));
ok('no bare paisa literal survives in quick-check',
    !/amount:\s*\d{3,}/.test(quickCheck),
    quickCheck.match(/amount:\s*\d{3,}/g));
ok('no bare rupee literal survives in quick-check',
    !/amount:\s*\d{1,3},/.test(quickCheck),
    quickCheck.match(/amount:\s*\d{1,3},/g));

// ─── Nothing states a price in prose ─────────────────────────────────
// Files that render or charge the single-check price. Marketing copy, CTAs,
// Razorpay's checkout description, and the three liability disclaimers.

const priceBearing = [
    'app/api/quick-check/route.ts',
    'app/api/payment/route.ts',
    'app/api/validate/route.ts',
    'app/check/page.tsx',
    'app/check/layout.tsx',
    'app/(marketing)/pricing/page.tsx',
    'app/(marketing)/faq/page.tsx',
    'app/(marketing)/terms/page.tsx',
    'components/CheckResultPreview.tsx',
    'components/GetStartedModal.tsx',
    'components/InvoiceForm.tsx',
    'components/ReportViewer.tsx',
    'lib/emailService.ts',
    'lib/services/reportBuilder.ts',
];

// Banning every rupee literal is the wrong test: the credit packs legitimately
// state ₹399 / ₹1,499 / ₹2,499 / ₹4,999 (guarded by tests/pricing-consistency.ts),
// the per-check rates they work out to, and an RCM explainer says "₹0 tax". What
// must never be a literal is the single-check price itself — so look for exactly
// that, plus the two values it has historically been. Any of them written out is
// a place that will not follow when lib/pricing.ts changes.
const FORBIDDEN = [...new Set([QUICK_CHECK_PRICE_RUPEES, 99, 49])];

for (const file of priceBearing) {
    // Strip comments: they carry the history of what the price used to be, and
    // that record is worth keeping.
    const code = read(file)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1')
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

    // (?![\d,]) stops ₹49 matching inside ₹499 or ₹49,999.
    const found = FORBIDDEN
        .map(v => ({ v, hits: code.match(new RegExp(`₹${v}(?![\\d,])`, 'g'))?.length ?? 0 }))
        .filter(r => r.hits > 0);

    ok(`${file} states no single-check price in prose`, found.length === 0, found);
}

// ─── The liability cap is never a hardcoded number ───────────────────
// It has to equal the amount paid, so it cannot be written down.

for (const file of ['components/ReportViewer.tsx', 'lib/emailService.ts', 'lib/services/reportBuilder.ts']) {
    const src = read(file);
    ok(`${file} derives the liability cap`, /MAX_LIABILITY_LABEL/.test(src));
    ok(`${file} does not hardcode a liability figure`,
        !/[Ll]iability[^.\n]*₹\d/.test(src),
        src.match(/[Ll]iability[^.\n]*₹\d[\d,]*/g));
}

// ─── The stake framing reads the tax, not the invoice total ──────────
// The one person who paid had ₹1,74,600 of input tax credit at risk on an
// ₹11,44,600 invoice. The invoice total is the supplier's revenue; the tax is
// what the buyer stands to lose, and that is the number that justifies a price.

const preview = read('components/CheckResultPreview.tsx');
ok('the unlock panel takes a taxAtRisk prop', /taxAtRisk\?:\s*number/.test(preview));
ok('the unlock panel cites Section 16(2)(a)', /Section 16\(2\)\(a\)/.test(preview));
ok('/check passes the invoice tax total through',
    /taxAtRisk=\{invoiceDataForPayment\?\.totalTaxAmount\}/.test(read('app/check/page.tsx')));

console.log(`\nsingle-check-price: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
