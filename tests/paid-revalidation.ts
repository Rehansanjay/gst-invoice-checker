/**
 * The paid re-validation must see the same invoice the free preview saw.
 *
 * /api/quick-check writes the invoice to `checks` and
 * checkProcessingService reads it back after payment and validates again. The
 * two halves disagreed about what an invoice is: there are columns for the
 * number, the date, the GSTINs, the line items and the three totals, and no
 * column for invoiceType, placeOfSupply or reverseCharge. So the write dropped
 * them and the read could not recover them.
 *
 * reverseChargeRule opens with `if (invoice.reverseCharge === true)`. Without
 * that flag it cannot fire — which means the paid report silently lost the
 * reverse-charge finding the free preview had just shown. On our first and
 * only sale that was the finding worth paying for: ₹1,74,600 of tax charged on
 * a reverse-charge supply, which the buyer cannot claim as input tax credit.
 *
 * lib/schemas.ts documents the identical bug being fixed one layer out, where
 * z.object() stripped the same three keys before the rules ran. Same cause,
 * same symptom, different layer. This test pins both layers.
 */
import { validateInvoice } from '../lib/services/validationService';
import { generateInvoiceHash } from '../lib/services/normalizeInvoice';
import { ParsedInvoice } from '../types';
import fs from 'fs';
import path from 'path';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => {
    if (cond) pass++; else { fail++; console.log('  FAIL:', name, extra ?? ''); }
};

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// The invoice that was actually paid for, as submitted: reverse charge ticked,
// and ₹1,74,600 of GST charged anyway.
const RCM_INVOICE: ParsedInvoice = {
    invoiceNumber: 'ASPL/335/2026',
    invoiceDate: '2026-12-01',
    supplierGSTIN: '21AATCA4188R1ZV',
    buyerGSTIN: '21AACCM1234C1Z0',
    supplierName: '',
    buyerName: '',
    lineItems: [{
        lineNumber: 1,
        description: 'Masala',
        hsnCode: '0910',
        quantity: 1,
        rate: 0,
        taxableAmount: 970000,
        taxRate: 18,
        taxType: 'CGST_SGST',
        cgst: 87300,
        sgst: 87300,
        igst: 0,
        totalAmount: 1144600,
    }],
    taxableTotalAmount: 970000,
    totalTaxAmount: 174600,
    invoiceTotalAmount: 1144600,
    invoiceType: 'tax_invoice',
    placeOfSupply: '21',
    reverseCharge: true,
};

/** What checkProcessingService used to rebuild: columns only. */
function asColumnsOnly(invoice: ParsedInvoice): ParsedInvoice {
    return {
        invoiceNumber: invoice.invoiceNumber,
        invoiceDate: invoice.invoiceDate,
        supplierGSTIN: invoice.supplierGSTIN,
        buyerGSTIN: invoice.buyerGSTIN,
        supplierName: '',
        buyerName: '',
        lineItems: invoice.lineItems,
        taxableTotalAmount: invoice.taxableTotalAmount,
        totalTaxAmount: invoice.totalTaxAmount,
        invoiceTotalAmount: invoice.invoiceTotalAmount,
    } as ParsedInvoice;
}

async function main() {
    // ─── The cache must not confuse the two ───────────────────────────
    // Checked first, and with hashes rather than results, because
    // validationService caches on this hash in a module-level Map. While the
    // hash ignored the compliance fields these two invoices were the same
    // invoice to it, and every assertion below would have measured the cache
    // instead of the engine — in whichever direction the first call happened to
    // populate it.
    ok('an invoice with reverse charge hashes differently from one without',
        generateInvoiceHash(RCM_INVOICE) !== generateInvoiceHash(asColumnsOnly(RCM_INVOICE)),
        generateInvoiceHash(RCM_INVOICE));
    ok('place of supply is part of an invoice\'s identity',
        generateInvoiceHash(RCM_INVOICE) !== generateInvoiceHash({ ...RCM_INVOICE, placeOfSupply: '27' }));
    ok('invoice type is part of an invoice\'s identity',
        generateInvoiceHash(RCM_INVOICE) !== generateInvoiceHash({ ...RCM_INVOICE, invoiceType: 'bill_of_supply' }));
    ok('an identical invoice still hashes the same',
        generateInvoiceHash(RCM_INVOICE) === generateInvoiceHash({ ...RCM_INVOICE }));

    // ─── The finding exists when the whole invoice is validated ───────
    const whole = await validateInvoice(RCM_INVOICE);
    const wholeIds = whole.issuesFound.map(i => i.id);
    ok('reverse-charge finding is raised on the full invoice',
        wholeIds.includes('rcm-tax-charged'), wholeIds);

    // ─── And vanishes when the compliance fields are dropped ──────────
    // The regression itself, asserted rather than described: this is what the
    // paid re-validation used to receive. If a future change makes the finding
    // survive here, the fields are reaching the rules some other way and this
    // test should be revisited — not deleted.
    const stripped = await validateInvoice(asColumnsOnly(RCM_INVOICE));
    const strippedIds = stripped.issuesFound.map(i => i.id);
    ok('dropping the compliance fields loses the reverse-charge finding',
        !strippedIds.includes('rcm-tax-charged'), strippedIds);
    ok('the stripped invoice is a real validation, not a cache hit',
        stripped.invoiceHash !== whole.invoiceHash,
        { whole: whole.invoiceHash, stripped: stripped.invoiceHash });

    // ─── A JSON round-trip preserves them ─────────────────────────────
    // parsed_data is jsonb, so what comes back is the object through
    // JSON.stringify/parse. Booleans and enums survive that; the point is that
    // nothing in the shape depends on a column existing.
    const roundTripped = JSON.parse(JSON.stringify(RCM_INVOICE)) as ParsedInvoice;
    ok('reverseCharge survives a jsonb round-trip', roundTripped.reverseCharge === true);
    ok('placeOfSupply survives a jsonb round-trip', roundTripped.placeOfSupply === '21');
    ok('invoiceType survives a jsonb round-trip', roundTripped.invoiceType === 'tax_invoice');

    const afterRoundTrip = await validateInvoice(roundTripped);
    ok('the finding is still raised after a jsonb round-trip',
        afterRoundTrip.issuesFound.map(i => i.id).includes('rcm-tax-charged'));
    ok('the round-trip changes nothing about the score',
        afterRoundTrip.healthScore === whole.healthScore,
        { direct: whole.healthScore, roundTripped: afterRoundTrip.healthScore });

    // ─── The write stores the invoice, not a projection ───────────────
    // The row is born in preview-check and updated by quick-check on Unlock,
    // or inserted by quick-check if the preview save failed. All three writes
    // have to carry it.
    const quickCheck = read('app/api/quick-check/route.ts');
    ok('quick-check persists the whole invoice on both its paths',
        (quickCheck.match(/parsed_data:\s*invoiceData,/g) ?? []).length >= 2,
        (quickCheck.match(/parsed_data:\s*invoiceData,/g) ?? []).length);
    ok('preview-check persists the whole invoice where the row is born',
        /parsed_data:\s*invoiceData,/.test(read('app/api/preview-check/route.ts')));

    // ─── The read prefers it ──────────────────────────────────────────
    const service = read('lib/services/checkProcessingService.ts');
    ok('checkProcessingService reads parsed_data first',
        /check\.parsed_data as ParsedInvoice \| null\)\s*\?\?/.test(service));
    ok('checkProcessingService still falls back for pre-existing rows',
        /invoiceNumber:\s*check\.invoice_number/.test(service));

    // ─── Completion and delivery are recorded ─────────────────────────
    ok('completed_at is written when a check completes',
        /completed_at:\s*new Date\(\)\.toISOString\(\)/.test(service));
    ok('the email outcome is recorded either way',
        /report_email_sent:\s*true/.test(service) && /report_email_sent:\s*false/.test(service));

    // ─── And an address is actually required ──────────────────────────
    ok('quick-check requires a deliverable email',
        /guestEmail:\s*z\.string\(\)\.email\(/.test(quickCheck)
        && !/guestEmail:[^\n]*\.optional\(\)/.test(quickCheck));
    const checkTool = read('components/CheckTool.tsx');
    ok('CheckTool sends the address instead of an empty string',
        /guestEmail:\s*deliveryEmail,/.test(checkTool) && !/guestEmail:\s*''/.test(checkTool));
    ok('CheckTool prefills the gateway with it',
        /email:\s*deliveryEmail/.test(checkTool));
    ok('CheckTool asks guests for an address in the unlock panel',
        /requireEmail=\{!user\}/.test(checkTool));
    ok('the report email carries the PDF',
        /attachments/.test(read('lib/emailService.ts'))
        && /generatePDF/.test(read('lib/emailService.ts')));

    console.log(`\npaid-revalidation: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exit(1);
}

main();
