/**
 * Rules whose answer depends on a date: which GST rates exist, when credit
 * lapses, and what "today" is in India while the server runs in UTC. The clock
 * is fixed here, so these cases do not expire.
 */
import { validateInvoice } from '../lib/services/validationService';
import { generateInvoiceHash } from '../lib/services/normalizeInvoice';
import { ParsedInvoice } from '../types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};
const inv = (o: Partial<ParsedInvoice>, rate = 18, hsnCode = '9401'): ParsedInvoice => ({
    invoiceNumber: 'D-1', invoiceDate: '2026-12-01', supplierGSTIN: '27AAPFU0939F1ZV', buyerGSTIN: '',
    lineItems: [{
        lineNumber: 1, description: 'Goods', hsnCode, quantity: 1, rate: 1000, taxableAmount: 1000,
        taxRate: rate, taxType: 'CGST_SGST', cgst: rate * 5, sgst: rate * 5, igst: 0, totalAmount: 1000 + rate * 10,
    }],
    taxableTotalAmount: 1000, totalTaxAmount: rate * 10, invoiceTotalAmount: 1000 + rate * 10,
    invoiceType: 'tax_invoice', placeOfSupply: '27', reverseCharge: false, ...o,
});
const at = async (now: string, invoice: ParsedInvoice) => {
    const real = Date.now;
    Date.now = () => Date.parse(now);
    try { return (await validateInvoice(invoice)).issuesFound.map((i) => `${i.severity}:${i.id}`); }
    finally { Date.now = real; }
};

(async () => {
    const DEC = '2026-12-24T06:00:00Z';
    const rate = async (date: string, r: number, hsn?: string) =>
        (await at(DEC, inv({ invoiceDate: date }, r, hsn))).filter((i) => i.includes('rate-'));

    ok('40% is a rate today', (await rate('2026-12-01', 40)).length === 0, await rate('2026-12-01', 40));
    ok('40% before 22 Sep 2025 is an error', (await rate('2025-09-21', 40))[0] === 'critical:rate-not-yet-line-1');
    ok('12% was fine before 22 Sep 2025', (await rate('2025-09-21', 12)).length === 0);
    ok('12% after it is a warning, since a few items kept it', (await rate('2025-09-22', 12))[0] === 'warning:rate-retired-line-1');
    ok('28% after it is a warning', (await rate('2025-09-22', 28))[0] === 'warning:rate-retired-line-1');
    ok('28% on tobacco lasted until 31 Jan 2026', (await rate('2026-01-31', 28, '2402')).length === 0);
    ok('and not after', (await rate('2026-02-01', 28, '2402'))[0] === 'warning:rate-retired-line-1');
    ok('17% is still not a rate', (await rate('2026-12-01', 17))[0] === 'critical:rate-invalid-line-1');

    const itc = async (now: string, date: string) => (await at(now, inv({ invoiceDate: date }))).some((i) => i.includes('date-too-old'));
    ok('April 2025 credit is open on 30 Nov 2026, 19 months on', !(await itc('2026-11-30T06:00:00Z', '2025-04-10')));
    ok('and lapsed on 1 Dec 2026', await itc('2026-12-01T06:00:00Z', '2025-04-10'));
    ok('March 2026 credit lapsed too, though under a year old', await itc(DEC, '2026-03-31'));
    ok('April 2026 belongs to the next year and is open', !(await itc(DEC, '2026-04-01')));

    const future = async (now: string, date: string) => (await at(now, inv({ invoiceDate: date }))).some((i) => i.includes('date-future'));
    ok('dated today at 1 AM in India is not a future date', !(await future('2026-12-23T19:30:00Z', '2026-12-24')));
    ok('tomorrow still is', await future(DEC, '2026-12-25'));

    // Two invoices whose 32-bit hashes are equal must not share a verdict.
    const a = inv({ invoiceNumber: 'INV-N01' }), b = inv({ invoiceNumber: 'INV./01' });
    ok('these two do collide', generateInvoiceHash(a) === generateInvoiceHash(b));
    await at(DEC, a);
    ok('and the second still gets its own verdict', (await at(DEC, b)).includes('warning:invoice-number-invalid-chars'));

    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail === 0 ? 0 : 1);
})();
