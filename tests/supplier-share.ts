/**
 * "Send this check to your supplier" (lib/supplierShare.ts) and the source
 * tagging it depends on.
 */
import fs from 'fs';
import path from 'path';
process.env.INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || 'test-secret-for-supplier-share';
import { buildSupplierMessage, whatsappHref, countIssues, SUPPLIER_SHARE_SOURCE } from '../lib/supplierShare';
import { resumeUrl, reportToken, verifyReportToken } from '../lib/reportLink';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};
const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const ID = '3f2b8c1e-6d4a-4b9e-9a51-0c7e2d8f4a10';

// ── The link ───────────────────────────────────────────────────────────────
const url = resumeUrl(ID, 'https://invoicecheck.in', SUPPLIER_SHARE_SOURCE);
const u = new URL(url);
ok('share link opens /check', u.pathname === '/check');
ok('share link carries the check id', u.searchParams.get('resume') === ID);
ok('share link token is a valid resume token', verifyReportToken(ID, u.searchParams.get('t') ?? '', 'resume'));
ok('share link token is NOT a report token (no free paid report)', !verifyReportToken(ID, u.searchParams.get('t') ?? '', 'report'));
ok('share link is tagged supplier_share', u.searchParams.get('utm_source') === 'supplier_share');
ok('resumeUrl without a source is unchanged', resumeUrl(ID, 'https://x.in') === `https://x.in/check?resume=${ID}&t=${reportToken(ID, 'resume')}`);

// ── The message ────────────────────────────────────────────────────────────
const msg = buildSupplierMessage({ invoiceNumber: ' INV-77 ', issues: 3, critical: 1 }, url);
ok('names the invoice, trimmed', msg.includes('invoice INV-77 before paying'));
ok('counts issues and critical ones', msg.includes('flagged 3 issues, 1 of them critical'));
ok('ends with the link', msg.endsWith(url));
ok('carries no price', !/₹|rs\.?\s*\d|49|price|pay us/i.test(msg.replace(url, '')));
const one = buildSupplierMessage({ issues: 1, critical: 0 }, url);
ok('singular, no critical clause, generic invoice', one.includes('checked your invoice') && one.includes('flagged 1 issue. ') && !one.includes('critical'));
const href = whatsappHref(msg);
ok('WhatsApp link has no number (opens contact picker)', href.startsWith('https://wa.me/?text='));
ok('WhatsApp text round-trips, link intact', decodeURIComponent(href.split('text=')[1]) === msg);

// ── Counting ───────────────────────────────────────────────────────────────
ok('counts revealed + locked', JSON.stringify(countIssues({ severity: 'critical' }, [{ severity: 'warning' }, { severity: 'critical' }])) === '{"issues":3,"critical":2}');
ok('clean invoice counts zero', countIssues(null, []).issues === 0);

// ── Wiring ─────────────────────────────────────────────────────────────────
const pc = read('app/api/preview-check/route.ts');
ok('preview-check accepts utm_source through Zod', /utm_source: z\.string\(\)\.regex/.test(pc));
ok('preview-check saves the visitor source on the free check', /isOwnerTest \? 'owner_test' : visitorSource/.test(pc));
ok('preview-check returns a share link only when the check was saved', /shareUrl: checkId \? resumeUrl\(checkId, APP_URL, SUPPLIER_SHARE_SOURCE\) : null/.test(pc));
const ct = read('components/CheckTool.tsx');
ok('CheckTool sends the source with the free check', /JSON\.stringify\(\{ invoiceData, isOwnerTest, utm_source: utmSource/.test(ct));
ok('share card only when issues exist and not for the supplier', /shareUrl && counts\.issues > 0 && !isSupplierView/.test(ct));
ok('supplier visit is tracked separately from reminder returns', /isSupplierView \? 'supplier_link_opened' : 'checkout_resumed'/.test(ct));
ok('reminder links are tagged too', /resumeUrl\(row\.checkId, appUrl, 'checkout_reminder'\)/.test(read('lib/checkoutReminder.ts')));

console.log(`\nsupplier-share: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
