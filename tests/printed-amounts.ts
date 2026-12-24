/**
 * An uploaded invoice has to reach the rules with the amounts printed on it.
 *
 * Extraction used to compute the tax and every total itself, so a bill with a
 * wrong tax amount or a wrong total arrived already corrected and came back
 * clean. "Check an invoice before you pay it" could not catch a bill that does
 * not add up, unless someone typed the numbers in by hand.
 */
import { validateInvoice } from '../lib/services/validationService';
import { buildExtractedInvoice, extractedInvoiceSchema } from '../lib/services/extractedInvoice';
import { invoiceDataSchema } from '../lib/schemas';
import { ParsedInvoice } from '../types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

// Ten chairs at ₹1,000: taxable 10,000, GST 1,800, total 11,800.
const read = (o: Record<string, unknown> = {}, line: Record<string, unknown> = {}) =>
    buildExtractedInvoice(extractedInvoiceSchema.parse({
        invoiceNumber: 'INV-7', invoiceDate: daysAgo(20), supplierGSTIN: '27AAPFU0939F1ZV',
        buyerGSTIN: '', placeOfSupply: '27', invoiceType: 'tax_invoice', reverseCharge: false,
        lineItems: [{
            description: 'Chair', hsnCode: '9401', quantity: 10, rate: 1000, taxableAmount: 10000,
            taxRate: 18, taxType: 'CGST_SGST', cgst: 900, sgst: 900, igst: null, ...line,
        }],
        taxableTotalAmount: 10000, totalTaxAmount: 1800, otherCharges: null, invoiceTotalAmount: 11800, ...o,
    }));

/** Through the same request schema the API uses, so a stripped field shows up here. */
const issues = async (invoice: ParsedInvoice) =>
    (await validateInvoice(invoiceDataSchema.parse(invoice) as ParsedInvoice)).issuesFound.map((i) => i.id);

(async () => {
    const good = read();
    ok('a correct bill is clean', (await issues(good.invoice)).length === 0, await issues(good.invoice));
    ok('and nothing is unread', good.unread.length === 0, good.unread);

    const total = await issues(read({ invoiceTotalAmount: 12800 }).invoice);
    ok('a wrong printed total is caught', total.includes('invoice-total-mismatch'), total);

    const tax = await issues(read({ totalTaxAmount: 2800, invoiceTotalAmount: 12800 }, { cgst: 1400, sgst: 1400 }).invoice);
    ok('a wrong printed tax is caught', tax.includes('calc-error-line-1'), tax);

    const summary = await issues(read({ totalTaxAmount: 2800, invoiceTotalAmount: 12800 }, { cgst: null, sgst: null }).invoice);
    ok('wrong tax printed only in the summary is caught', summary.includes('tax-total-mismatch'), summary);

    const lines = await issues(read({ taxableTotalAmount: 11000 }).invoice);
    ok('a taxable total that is not the sum of the lines is caught', lines.includes('taxable-sum-mismatch'), lines);

    // Real bills carry these, and none of them is a mistake.
    for (const [name, r] of [
        ['tax printed only in the summary', read({}, { cgst: null, sgst: null })],
        ['a line discount', read({ taxableTotalAmount: 9000, totalTaxAmount: 1620, invoiceTotalAmount: 10620 }, { taxableAmount: 9000, cgst: 810, sgst: 810 })],
        ['TCS and round-off', read({ otherCharges: 118.4, invoiceTotalAmount: 11918.4 })],
        ['a negative round-off', read({ otherCharges: -25, invoiceTotalAmount: 11775 })],
        ['reverse charge with no tax printed', read({ reverseCharge: true, totalTaxAmount: null, invoiceTotalAmount: 10000 }, { cgst: null, sgst: null })],
    ] as const) {
        const bad = (await issues(r.invoice)).filter((id) => id !== 'rcm-note');
        ok(`${name} is not flagged`, bad.length === 0, bad);
    }

    ok('a missing total is reported as unread', read({ invoiceTotalAmount: null }).unread.includes('invoice total'));
    ok('a missing rate is worked out from the printed tax', read({}, { taxRate: null }).invoice.lineItems[0].taxRate === 18);
    ok('a missing rate with no tax to go on is unread, not assumed to be 18%',
        read({}, { taxRate: null, cgst: null, sgst: null }).unread.length === 1);

    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail === 0 ? 0 : 1);
})();
