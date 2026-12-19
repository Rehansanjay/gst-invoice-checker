import { isSendableEmail } from '../lib/emailHygiene';

let passed = 0, failed = 0;
const ok = (name: string, cond: boolean) => { if (cond) passed++; else { failed++; console.error('FAIL:', name); } };

// The addresses that bounced or were suppressed on 17/19 Dec 2026.
ok('testaccount@gmail.com is skipped', !isSendableEmail('testaccount@gmail.com'));
ok('alpha@gmail.com is skipped', !isSendableEmail('alpha@gmail.com'));
ok('disposable sharklasers inbox is skipped', !isSendableEmail('qwkzpm@sharklasers.com'));
ok('example.com is skipped', !isSendableEmail('you@example.com'));
ok('malformed is skipped', !isSendableEmail('not-an-email'));
ok('empty is skipped', !isSendableEmail(''));
// Real-looking addresses must still get their reminders and reports.
ok('a real gmail is kept', isSendableEmail('ravi.traders2024@gmail.com'));
ok('a real outlook is kept', isSendableEmail('Priya.Accounts@Outlook.com'));
ok('a college domain is kept', isSendableEmail('cs21b042@college.edu.in'));
ok('test@ a business domain is kept (could be real)', isSendableEmail('test@acmetraders.in'));
ok('the business inbox is kept', isSendableEmail('mailtoinvoicecheck@gmail.com'));

console.log(`email-hygiene: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
