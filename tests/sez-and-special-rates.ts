/**
 * Correct invoices that used to be called critical errors: SEZ supplies inside
 * one state, and the five GST rates that exist only for particular supplies.
 */
import { validateInvoice } from '../lib/services/validationService';
import { buildExtractedInvoice, extractedInvoiceSchema } from '../lib/services/extractedInvoice';
import { parseBulkCSV } from '../lib/services/bulkParse';
import { invoiceDataSchema } from '../lib/schemas';
import { ParsedInvoice } from '../types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};
const date = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);

const inv = (rate: number, hsn: string, o: Partial<ParsedInvoice> = {}, igst = false, taxed = true): ParsedInvoice => {
    const tax = taxed ? rate * 100 : 0;
    return {
        invoiceNumber: 'S-1', invoiceDate: date, supplierGSTIN: '27AAPFU0939F1ZV', buyerGSTIN: '27AACCM1234C1Z2',
        lineItems: [{
            lineNumber: 1, description: 'Item', hsnCode: hsn, quantity: 1, rate: 10000, taxableAmount: 10000, taxRate: rate,
            taxType: igst ? 'IGST' : 'CGST_SGST', cgst: igst ? 0 : tax / 2, sgst: igst ? 0 : tax / 2, igst: igst ? tax : 0,
            totalAmount: 10000 + tax,
        }],
        taxableTotalAmount: 10000, totalTaxAmount: tax, invoiceTotalAmount: 10000 + tax,
        invoiceType: 'tax_invoice', placeOfSupply: '27', reverseCharge: false, ...o,
    };
};
/** Through the request schema, so a field it strips shows up here. */
const issues = async (i: ParsedInvoice) =>
    (await validateInvoice(invoiceDataSchema.parse(i) as ParsedInvoice)).issuesFound.map((x) => `${x.severity}:${x.id}`);

(async () => {
    for (const [rate, hsn] of [[1, '9954'], [1.5, '7102'], [1.5, '9988'], [6, '69041000'], [7.5, '9954']] as const) {
        const got = await issues(inv(rate, hsn));
        ok(`${rate}% on HSN ${hsn} is clean`, got.length === 0, got);
    }
    const chair = await issues(inv(6, '9401'));
    ok('6% on a chair is a warning', chair.length === 1 && chair[0] === 'warning:rate-special-line-1', chair);
    const exporter = await issues(inv(0.1, '9401'));
    ok('0.1% is only a note', exporter.length === 1 && exporter[0] === 'info:rate-special-line-1', exporter);
    ok('17% is still an error', (await issues(inv(17, '9401'))).includes('critical:rate-invalid-line-1'));

    const plain = await issues(inv(18, '9401', {}, true));
    ok('IGST inside one state is still an error', plain.includes('critical:pos-igst-conflict-line-1'), plain);
    for (const placeOfSupply of ['27', '']) {
        const sez = (await issues(inv(18, '9401', { sezSupply: true, placeOfSupply }, true))).filter((i) => !i.includes('pos-missing'));
        ok(`IGST on an SEZ supply is right (place of supply "${placeOfSupply}")`, sez.length === 0, sez);
        const wrong = await issues(inv(18, '9401', { sezSupply: true, placeOfSupply }));
        ok(`CGST+SGST on an SEZ supply is an error (place of supply "${placeOfSupply}")`, wrong.some((i) => i.startsWith('critical:')), wrong);
    }
    for (const igst of [true, false]) {
        const lut = await issues(inv(18, '9401', { sezSupply: true }, igst, false));
        ok(`an SEZ supply under LUT with no tax is clean (${igst ? 'IGST' : 'no tax type'})`, lut.length === 0, lut);
    }
    ok('no tax on an ordinary supply is still an error',
        (await issues(inv(18, '9401', {}, false, false))).includes('critical:calc-error-line-1'));

    const read = buildExtractedInvoice(extractedInvoiceSchema.parse({
        invoiceNumber: 'S-2', invoiceDate: date, supplierGSTIN: '27AAPFU0939F1ZV', placeOfSupply: '27', sezSupply: true,
        lineItems: [{ description: 'Item', hsnCode: '9401', quantity: 1, rate: 10000, taxableAmount: 10000, taxRate: 18 }],
        taxableTotalAmount: 10000, totalTaxAmount: null, invoiceTotalAmount: 10000,
    }));
    ok('an uploaded SEZ bill with no tax printed is clean', (await issues(read.invoice)).length === 0, await issues(read.invoice));

    const csv = parseBulkCSV('invoice_number,invoice_date,supplier_gstin,sez,line_description,taxable_amount,tax_rate,igst\n'
        + `S-3,${date},27AAPFU0939F1ZV,yes,Item,10000,18,1800`, 10);
    ok('a bulk CSV can mark an SEZ supply', csv.invoices[0]?.sezSupply === true, csv.rowErrors);

    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail === 0 ? 0 : 1);
})();
