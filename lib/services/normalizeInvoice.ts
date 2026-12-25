import { ParsedInvoice, LineItem } from '@/types';

/**
 * Data Normalization Engine
 * Normalizes raw user input before validation to prevent inconsistent results.
 * Pipeline: User Input → Normalize → Validate
 */
export function normalizeInvoice(raw: ParsedInvoice): ParsedInvoice {
    return {
        invoiceNumber: normalizeInvoiceNumber(raw.invoiceNumber),
        invoiceDate: raw.invoiceDate?.trim() || '',
        supplierGSTIN: normalizeGSTIN(raw.supplierGSTIN),
        buyerGSTIN: normalizeGSTIN(raw.buyerGSTIN),
        supplierName: raw.supplierName?.trim() || '',
        buyerName: raw.buyerName?.trim() || '',
        lineItems: (Array.isArray(raw.lineItems) ? raw.lineItems : []).filter(item => item !== null && item !== undefined).map(normalizeLineItem),
        taxableTotalAmount: roundMoney(raw.taxableTotalAmount),
        totalTaxAmount: roundMoney(raw.totalTaxAmount),
        invoiceTotalAmount: roundMoney(raw.invoiceTotalAmount),
        otherCharges: raw.otherCharges ? roundMoney(raw.otherCharges) : undefined,
        // Compliance fields must survive normalization — this function rebuilds
        // the invoice field-by-field, so anything omitted here is dropped before
        // the rules run, regardless of what the request schema accepted.
        invoiceType: raw.invoiceType,
        placeOfSupply: raw.placeOfSupply?.trim() || undefined,
        reverseCharge: raw.reverseCharge,
        sezSupply: raw.sezSupply,
    };
}

/** Uppercase, trim, remove spaces from GSTIN */
function normalizeGSTIN(gstin: string): string {
    if (!gstin) return '';
    return gstin.trim().toUpperCase().replace(/\s/g, '');
}

/** Trim whitespace, collapse multiple spaces */
function normalizeInvoiceNumber(num: string): string {
    if (!num) return '';
    return num.trim().replace(/\s+/g, ' ');
}

/**
 * Normalize a single line item: round money, preserve stated values.
 *
 * Tax amounts are PRESERVED as submitted, not re-derived from taxRate.
 * Re-deriving them silently repaired the exact defect this product exists to
 * find: a line whose tax does not match its stated rate was rewritten to match
 * and reported clean (the RET191205 case we publish a page about), and a
 * reverse-charge line had tax added back onto it, making a correct RCM invoice
 * impossible to represent. Rounding only.
 *
 * The taxable amount is preserved for the same reason. The form offers
 * "Taxable Amount" as its own editable field and leaves "Rate (per unit)" at
 * 0, because an invoice states a line total and does not always state a unit
 * rate — so people type the line total and never touch rate. Re-deriving it as
 * quantity × rate zeroed the line, and RULE_TAXABLE_SUM then reported a
 * critical "Line items total ₹0.00 but invoice shows ₹970000.00" against an
 * invoice that was perfectly consistent, advising the first customer ever to
 * pay to change a ₹9.7 lakh figure to zero. Five of the eight December checks
 * that fired that rule were this shape. Derive only when nothing was stated.
 */
function normalizeLineItem(item: LineItem): LineItem {
    const quantity = Math.max(0, Number(item.quantity) || 0);
    const rate = Math.max(0, Number(item.rate) || 0);
    const taxRate = Number(item.taxRate) || 0;

    // Stated line amount wins; quantity × rate is the fallback, not the source.
    const statedTaxable = Math.max(0, Number(item.taxableAmount) || 0);
    const taxableAmount = statedTaxable > 0
        ? roundMoney(statedTaxable)
        : roundMoney(quantity * rate);

    const cgst = roundMoney(Math.max(0, Number(item.cgst) || 0));
    const sgst = roundMoney(Math.max(0, Number(item.sgst) || 0));
    const igst = roundMoney(Math.max(0, Number(item.igst) || 0));

    const totalAmount = roundMoney(taxableAmount + cgst + sgst + igst);

    return {
        lineNumber: item.lineNumber,
        description: item.description?.trim() || '',
        hsnCode: item.hsnCode?.trim().replace(/\s/g, '') || '',
        quantity,
        rate: roundMoney(rate),
        taxableAmount,
        taxRate,
        taxType: item.taxType || 'CGST_SGST',
        cgst,
        sgst,
        igst,
        totalAmount,
    };
}

/** Round to 2 decimal places using banker's rounding */
export function roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Extract state code from GSTIN */
export function extractStateCode(gstin: string): string {
    const normalized = normalizeGSTIN(gstin);
    return normalized.length >= 2 ? normalized.substring(0, 2) : '';
}

/** Check if two GSTINs are from the same state */
export function isSameState(gstin1: string, gstin2: string): boolean {
    const state1 = extractStateCode(gstin1);
    const state2 = extractStateCode(gstin2);
    return state1 !== '' && state2 !== '' && state1 === state2;
}

/**
 * Identity of an invoice, for the idempotency cache in validationService.
 *
 * Every field a rule reads has to be in here, or two invoices the engine would
 * judge differently collide and the second is served the first one's verdict.
 * invoiceType, placeOfSupply and reverseCharge were all missing, and all three
 * change the outcome: reverseChargeRule fires only when reverseCharge is true,
 * placeOfSupplyRule reports pos-missing without one, invoiceTypeRule has whole
 * branches for bills of supply and exports. The line's taxableAmount was
 * missing too — harmless while it was always derived from quantity × rate,
 * not once the stated amount is preserved.
 *
 * It did real damage. checkProcessingService re-validates after payment from
 * an invoice rebuilt out of columns, and there are no columns for the three
 * compliance fields — so the rebuilt invoice could not raise the reverse-charge
 * finding. On the first sale it raised it anyway, because the rebuilt invoice
 * hashed the same as the free preview's and hit this cache: the row records
 * processing_time_ms 0, the cache-hit signature. Two bugs cancelled. A cold
 * instance between preview and payment and the customer would have paid for a
 * report missing the one finding worth paying for.
 *
 * Names stay out on purpose: no rule reads them.
 */
export function invoiceIdentity(invoice: ParsedInvoice): string {
    return JSON.stringify({
        invoiceNumber: invoice.invoiceNumber,
        invoiceDate: invoice.invoiceDate,
        supplierGSTIN: invoice.supplierGSTIN,
        buyerGSTIN: invoice.buyerGSTIN,
        invoiceType: invoice.invoiceType,
        placeOfSupply: invoice.placeOfSupply,
        reverseCharge: invoice.reverseCharge,
        sezSupply: invoice.sezSupply,
        lineItems: invoice.lineItems.map(li => ({
            hsnCode: li.hsnCode,
            quantity: li.quantity,
            rate: li.rate,
            taxableAmount: li.taxableAmount,
            taxRate: li.taxRate,
            taxType: li.taxType,
            cgst: li.cgst,
            sgst: li.sgst,
            igst: li.igst,
        })),
        taxableTotalAmount: invoice.taxableTotalAmount,
        totalTaxAmount: invoice.totalTaxAmount,
        invoiceTotalAmount: invoice.invoiceTotalAmount,
        otherCharges: invoice.otherCharges,
    });
}

/**
 * Short label for an invoice, stored on the check row. 32 bits, so two invoices
 * can share one: never use it to look a verdict up. That is invoiceIdentity's job.
 */
export function generateInvoiceHash(invoice: ParsedInvoice): string {
    const key = invoiceIdentity(invoice);

    // Simple hash for browser+server compatibility
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
        const char = key.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash |= 0; // Convert to 32-bit integer
    }
    return `hash_${Math.abs(hash).toString(36)}`;
}
