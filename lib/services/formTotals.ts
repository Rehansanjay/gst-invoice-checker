import { LineItem, ParsedInvoice } from '@/types';

/**
 * Totals for the manual form.
 *
 * The form adds up the lines itself. Sending that sum as the invoice total
 * meant a bill whose printed total was wrong came back clean as soon as an
 * upload fell back to the form, or the invoice was edited after a check. The
 * total printed on the bill is therefore its own optional field.
 */
export function formTotals(
    lineItems: LineItem[],
    otherCharges = 0,
    printedTotal: number | null = null
) {
    const taxableTotalAmount = lineItems.reduce((sum, item) => sum + item.taxableAmount, 0);
    const totalTaxAmount = lineItems.reduce((sum, item) => sum + item.cgst + item.sgst + item.igst, 0);
    return {
        taxableTotalAmount,
        totalTaxAmount,
        otherCharges,
        invoiceTotalAmount: printedTotal ?? taxableTotalAmount + totalTaxAmount + otherCharges,
    };
}

/**
 * The printed total to pre-fill, or null when it already agrees with the lines.
 * Agreeing totals are left to the form, so correcting a line does not leave an
 * old total behind to be reported as a mistake.
 */
export function printedTotalToPrefill(invoice: Partial<ParsedInvoice>): number | null {
    if (!invoice.invoiceTotalAmount) return null;
    const { invoiceTotalAmount } = formTotals(invoice.lineItems ?? [], invoice.otherCharges);
    return Math.abs(invoiceTotalAmount - invoice.invoiceTotalAmount) > 1 ? invoice.invoiceTotalAmount : null;
}
