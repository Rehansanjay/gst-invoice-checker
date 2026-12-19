/**
 * After someone pays, they must be able to get their report back; when they
 * don't finish paying, we get one polite chance to bring them back.
 *
 * Found on the owner's own ₹49 test payment, 12 Dec 2026:
 *   - the report email's "View Full Report" pointed at /check?id=…, which the
 *     check page ignores: a blank form. A guest who closed the tab had lost
 *     the report they paid for.
 *   - no PDF was attached: pdfkit was bundled, could not find its font files,
 *     and /api/download-report returned 500 in production.
 *   - Razorpay asked for a mobile number on its own screen before showing UPI.
 *     Of 12 checkouts opened at ₹49, 10 were closed with no payment attempt.
 */
process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-secret-for-report-links';

import fs from 'fs';
import path from 'path';
import { reportToken, verifyReportToken, reportUrl, resumeUrl } from '../lib/reportLink';
import { pickReminders, buildCheckoutReminderEmail, reminderSubject, type AbandonedCheckout } from '../lib/checkoutReminder';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

const ID = 'd3da60cd-e790-4b51-8cfa-0a728db6cc45';
const OTHER = '520057eb-eaba-46ce-a08a-f3aecdc8e37f';

// ── Signed links ───────────────────────────────────────────────────────────
ok('a report token verifies for its own check', verifyReportToken(ID, reportToken(ID)));
ok('a token does not open a different check', !verifyReportToken(OTHER, reportToken(ID)));
ok('a resume token cannot open the paid report',
    !verifyReportToken(ID, reportToken(ID, 'resume'), 'report'));
ok('a report token cannot be used as a resume token',
    !verifyReportToken(ID, reportToken(ID, 'report'), 'resume'));
ok('a malformed token is refused without throwing', !verifyReportToken(ID, 'nope'));
ok('report links go to /report/[id] with a token',
    reportUrl(ID, 'https://invoicecheck.in') === `https://invoicecheck.in/report/${ID}?t=${reportToken(ID)}`);
ok('resume links go to /check with the resume token',
    resumeUrl(ID, 'https://invoicecheck.in').includes(`/check?resume=${ID}&t=${reportToken(ID, 'resume')}`));

// ── Who gets a reminder ───────────────────────────────────────────────────
const base: AbandonedCheckout = {
    paymentId: 'p1', paymentCreatedAt: '2026-12-11T18:14:10Z', email: 'Buyer@Firm.in',
    checkId: OTHER, checkStatus: 'pending', utmSource: 'verify-invoice',
    invoiceNumber: 'INV/7', invoiceTotal: 7260540, issueCount: 2, criticalCount: 1,
};
const none = new Map<string, string>();
const nobody = new Set<string>();

ok('an abandoned checkout gets one reminder', pickReminders([base], none, nobody).length === 1);
ok('owner test runs never get one',
    pickReminders([{ ...base, utmSource: 'owner_test' }], none, nobody).length === 0);
ok('a check that was later paid gets none',
    pickReminders([{ ...base, checkStatus: 'completed' }], none, nobody).length === 0);
ok('someone who paid afterwards gets none',
    pickReminders([base], new Map([['buyer@firm.in', '2026-12-11T19:00:00Z']]), nobody).length === 0);
ok('an earlier purchase does not block the reminder',
    pickReminders([base], new Map([['buyer@firm.in', '2026-12-01T00:00:00Z']]), nobody).length === 1);
ok('an unsubscribed address gets none',
    pickReminders([base], none, new Set(['buyer@firm.in'])).length === 0);
const twice = pickReminders([base, { ...base, paymentId: 'p2', paymentCreatedAt: '2026-12-11T20:00:00Z' }], none, nobody);
ok('two abandoned checkouts from one address produce one email, for the latest',
    twice.length === 1 && twice[0].paymentId === 'p2');

// ── What it says ──────────────────────────────────────────────────────────
const html = buildCheckoutReminderEmail({ ...base, email: 'buyer@firm.in' }, 'https://invoicecheck.in');
ok('the reminder links to resume, not to the paid report',
    html.includes(`resume=${OTHER}`) && !html.includes(`/report/${OTHER}`));
ok('the reminder states the price and the refund', html.includes('₹49') && /refund/i.test(html));
ok('the reminder carries an unsubscribe link', /unsubscribe/i.test(html));
ok('the reminder names the critical count in the subject', reminderSubject(base).includes('1 critical issue'));
ok('invoice numbers are escaped',
    !buildCheckoutReminderEmail({ ...base, invoiceNumber: '<script>' }, 'https://x').includes('<script>'));

// ── Wiring ────────────────────────────────────────────────────────────────
const email = read('lib/emailService.ts');
ok('the report email uses the signed link', /reportUrl\(checkId/.test(email));
ok('the report email no longer points at /check?id=', !/href="[^"]*\/check\?id=/.test(email));

const api = read('app/api/report/[id]/route.ts');
ok('the report API checks the token', /verifyReportToken\(/.test(api));
ok('the report API refuses unpaid checks for the full report',
    /payment_status === 'success'/.test(api) && /status === 'completed'/.test(api));
ok('the report API validates input with zod', /z\.object\(/.test(api));

const page = read('app/report/[id]/page.tsx');
ok('the report page skips the login redirect for a signed link', /!isGuestLink && !authLoading && !user/.test(page));

const config = read('next.config.ts');
ok('pdfkit is loaded from node_modules, not bundled', /serverExternalPackages:\s*\[\s*'pdfkit'\s*\]/.test(config));
ok('pdfkit font files ship with the functions', /pdfkit\/js\/data/.test(config));

const tool = read('components/CheckTool.tsx');
ok('the phone from the unlock panel prefills Razorpay', /guestPhone: string \| undefined = phone/.test(tool));
ok('Razorpay gets a PNG logo', /image: 'https:\/\/invoicecheck\.in\/icon-512\.png'/.test(tool));
ok('a resume link reloads the check', /purpose=resume/.test(tool) && /handleSubmit\(data\.invoiceData/.test(tool));

const preview = read('components/CheckResultPreview.tsx');
ok('the unlock panel asks for a mobile number', /id="report-phone"/.test(preview));
ok('the mobile number is optional: blank passes, a malformed one does not', /phoneAcceptable = phoneBlank \|\| phoneOk/.test(preview) && /emailMissing \|\| !phoneAcceptable/.test(preview));
ok('a blank mobile reaches Razorpay as no prefill, not "+91"', /phoneBlank \? '' :/.test(preview));
ok('the unlock panel shows the Razorpay line', /Secured by Razorpay/.test(preview));

ok('the pay button label wraps instead of clipping the price on phones', /whitespace-normal/.test(preview));

const proxy = read('proxy.ts');
ok('the proxy lets a signed report link past the login wall', /isSignedReportLink/.test(proxy)
    && /const isProtected = !isSignedReportLink/.test(proxy));

const pv = read('components/ProcessingView.tsx');
ok('the Razorpay window has its own waiting state', /mode === 'checkout'/.test(pv));
ok('"Payment confirmed" only shows after Razorpay reports success',
    tool.indexOf("setProcessingMode('checkout')") > -1
    && tool.indexOf("setProcessingMode('payment')") > tool.indexOf('handler: async function'));

const cron = read('app/api/cron/checkout-reminder/route.ts');
ok('the reminder cron is authenticated', /Bearer \$\{cronSecret\}/.test(cron));
ok('the reminder cron claims rows before sending',
    cron.indexOf("checkout_reminder_sent_at: new Date()") < cron.indexOf('resend.emails.send'));
ok('the reminder cron is scheduled', /\/api\/cron\/checkout-reminder/.test(read('vercel.json')));

console.log(`\ncheckout-recovery: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
