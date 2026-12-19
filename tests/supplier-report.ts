import { buildSupplierReport, GAP_DAYS } from '../lib/services/supplierReport';
import { SUPPLIER_REPORT_PRICE_PAISE, SUPPLIER_REPORT_PRICE_RUPEES } from '../lib/pricing';
import fs from 'fs';

let passed = 0, failed = 0;
const ok = (name: string, cond: boolean) => { if (cond) passed++; else { failed++; console.error('FAIL:', name); } };

const today = new Date('2026-12-19T00:00:00Z');

// Shape of IndiaCos's blog sample (active, filing).
const active = {
    gstin: '09AAOCB3302M1ZH', legal_name: 'ACME TRADERS PRIVATE LIMITED', status: 'Active',
    taxpayer_type: 'Regular', registration_date: '2026-08-24', cancellation_date: null,
    return_filings: [
        { form: 'GSTR3B', financial_year: '2026-2027', period: 'November', status: 'Filed', filed_on: '2026-12-18' },
        { form: 'GSTR1', financial_year: '2026-2027', period: 'November', status: 'Filed', filed_on: '2026-12-10' },
        { form: 'GSTR3B', financial_year: '2026-2027', period: 'October', status: 'Filed', filed_on: '2026-11-19' },
    ],
    profile: { last_read_from_portal: '2026-12-19' },
};
const r1 = buildSupplierReport(active, today);
ok('active + recent 3B is "regular"', r1.verdict === 'regular');
ok('last 3B date', r1.last3bFiledOn === '2026-12-18');
ok('last GSTR-1 date', r1.lastGstr1FiledOn === '2026-12-10');
ok('filings newest first', r1.filings[0].filedOn === '2026-12-18');
ok('portal read date carried', r1.portalReadOn === '2026-12-19');
ok('regular verdict still tells them to match GSTR-2B', /GSTR-2B/.test(r1.verdictDetail));

const gap = { ...active, return_filings: [{ form: 'GSTR3B', financial_year: '2026-2027', period: 'June', status: 'Filed', filed_on: '2026-07-20' }] };
const r2 = buildSupplierReport(gap, today);
ok(`no 3B for > ${GAP_DAYS} days is a "gap"`, r2.verdict === 'gap' && r2.daysSinceLast3b === 152);

// A quarterly (QRMP) filer: last 3B ~85 days ago must NOT be flagged.
const qrmp = { ...active, return_filings: [{ form: 'GSTR3B', financial_year: '2026-2027', period: 'Jul-Sep', status: 'Filed', filed_on: '2026-09-25' }] };
ok('quarterly filer 85 days ago is still "regular"', buildSupplierReport(qrmp, today).verdict === 'regular');

const cancelled = { ...active, status: 'Cancelled due to expiry of registration period', cancellation_date: '2025-02-15' };
const r3 = buildSupplierReport(cancelled, today);
ok('cancelled wins over a recent filing', r3.verdict === 'cancelled' && /2025-02-15/.test(r3.verdictDetail));
ok('suspended', buildSupplierReport({ ...active, status: 'Suspended' }, today).verdict === 'suspended');

ok('no returns at all is "no_data"', buildSupplierReport({ ...active, return_filings: [] }, today).verdict === 'no_data');
ok('a "Not Filed" 3B does not count as filed', buildSupplierReport({ ...active, return_filings: [{ form: 'GSTR3B', status: 'Not Filed', filed_on: '2026-12-01', period: 'Nov', financial_year: '2026-2027' }] }, today).verdict === 'no_data');

ok('price constant consistent', SUPPLIER_REPORT_PRICE_PAISE === SUPPLIER_REPORT_PRICE_RUPEES * 100);

// The GSTIN a payment buys must come from the Razorpay order, not the request.
const delivery = fs.readFileSync('lib/services/supplierReportDelivery.ts', 'utf8');
const deliver = fs.readFileSync('app/api/supplier-report/deliver/route.ts', 'utf8');
ok('fulfilment reads the GSTIN from order notes', /orders\.fetch\(orderId\)/.test(delivery) && /notes\.gstin/.test(delivery));
ok('deliver schema takes no gstin from the client', !/gstin:\s*z\./.test(deliver));
ok('deliver verifies the signature before fulfilling', deliver.indexOf('verifyPaymentSignature(') < deliver.indexOf('fulfilSupplierReport('));
ok('one email per payment: claim with a conditional update before emailing', /\.neq\('status', 'completed'\)/.test(delivery) && delivery.indexOf(".neq('status', 'completed')") < delivery.indexOf('emails.send('));
const order = fs.readFileSync('app/api/supplier-report/order/route.ts', 'utf8');
ok('order refuses to sell without a data key', /GSTIN_API_KEY/.test(order));
const webhook = fs.readFileSync('app/api/webhook/route.ts', 'utf8');
ok('webhook never downgrades a completed payment', /\.eq\('status', 'completed'\)/.test(webhook));
ok('webhook fulfils supplier reports itself (UPI browser may never return)', /payment_type === 'supplier_report'/.test(webhook) && /fulfilSupplierReport\(payment\.order_id/.test(webhook));

console.log(`supplier-report: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
