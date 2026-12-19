import { latestFiledOn, normaliseStatus, normaliseTaxpayerType } from '../lib/services/gstinStatusService';

let passed = 0, failed = 0;
const ok = (name: string, cond: boolean) => { if (cond) passed++; else { failed++; console.error('FAIL:', name); } };

// Status strings as IndiaCos returns them (docs + blog samples).
ok('"Active" is Active', normaliseStatus('Active') === 'Active');
ok('"Cancelled due to expiry of registration period" is Cancelled', normaliseStatus('Cancelled due to expiry of registration period') === 'Cancelled');
ok('"Inactive" is never Active', normaliseStatus('Inactive') === 'Cancelled');
ok('"Suspended" is Suspended', normaliseStatus('Suspended') === 'Suspended');
ok('empty is Unknown', normaliseStatus('') === 'Unknown');

ok('"Regular" taxpayer', normaliseTaxpayerType('Regular') === 'Regular');
ok('"Composition" taxpayer', normaliseTaxpayerType('Composition') === 'Composition');
ok('"Casual Taxable Person" is Unknown, not Regular', normaliseTaxpayerType('Casual Taxable Person') === 'Unknown');

// return_filings shape from the IndiaCos sample.
const filings = [
    { form: 'GSTR3B', financial_year: '2026-2027', period: 'September', status: 'Filed', filed_on: '2026-10-17' },
    { form: 'GSTR1', financial_year: '2026-2027', period: 'September', status: 'Filed', filed_on: '2026-10-11' },
    { form: 'GSTR3B', financial_year: '2026-2027', period: 'August', status: 'Filed', filed_on: '2026-09-19' },
];
ok('latest filed_on is picked', latestFiledOn(filings) === '2026-10-17');
ok('no filings gives null', latestFiledOn([]) === null);
ok('missing field gives null', latestFiledOn(undefined) === null);
ok('a not-filed entry is ignored', latestFiledOn([{ form: 'GSTR3B', status: 'Not Filed', filed_on: '2026-11-20' }, ...filings]) === '2026-10-17');

console.log(`gstin-live: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
