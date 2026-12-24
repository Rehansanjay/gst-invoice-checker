import { z } from 'zod';
import { ParsedInvoice, LineItem, VALID_GST_RATES } from '@/types';

/**
 * Turns what the model read off a document into an invoice to validate.
 *
 * The rule here: an amount that is PRINTED on the document is passed through as
 * printed, even when it is wrong. This used to compute every tax amount and
 * total from quantity × rate × GST%, so an uploaded bill with a wrong tax or a
 * wrong total reached the validator already corrected and came back clean — the
 * calculation rules could never fire on an upload. An amount is only computed
 * when the document does not state it, and the ones a verdict depends on are
 * listed in `unread` so the caller can ask instead of guessing.
 */
const amount = z.number().nullish();

export const extractedLineItemSchema = z.object({
    description: z.string().nullish(),
    hsnCode: z.string().nullish(),
    quantity: amount,
    rate: amount,
    taxableAmount: amount,
    taxRate: amount,
    taxType: z.enum(['CGST_SGST', 'IGST']).nullish(),
    cgst: amount,
    sgst: amount,
    igst: amount,
});

export const extractedInvoiceSchema = z.object({
    invoiceNumber: z.string().nullish(),
    invoiceDate: z.string().nullish(), // YYYY-MM-DD
    supplierGSTIN: z.string().nullish(),
    buyerGSTIN: z.string().nullish(),
    supplierName: z.string().nullish(),
    buyerName: z.string().nullish(),
    invoiceType: z
        .enum(['tax_invoice', 'bill_of_supply', 'credit_note', 'debit_note', 'export_invoice'])
        .nullish(),
    placeOfSupply: z.string().nullish(),
    reverseCharge: z.boolean().nullish(),
    sezSupply: z.boolean().nullish(),
    lineItems: z.array(extractedLineItemSchema).max(500).nullish(),
    taxableTotalAmount: amount,
    totalTaxAmount: amount,
    otherCharges: amount,
    invoiceTotalAmount: amount,
});

type ExtractedLine = z.infer<typeof extractedLineItemSchema>;

/** The GST rate a printed tax amount works out to, if it is a rate that exists. */
function rateFromTax(tax: number, taxable: number): number | null {
    if (taxable <= 0) return null;
    // The nearest rate, not the first within reach: on an ₹8 item, 12% and 18%
    // are both within 50 paise, and the first match read 18% as 12%.
    const off = (r: number) => Math.abs((taxable * r) / 100 - tax);
    const nearest = [...VALID_GST_RATES].sort((a, b) => off(a) - off(b))[0];
    return off(nearest) <= 0.5 ? nearest : null;
}

function buildLine(item: ExtractedLine, index: number, unread: string[]): LineItem {
    const quantity = item.quantity || 1;
    const rate = item.rate ?? 0;
    const taxableAmount = item.taxableAmount ?? quantity * rate;

    const taxPrinted = item.cgst != null || item.sgst != null || item.igst != null;
    const printedTax = (item.cgst ?? 0) + (item.sgst ?? 0) + (item.igst ?? 0);
    const taxRate = item.taxRate ?? (taxPrinted ? rateFromTax(printedTax, taxableAmount) : null);
    if (taxRate == null) unread.push(`GST rate on line ${index + 1}`);

    const taxType = item.taxType ?? ((item.igst ?? 0) > 0 ? 'IGST' : 'CGST_SGST');
    const computedTax = (taxableAmount * (taxRate ?? 0)) / 100;
    const split = taxType === 'CGST_SGST';
    const cgst = taxPrinted ? item.cgst ?? 0 : split ? computedTax / 2 : 0;
    const sgst = taxPrinted ? item.sgst ?? 0 : split ? computedTax / 2 : 0;
    const igst = taxPrinted ? item.igst ?? 0 : split ? 0 : computedTax;

    return {
        lineNumber: index + 1,
        description: item.description ?? '',
        hsnCode: item.hsnCode ?? '',
        quantity,
        rate,
        taxableAmount,
        taxRate: taxRate ?? 0,
        taxType,
        cgst,
        sgst,
        igst,
        totalAmount: taxableAmount + cgst + sgst + igst,
    };
}

export function buildExtractedInvoice(
    extracted: z.infer<typeof extractedInvoiceSchema>
): { invoice: ParsedInvoice; unread: string[] } {
    const unread: string[] = [];
    const reverseCharge = extracted.reverseCharge ?? false;
    const sezSupply = extracted.sezSupply ?? false;
    const lineItems = (extracted.lineItems ?? []).map((item, i) => {
        // The supplier collects nothing under reverse charge, or on an SEZ supply
        // made under LUT, so an absent tax amount there means zero, not "work it out".
        const line = reverseCharge || (sezSupply && !extracted.totalTaxAmount)
            ? { ...item, cgst: item.cgst ?? 0, sgst: item.sgst ?? 0, igst: item.igst ?? 0 }
            : item;
        return buildLine(line, i, unread);
    });

    const sumTaxable = lineItems.reduce((s, l) => s + l.taxableAmount, 0);
    const sumTax = lineItems.reduce((s, l) => s + l.cgst + l.sgst + l.igst, 0);
    const taxableTotalAmount = extracted.taxableTotalAmount ?? sumTaxable;
    const totalTaxAmount = extracted.totalTaxAmount ?? sumTax;
    // quantity × rate ignores a discount shown only in the summary. If it does
    // not reach the printed total, the line value was never really read.
    const guessedTaxable = (extracted.lineItems ?? []).some((l) => l.taxableAmount == null);
    if (guessedTaxable && Math.abs(sumTaxable - taxableTotalAmount) > 1) unread.push('taxable value of each line');
    const otherCharges = extracted.otherCharges ?? 0;
    if (extracted.invoiceTotalAmount == null) unread.push('invoice total');

    return {
        invoice: {
            invoiceNumber: extracted.invoiceNumber ?? '',
            invoiceDate: extracted.invoiceDate ?? '',
            supplierGSTIN: (extracted.supplierGSTIN ?? '').toUpperCase(),
            buyerGSTIN: (extracted.buyerGSTIN ?? '').toUpperCase(),
            supplierName: extracted.supplierName ?? '',
            buyerName: extracted.buyerName ?? '',
            lineItems,
            taxableTotalAmount,
            totalTaxAmount,
            otherCharges,
            invoiceTotalAmount:
                extracted.invoiceTotalAmount ?? taxableTotalAmount + totalTaxAmount + otherCharges,
            invoiceType: extracted.invoiceType ?? undefined,
            placeOfSupply: extracted.placeOfSupply ?? '',
            reverseCharge,
            sezSupply,
        },
        unread,
    };
}
