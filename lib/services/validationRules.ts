import { ParsedInvoice, ValidationIssue, ValidationRule, VALID_GST_RATES, SPECIAL_GST_RATES, VALID_STATE_CODES, GST_2_START, GST_28_END } from '@/types';
import { gstinCheckChar } from '@/lib/gstin';

/**
 * Exports and SEZ supplies are zero-rated: under an LUT the invoice can state
 * the item's rate and still correctly charge no tax (Section 16, IGST Act).
 */
const isUntaxedZeroRated = (invoice: ParsedInvoice) =>
    (invoice.sezSupply === true || invoice.invoiceType === 'export_invoice')
    && invoice.lineItems.every((l) => l.cgst + l.sgst + l.igst === 0);

/**
 * Validation Rules Registry
 * Each rule has: id, name, category, severityWeight, gstLawRef, execute()
 * Execute returns ValidationIssue[] — even single-issue rules return arrays for uniformity.
 */

// ─── RULE 1: GSTIN Format Validation ───────────────────────────────
export const gstinFormatRule: ValidationRule = {
    id: 'RULE_GSTIN_FORMAT',
    name: 'GSTIN Format Validation',
    category: 'GSTIN Validation',
    severityWeight: 10,
    gstLawRef: 'Section 25 of CGST Act 2017 — Registration',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];
        // `required` is false for the buyer: a B2C sale to an unregistered
        // customer and an export invoice both legitimately carry no buyer
        // GSTIN. Flagging those as critical made every such invoice fail — a
        // large share of a seller's book, and an instant credibility loss with
        // anyone who checks the tool against their own correct invoices.
        const check = (gstin: string, label: string, required: boolean) => {
            if (!gstin || gstin.trim() === '') {
                if (!required) return;
                issues.push({
                    id: `gstin-missing-${label.toLowerCase()}`,
                    ruleId: 'RULE_GSTIN_FORMAT',
                    severity: 'critical',
                    category: 'GSTIN Validation',
                    title: `${label} GSTIN Missing`,
                    description: 'GSTIN is mandatory for GST invoices',
                    found: 'Not provided',
                    expected: '15-character GSTIN',
                    howToFix: `Enter valid ${label} GSTIN in format: 22AAAAA0000A1Z5`,
                    impact: 'Invoice invalid without GSTIN. Will be rejected on portal.',
                    gstLawContext: 'Under Section 25 of CGST Act, every registered dealer must display GSTIN on invoices.',
                });
                return;
            }

            if (gstin.length !== 15) {
                issues.push({
                    id: `gstin-length-${label.toLowerCase()}`,
                    ruleId: 'RULE_GSTIN_FORMAT',
                    severity: 'critical',
                    category: 'GSTIN Validation',
                    title: `${label} GSTIN Invalid Length`,
                    description: `GSTIN must be exactly 15 characters, found ${gstin.length}`,
                    found: `${gstin.length} characters`,
                    expected: '15 characters',
                    howToFix: 'Verify GSTIN has all 15 characters',
                    impact: 'Portal will reject invalid GSTIN format',
                    gstLawContext: 'GSTIN structure: 2(state) + 10(PAN) + 1(entity) + 1(Z) + 1(checksum) = 15 chars',
                });
                return;
            }

            const pattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
            if (!pattern.test(gstin)) {
                issues.push({
                    id: `gstin-format-${label.toLowerCase()}`,
                    ruleId: 'RULE_GSTIN_FORMAT',
                    severity: 'critical',
                    category: 'GSTIN Validation',
                    title: `${label} GSTIN Invalid Format`,
                    description: 'GSTIN does not match the required pattern',
                    found: gstin,
                    expected: 'Format: 22AAAAA0000A1Z5',
                    howToFix: 'Check GSTIN follows: 2-digit state + 10-char PAN + entity number + Z + checksum',
                    impact: 'Portal will reject invalid format. ITC claim will fail.',
                    gstLawContext: 'GSTIN format defined under Rule 10 of CGST Rules 2017.',
                });
                return;
            }

            // The site tells people the checksum is checked; this is where it
            // actually is. A transposed pair passes the pattern above.
            const expected = gstinCheckChar(gstin.slice(0, 14));
            if (gstin[14] !== expected) {
                issues.push({
                    id: `gstin-checksum-${label.toLowerCase()}`,
                    ruleId: 'RULE_GSTIN_FORMAT',
                    severity: 'critical',
                    category: 'GSTIN Validation',
                    title: `${label} GSTIN Fails Checksum`,
                    description: 'The last character of a GSTIN is computed from the first fourteen, and it does not match here',
                    found: gstin,
                    expected: `Last character ${expected}, if the first fourteen are right`,
                    howToFix: 'A character is mistyped or two are swapped. Copy the GSTIN from the registration certificate or the GST portal search.',
                    impact: 'The portal rejects a GSTIN that fails its checksum. ITC claim will fail.',
                    gstLawContext: 'GSTIN format defined under Rule 10 of CGST Rules 2017.',
                });
            }
        };

        check(invoice.supplierGSTIN, 'Supplier', true);
        check(invoice.buyerGSTIN, 'Buyer', false);
        return issues;
    },
};

// ─── RULE 2: State Code Validation ─────────────────────────────────
export const stateCodeRule: ValidationRule = {
    id: 'RULE_STATE_CODE',
    name: 'State Code Validation',
    category: 'State Code',
    severityWeight: 8,
    gstLawRef: 'Schedule I of CGST Act 2017 — State Codes',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];
        const check = (gstin: string, label: string) => {
            if (gstin.length >= 2) {
                const stateCode = gstin.substring(0, 2);
                if (!(VALID_STATE_CODES as readonly string[]).includes(stateCode)) {
                    issues.push({
                        id: `state-code-invalid-${label.toLowerCase()}`,
                        ruleId: 'RULE_STATE_CODE',
                        severity: 'critical',
                        category: 'State Code',
                        title: `${label} Invalid State Code: ${stateCode}`,
                        description: `State code ${stateCode} is not a valid Indian state/UT code`,
                        found: stateCode,
                        expected: 'Valid code: 01-38 or 97',
                        howToFix: `Verify first 2 digits of ${label} GSTIN match the registration state`,
                        impact: 'Invalid state code means GSTIN is fabricated or incorrect.',
                        gstLawContext: 'State codes are defined under GST notification. Valid range: 01 (Jammu & Kashmir) to 38 (Ladakh), 97 (Other Territory).',
                    });
                }
            }
        };

        check(invoice.supplierGSTIN, 'Supplier');
        check(invoice.buyerGSTIN, 'Buyer');
        return issues;
    },
};

// ─── RULE 3: Duplicate GSTIN Check ─────────────────────────────────
export const duplicateGstinRule: ValidationRule = {
    id: 'RULE_DUPLICATE_GSTIN',
    name: 'Duplicate GSTIN Detection',
    category: 'GSTIN Validation',
    severityWeight: 9,
    gstLawRef: 'Section 31 of CGST Act — Tax Invoice',
    execute: (invoice) => {
        if (
            invoice.supplierGSTIN &&
            invoice.buyerGSTIN &&
            invoice.supplierGSTIN === invoice.buyerGSTIN
        ) {
            return [{
                id: 'gstin-duplicate',
                ruleId: 'RULE_DUPLICATE_GSTIN',
                severity: 'critical',
                category: 'GSTIN Validation',
                title: 'Supplier and Buyer GSTIN Are Same',
                description: 'Self-invoicing detected — supplier and buyer cannot have the same GSTIN',
                found: invoice.supplierGSTIN,
                expected: 'Different GSTINs',
                howToFix: 'Verify buyer GSTIN is different from supplier. Self-supply needs special handling.',
                impact: 'Will be flagged as fraudulent. Can trigger GST audit.',
                gstLawContext: 'Under Section 31, a tax invoice must be issued to a distinct person. Self-supply requires separate treatment under Schedule I.',
            }];
        }
        return [];
    },
};

// ─── RULE 4: Tax Type Logic ────────────────────────────────────────
export const taxTypeRule: ValidationRule = {
    id: 'RULE_TAX_TYPE',
    name: 'Tax Type Logic (CGST/SGST vs IGST)',
    category: 'Tax Type',
    severityWeight: 10,
    gstLawRef: 'Section 7 of IGST Act 2017 — Interstate Supply',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        // Place of supply — not the buyer's GSTIN — is what legally decides
        // whether a supply is inter-state (Sections 7/8, IGST Act). When it is
        // present, RULE_PLACE_OF_SUPPLY performs this check against the correct
        // determinant, so running here as well produced two critical findings
        // for a single defect: inflating the issue count and double-deducting
        // from the score. This rule is now only a fallback for invoices with no
        // place of supply recorded.
        if (invoice.placeOfSupply) return issues;

        const supplierState = invoice.supplierGSTIN.substring(0, 2);
        const buyerState = invoice.buyerGSTIN.substring(0, 2);

        // With neither a place of supply nor a buyer GSTIN — a B2C or export
        // invoice — the destination state is unknowable, so asserting the tax
        // type is wrong would be a guess.
        if (!buyerState) return issues;

        const isSameState = invoice.sezSupply !== true && supplierState === buyerState;

        invoice.lineItems.forEach((item, index) => {
            if (isSameState && item.taxType === 'IGST') {
                issues.push({
                    id: `tax-type-wrong-igst-line-${index + 1}`,
                    ruleId: 'RULE_TAX_TYPE',
                    severity: 'critical',
                    category: 'Tax Type',
                    title: `Wrong Tax Type — Line ${index + 1}`,
                    description: `IGST used for same-state transaction (both state ${supplierState})`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: 'IGST',
                    expected: 'CGST + SGST',
                    howToFix: `Change to CGST ${item.taxRate / 2}% + SGST ${item.taxRate / 2}% (total ${item.taxRate}%). If this is a supply to or by an SEZ unit, IGST is right: tick the SEZ box and check again.`,
                    impact: 'GSTR-1 filing will REJECT this invoice. Most common cause of payment holds on Amazon/Flipkart.',
                    gstLawContext: 'Under Section 7 of IGST Act, IGST applies only to inter-state supply. Intra-state supply must use CGST+SGST under Section 9 of CGST Act.',
                });
            }

            if (!isSameState && item.taxType === 'CGST_SGST' && !isUntaxedZeroRated(invoice)) {
                issues.push({
                    id: `tax-type-wrong-cgst-line-${index + 1}`,
                    ruleId: 'RULE_TAX_TYPE',
                    severity: 'critical',
                    category: 'Tax Type',
                    title: `Wrong Tax Type — Line ${index + 1}`,
                    description: invoice.sezSupply
                        ? 'CGST+SGST used on an SEZ supply, which is always inter-state'
                        : `CGST+SGST used for interstate transaction (${supplierState} → ${buyerState})`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: 'CGST + SGST',
                    expected: 'IGST',
                    howToFix: `Change to IGST ${item.taxRate}%`,
                    impact: 'Interstate shown as intrastate. ITC mismatch in GSTR-2B for buyer.',
                    gstLawContext: 'Section 5 of IGST Act mandates IGST on inter-state supplies. Using CGST+SGST for inter-state is a violation.',
                });
            }
        });

        return issues;
    },
};

// ─── RULE 5: Tax Rate Validity ─────────────────────────────────────
export const taxRateRule: ValidationRule = {
    id: 'RULE_TAX_RATE',
    name: 'GST Rate Validity',
    category: 'Tax Rate',
    severityWeight: 8,
    gstLawRef: 'GST Rate Schedule — Notification 1/2017',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        invoice.lineItems.forEach((item, index) => {
            const special = SPECIAL_GST_RATES[String(Math.round(item.taxRate * 1000) / 1000)];
            if (special) {
                if (special.hsn?.some((prefix) => item.hsnCode.startsWith(prefix))) return;
                // 0.1% turns on what the buyer does with the goods, which no
                // invoice shows, so it is a note. The rest belong to known items.
                issues.push({
                    id: `rate-special-line-${index + 1}`,
                    ruleId: 'RULE_TAX_RATE',
                    severity: special.hsn ? 'warning' : 'info',
                    category: 'Tax Rate',
                    title: `Special GST Rate — Line ${index + 1}`,
                    description: `${item.taxRate}% applies only to ${special.use}`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: `${item.taxRate}%${item.hsnCode ? ` on HSN ${item.hsnCode}` : ''}`,
                    expected: special.hsn ? `HSN/SAC starting ${special.hsn.join(', ')}` : 'A sale to a registered exporter',
                    howToFix: `Keep this rate only if the supply is ${special.use}. Otherwise use the normal rate for this HSN code.`,
                    impact: 'If the conditions for a special rate are not met, the full tax is due.',
                    gstLawContext: 'Special rates are set by separate notifications, each with its own conditions.',
                });
                return;
            }

            if (!(VALID_GST_RATES as readonly number[]).includes(item.taxRate)) {
                issues.push({
                    id: `rate-invalid-line-${index + 1}`,
                    ruleId: 'RULE_TAX_RATE',
                    severity: 'critical',
                    category: 'Tax Rate',
                    title: `Invalid GST Rate — Line ${index + 1}`,
                    description: `${item.taxRate}% is not a valid GST slab rate`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: `${item.taxRate}%`,
                    expected: `One of: ${VALID_GST_RATES.map(r => `${r}%`).join(', ')}`,
                    howToFix: 'Use the GST rate notified for this HSN code. Since 22 September 2025 most goods and services are at 5% or 18%, and luxury and sin goods at 40%.',
                    impact: 'Invalid rate will cause GSTR-1 filing errors and ITC mismatch',
                    gstLawContext: 'GST rates are notified on the recommendation of the GST Council: Notification 1/2017-CT(Rate) up to 21 September 2025, and 9/2025-CT(Rate) from 22 September 2025.',
                });
                return;
            }

            // Which rates exist depends on the invoice date. ISO dates compare
            // correctly as strings; without one there is nothing to judge.
            const date = invoice.invoiceDate;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;

            if (item.taxRate === 40 && date < GST_2_START) {
                issues.push({
                    id: `rate-not-yet-line-${index + 1}`,
                    ruleId: 'RULE_TAX_RATE',
                    severity: 'critical',
                    category: 'Tax Rate',
                    title: `40% Rate Before It Existed — Line ${index + 1}`,
                    description: `The 40% rate starts on 22 September 2025, and this invoice is dated ${date}`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: '40%',
                    expected: 'The rate in force on the invoice date',
                    howToFix: 'Check the invoice date, or use the rate that applied before 22 September 2025 (usually 28% plus cess).',
                    impact: 'A rate that was not in force on the invoice date will not match the return.',
                    gstLawContext: 'The 40% rate was introduced from 22 September 2025 following the 56th GST Council meeting.',
                });
            }

            // A warning, not an error: a few supplies stayed at 12% (such as
            // some bricks), and Section 14 can keep the old rate for a supply
            // made before the change but invoiced after it.
            const retired =
                (item.taxRate === 12 && date >= GST_2_START) ||
                (item.taxRate === 28 && date >= GST_28_END) ||
                (item.taxRate === 28 && date >= GST_2_START && !item.hsnCode.startsWith('24') && !item.hsnCode.startsWith('2106'));
            if (retired) {
                issues.push({
                    id: `rate-retired-line-${index + 1}`,
                    ruleId: 'RULE_TAX_RATE',
                    severity: 'warning',
                    category: 'Tax Rate',
                    title: `Old GST Rate — Line ${index + 1}`,
                    description: `${item.taxRate}% was withdrawn for almost all supplies from 22 September 2025, and this invoice is dated ${date}`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: `${item.taxRate}%`,
                    expected: item.taxRate === 12 ? 'Usually 5%, sometimes 18% or nil' : 'Usually 18%, or 40% for luxury and sin goods',
                    howToFix: 'Look up the current rate for this HSN code. Keep the old rate only if the item is one of the few exceptions, or the supply was made before the change.',
                    impact: 'Tax charged at a withdrawn rate is usually too high. The buyer can be refused the excess credit.',
                    gstLawContext: 'Rates were revised from 22 September 2025 by Notification 9/2025-CT(Rate). Section 14 of the CGST Act decides the rate when a supply straddles the change.',
                });
            }
        });

        return issues;
    },
};

// ─── RULE 6: GST Calculation Accuracy ──────────────────────────────
export const gstCalculationRule: ValidationRule = {
    id: 'RULE_GST_CALCULATION',
    name: 'GST Amount Calculation',
    category: 'GST Calculation',
    severityWeight: 9,
    gstLawRef: 'Section 15 of CGST Act — Value of Taxable Supply',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        // Under reverse charge the supplier states the applicable rate but
        // collects no tax, so taxable × rate deliberately does not equal the
        // amount charged. Asserting a calculation error here flagged every
        // correct RCM invoice. RULE_REVERSE_CHARGE owns that case.
        if (invoice.reverseCharge === true || isUntaxedZeroRated(invoice)) return issues;

        invoice.lineItems.forEach((item, index) => {
            const expectedTax = (item.taxableAmount * item.taxRate) / 100;
            const actualTax = item.cgst + item.sgst + item.igst;
            const difference = Math.abs(expectedTax - actualTax);

            if (difference > 1) {
                issues.push({
                    id: `calc-error-line-${index + 1}`,
                    ruleId: 'RULE_GST_CALCULATION',
                    severity: 'critical',
                    category: 'GST Calculation',
                    title: `Calculation Mismatch — Line ${index + 1}`,
                    description: `Tax amount doesn't match: ₹${item.taxableAmount} × ${item.taxRate}% = ₹${expectedTax.toFixed(2)}, but ₹${actualTax.toFixed(2)} charged`,
                    location: `Line ${index + 1}: ${item.description}`,
                    expected: `₹${expectedTax.toFixed(2)}`,
                    found: `₹${actualTax.toFixed(2)}`,
                    difference,
                    howToFix: `Correct tax to ₹${expectedTax.toFixed(2)}. Formula: Taxable Amount (₹${item.taxableAmount}) × Rate (${item.taxRate}%) = ₹${expectedTax.toFixed(2)}`,
                    impact: 'Wrong tax amount = excess or short collection. Can lead to a demand under Section 73/74, or 74A from FY 2024-25.',
                    gstLawContext: 'Section 15 defines how tax is computed on value of supply. Any miscalculation is a compliance violation.',
                });
            }
        });

        return issues;
    },
};

// ─── RULE 7: CGST/SGST Equal Split ────────────────────────────────
export const cgstSgstSplitRule: ValidationRule = {
    id: 'RULE_CGST_SGST_SPLIT',
    name: 'CGST/SGST Equal Split',
    category: 'CGST/SGST Split',
    severityWeight: 8,
    gstLawRef: 'Section 9(1) of CGST Act — CGST equals SGST',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        invoice.lineItems.forEach((item, index) => {
            if (item.taxType === 'CGST_SGST' && item.cgst > 0 && item.sgst > 0) {
                const difference = Math.abs(item.cgst - item.sgst);
                if (difference > 1) {
                    issues.push({
                        id: `split-error-line-${index + 1}`,
                        ruleId: 'RULE_CGST_SGST_SPLIT',
                        severity: 'critical',
                        category: 'CGST/SGST Split',
                        title: `Unequal Split — Line ${index + 1}`,
                        description: `CGST (₹${item.cgst}) and SGST (₹${item.sgst}) must be equal`,
                        location: `Line ${index + 1}: ${item.description}`,
                        expected: `Each = ₹${((item.cgst + item.sgst) / 2).toFixed(2)}`,
                        found: `CGST: ₹${item.cgst}, SGST: ₹${item.sgst}`,
                        howToFix: `Set both CGST and SGST to ₹${((item.cgst + item.sgst) / 2).toFixed(2)}`,
                        impact: 'Unequal split violates CGST Act and will be flagged in GSTR-1.',
                        gstLawContext: 'Under Section 9(1), CGST rate always equals SGST rate (each = half of total GST rate).',
                    });
                }
            }
        });

        return issues;
    },
};

// ─── RULE 8: HSN Code Validation ───────────────────────────────────
export const hsnCodeRule: ValidationRule = {
    id: 'RULE_HSN_CODE',
    name: 'HSN Code Validation',
    category: 'HSN Code',
    severityWeight: 5,
    gstLawRef: 'Notification 78/2020 — Mandatory HSN on invoices',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        invoice.lineItems.forEach((item, index) => {
            if (!item.hsnCode || item.hsnCode.trim() === '') {
                issues.push({
                    id: `hsn-missing-line-${index + 1}`,
                    ruleId: 'RULE_HSN_CODE',
                    severity: 'warning',
                    category: 'HSN Code',
                    title: `HSN Code Missing — Line ${index + 1}`,
                    description: 'HSN/SAC code is mandatory on GST invoices',
                    location: `Line ${index + 1}: ${item.description}`,
                    expected: '4, 6, or 8 digit HSN code',
                    found: 'Not provided',
                    howToFix: 'Look up HSN code for this product at cbic-gst.gov.in',
                    impact: 'GSTR-1 requires HSN. Without it, return filing will fail.',
                    gstLawContext: 'Notification 78/2020-CT, from April 2021: at least 4 digits up to ₹5 Cr turnover, at least 6 digits above ₹5 Cr.',
                });
            } else {
                const hsnPattern = /^[0-9]{4,8}$/;
                if (!hsnPattern.test(item.hsnCode)) {
                    issues.push({
                        id: `hsn-invalid-line-${index + 1}`,
                        ruleId: 'RULE_HSN_CODE',
                        severity: 'warning',
                        category: 'HSN Code',
                        title: `Invalid HSN Format — Line ${index + 1}`,
                        description: 'HSN code must be 4-8 digits only',
                        location: `Line ${index + 1}`,
                        found: item.hsnCode,
                        expected: '4-8 digit number',
                        howToFix: 'Use numeric HSN code with 4, 6, or 8 digits. No letters.',
                        impact: 'Invalid format will be rejected on portal.',
                        gstLawContext: 'HSN codes follow WCO Harmonized System. Indian GST uses 4-8 digit codes.',
                    });
                }
            }
        });

        return issues;
    },
};

// ─── RULE 9: Invoice Number ────────────────────────────────────────
export const invoiceNumberRule: ValidationRule = {
    id: 'RULE_INVOICE_NUMBER',
    name: 'Invoice Number Validation',
    category: 'Invoice Number',
    severityWeight: 6,
    gstLawRef: 'Rule 46 of CGST Rules — Invoice Particulars',
    execute: (invoice) => {
        if (!invoice.invoiceNumber || invoice.invoiceNumber.trim() === '') {
            return [{
                id: 'invoice-number-missing',
                ruleId: 'RULE_INVOICE_NUMBER',
                severity: 'critical',
                category: 'Invoice Number',
                title: 'Invoice Number Missing',
                description: 'Invoice number is mandatory on every GST invoice',
                found: 'Not provided',
                expected: 'Alphanumeric invoice number',
                howToFix: 'Add invoice number. Format: sequential, unique per financial year.',
                impact: 'Invoice without number is invalid under GST law.',
                gstLawContext: 'Rule 46(b) mandates consecutive serial number, unique for a financial year.',
            }];
        }

        // Rule 46(b) of the CGST Rules caps an invoice number at 16 characters,
        // and the portal rejects anything longer with RET191115. This check
        // previously allowed 50 while its own howToFix and law reference both
        // said 16 — so the most common form of this error (a concatenated
        // branch/year/sequence) passed silently.
        if (invoice.invoiceNumber.length > 16) {
            return [{
                id: 'invoice-number-too-long',
                ruleId: 'RULE_INVOICE_NUMBER',
                severity: 'critical',
                category: 'Invoice Number',
                title: 'Invoice Number Too Long',
                description: `Invoice number is ${invoice.invoiceNumber.length} characters (max 16)`,
                found: `${invoice.invoiceNumber.length} characters`,
                expected: 'Maximum 16 characters',
                howToFix: 'Shorten the invoice number to 16 characters or fewer. Concatenated branch/year/sequence numbering is the usual cause.',
                impact: 'GSTR-1 upload will be rejected with error RET191115.',
                gstLawContext: 'Rule 46(b) of CGST Rules 2017: invoice number must not exceed 16 characters.',
            }];
        }

        const validPattern = /^[A-Za-z0-9\-\/\\]+$/;
        if (!validPattern.test(invoice.invoiceNumber)) {
            return [{
                id: 'invoice-number-invalid-chars',
                ruleId: 'RULE_INVOICE_NUMBER',
                severity: 'warning',
                category: 'Invoice Number',
                title: 'Special Characters in Invoice Number',
                description: 'Invoice number contains characters that may cause issues',
                found: invoice.invoiceNumber,
                expected: 'Only letters, numbers, -, /, \\',
                howToFix: 'Remove special characters. Use only alphanumeric with - or /',
                impact: 'Some portals reject special characters.',
                gstLawContext: 'Rule 46 requires alpha-numeric characters only.',
            }];
        }

        return [];
    },
};

// ─── RULE 10: Invoice Date ─────────────────────────────────────────
export const invoiceDateRule: ValidationRule = {
    id: 'RULE_INVOICE_DATE',
    name: 'Invoice Date Validation',
    category: 'Invoice Date',
    severityWeight: 7,
    gstLawRef: 'Section 31 of CGST Act — Time of Issue',
    execute: (invoice) => {
        if (!invoice.invoiceDate || invoice.invoiceDate.trim() === '') {
            return [{
                id: 'date-missing',
                ruleId: 'RULE_INVOICE_DATE',
                severity: 'critical',
                category: 'Invoice Date',
                title: 'Invoice Date Missing',
                description: 'Invoice date is mandatory',
                found: 'Not provided',
                expected: 'Valid date',
                howToFix: 'Enter invoice date',
                impact: 'Invoice without date is invalid.',
                gstLawContext: 'Section 31(1) — invoice must be issued at the time of supply with date.',
            }];
        }

        const date = new Date(invoice.invoiceDate);
        // Today in India. The server runs in UTC, so between midnight and 5:30
        // AM IST its date is still yesterday, and an invoice dated today was
        // reported as a critical "Future Date".
        const todayIST = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

        if (isNaN(date.getTime())) {
            return [{
                id: 'date-invalid',
                ruleId: 'RULE_INVOICE_DATE',
                severity: 'critical',
                category: 'Invoice Date',
                title: 'Invalid Date Format',
                description: 'Cannot parse the date provided',
                found: invoice.invoiceDate,
                expected: 'Valid date (YYYY-MM-DD)',
                howToFix: 'Enter date in correct format',
                impact: 'Portal will reject invalid dates.',
                gstLawContext: 'Dates must follow portal-accepted format.',
            }];
        }

        if (date.toISOString().slice(0, 10) > todayIST) {
            return [{
                id: 'date-future',
                ruleId: 'RULE_INVOICE_DATE',
                severity: 'critical',
                category: 'Invoice Date',
                title: 'Future Date Not Allowed',
                description: `Invoice dated ${invoice.invoiceDate} is in the future`,
                found: invoice.invoiceDate,
                expected: 'Today or earlier',
                howToFix: 'Correct date to actual date of supply',
                impact: 'Future-dated invoices are rejected on portal.',
                gstLawContext: 'Section 31 — invoice issued at or before time of supply, not after.',
            }];
        }

        // Section 16(4): credit lapses on 30 November after the financial year
        // (April to March) the invoice belongs to, or when the annual return is
        // filed if that is sooner. This used to be "older than 365 days", which
        // warned on credit that was still claimable for months and stayed silent
        // on a March invoice whose credit had already lapsed.
        const fyEndYear = date.getUTCMonth() >= 3 ? date.getUTCFullYear() + 1 : date.getUTCFullYear();
        const itcDeadline = `${fyEndYear}-11-30`;
        if (todayIST > itcDeadline) {
            return [{
                id: 'date-too-old',
                ruleId: 'RULE_INVOICE_DATE',
                severity: 'warning',
                category: 'Invoice Date',
                title: 'ITC Time Limit Has Passed',
                description: `Input tax credit on an invoice dated ${invoice.invoiceDate} (FY ${fyEndYear - 1}-${String(fyEndYear).slice(2)}) could be claimed until 30 November ${fyEndYear}`,
                found: invoice.invoiceDate,
                expected: `Claimed by 30 November ${fyEndYear}`,
                howToFix: 'Check the date. If it is right and the credit was not already claimed, the buyer can no longer claim it.',
                impact: 'The buyer loses the input tax credit on this invoice.',
                gstLawContext: 'Section 16(4) of the CGST Act: 30 November following the end of the financial year, or the date the annual return is filed, whichever is earlier.',
            }];
        }

        return [];
    },
};

// ─── RULE 11: Taxable Sum Verification ─────────────────────────────
export const taxableSumRule: ValidationRule = {
    id: 'RULE_TAXABLE_SUM',
    name: 'Taxable Amount Sum',
    category: 'Totals',
    severityWeight: 9,
    gstLawRef: 'Section 15 of CGST Act — Value of Supply',
    execute: (invoice) => {
        const calculatedSum = invoice.lineItems.reduce((sum, item) => sum + item.taxableAmount, 0);
        const difference = Math.abs(calculatedSum - invoice.taxableTotalAmount);

        if (difference > 1) {
            return [{
                id: 'taxable-sum-mismatch',
                ruleId: 'RULE_TAXABLE_SUM',
                severity: 'critical',
                category: 'Totals',
                title: 'Taxable Amount Sum Mismatch',
                description: `Line items total ₹${calculatedSum.toFixed(2)} but invoice shows ₹${invoice.taxableTotalAmount.toFixed(2)}`,
                expected: `₹${calculatedSum.toFixed(2)}`,
                found: `₹${invoice.taxableTotalAmount.toFixed(2)}`,
                difference,
                howToFix: `Update total taxable amount to ₹${calculatedSum.toFixed(2)}`,
                impact: 'Summation errors cause automatic rejection on GST portal.',
                gstLawContext: 'Value of supply under Section 15 must accurately reflect the sum of all line items.',
            }];
        }
        return [];
    },
};

// ─── RULE 12: Invoice Total Verification ───────────────────────────
export const invoiceTotalRule: ValidationRule = {
    id: 'RULE_INVOICE_TOTAL',
    name: 'Invoice Total Calculation',
    category: 'Totals',
    severityWeight: 9,
    gstLawRef: 'Rule 46 of CGST Rules — Total Value of Supply',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        // The stated tax total against the lines it claims to add up. Silent
        // when a line is itself wrong (RULE_GST_CALCULATION reports that) and
        // under reverse charge, where the supplier collects nothing.
        const lineTax = invoice.lineItems.reduce((s, l) => s + l.cgst + l.sgst + l.igst, 0);
        const aLineIsWrong = invoice.lineItems.some((l) =>
            Math.abs((l.taxableAmount * l.taxRate) / 100 - (l.cgst + l.sgst + l.igst)) > 1);
        const taxDifference = Math.abs(lineTax - invoice.totalTaxAmount);
        if (invoice.reverseCharge !== true && !aLineIsWrong && taxDifference > 1) {
            issues.push({
                id: 'tax-total-mismatch',
                ruleId: 'RULE_INVOICE_TOTAL',
                severity: 'critical',
                category: 'Totals',
                title: 'Tax Total Does Not Match the Lines',
                description: `GST on the lines comes to ₹${lineTax.toFixed(2)}, but the invoice states ₹${invoice.totalTaxAmount.toFixed(2)}`,
                expected: `₹${lineTax.toFixed(2)}`,
                found: `₹${invoice.totalTaxAmount.toFixed(2)}`,
                difference: taxDifference,
                howToFix: `Correct the total GST to ₹${lineTax.toFixed(2)}, or correct the rate or amount on the line that is off`,
                impact: 'The buyer pays the wrong tax, and the credit will not match GSTR-2B.',
                gstLawContext: 'Rule 46 of the CGST Rules requires the amount of tax charged on taxable goods or services.',
            });
        }

        const otherCharges = invoice.otherCharges ?? 0;
        const expectedTotal = invoice.taxableTotalAmount + invoice.totalTaxAmount + otherCharges;
        const difference = Math.abs(expectedTotal - invoice.invoiceTotalAmount);

        if (difference > 1) {
            issues.push({
                id: 'invoice-total-mismatch',
                ruleId: 'RULE_INVOICE_TOTAL',
                severity: 'critical',
                category: 'Totals',
                title: 'Invoice Total Wrong',
                description: `Expected ₹${expectedTotal.toFixed(2)} (taxable + tax), found ₹${invoice.invoiceTotalAmount.toFixed(2)}`,
                expected: `₹${expectedTotal.toFixed(2)}`,
                found: `₹${invoice.invoiceTotalAmount.toFixed(2)}`,
                difference,
                howToFix: `Total = Taxable (₹${invoice.taxableTotalAmount}) + Tax (₹${invoice.totalTaxAmount})${otherCharges ? ` + Other charges (₹${otherCharges})` : ''} = ₹${expectedTotal.toFixed(2)}`,
                impact: 'Wrong total means wrong payment amount. Will be flagged.',
                gstLawContext: 'Rule 46 of the CGST Rules requires the total value of supply, the taxable value and the tax amount to be shown.',
            });
        }
        return issues;
    },
};

// ─── RULES REGISTRY ────────────────────────────────────────────────
export const ALL_RULES: ValidationRule[] = [
    gstinFormatRule,
    stateCodeRule,
    duplicateGstinRule,
    taxTypeRule,
    taxRateRule,
    gstCalculationRule,
    cgstSgstSplitRule,
    hsnCodeRule,
    invoiceNumberRule,
    invoiceDateRule,
    taxableSumRule,
    invoiceTotalRule,
];

// ─── RULE 13: Place of Supply Validation ───────────────────────────
export const placeOfSupplyRule: ValidationRule = {
    id: 'RULE_PLACE_OF_SUPPLY',
    name: 'Place of Supply Validation',
    category: 'Place of Supply',
    severityWeight: 8,
    gstLawRef: 'Section 10-12 of IGST Act 2017 — Place of Supply',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        if (!invoice.placeOfSupply) {
            issues.push({
                id: 'pos-missing',
                ruleId: 'RULE_PLACE_OF_SUPPLY',
                severity: 'warning',
                category: 'Place of Supply',
                title: 'Place of Supply Not Specified',
                description: 'Place of Supply (PoS) is a mandatory field on GST invoices',
                found: 'Not provided',
                expected: '2-digit state code',
                howToFix: 'Add Place of Supply. Usually it is the buyer\'s state code.',
                impact: 'Tax type (CGST/SGST vs IGST) is legally determined by PoS, not the buyer GSTIN.',
                gstLawContext: 'Section 10 of IGST Act determines PoS for goods; Section 12 for services. PoS must appear on the invoice for inter-state supplies under Rule 46(n).',
            });
            return issues;
        }

        // Cross-check: if PoS == supplier state → should be intrastate (CGST+SGST)
        // if PoS != supplier state → should be interstate (IGST)
        const supplierState = invoice.supplierGSTIN.substring(0, 2);
        // Section 7(5)(b) and the proviso to Section 8, IGST Act: a supply to or
        // by an SEZ unit is inter-state whatever the two states are.
        const isIntrastate = invoice.sezSupply !== true && invoice.placeOfSupply === supplierState;

        invoice.lineItems.forEach((item, index) => {
            if (isIntrastate && item.taxType === 'IGST') {
                issues.push({
                    id: `pos-igst-conflict-line-${index + 1}`,
                    ruleId: 'RULE_PLACE_OF_SUPPLY',
                    severity: 'critical',
                    category: 'Place of Supply',
                    title: `PoS Conflict: IGST on Intrastate Supply — Line ${index + 1}`,
                    description: `Place of Supply (${invoice.placeOfSupply}) equals Supplier state (${supplierState}), but IGST is charged`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: 'IGST',
                    expected: 'CGST + SGST (intrastate supply)',
                    howToFix: 'Change tax type to CGST + SGST. If this is a supply to or by an SEZ unit, IGST is right: tick the SEZ box and check again.',
                    impact: 'GSTR-1 will reject. Buyer cannot claim ITC correctly.',
                    gstLawContext: 'Section 8 of IGST Act: supply is intrastate if PoS and supplier location are in the same state.',
                });
            }
            if (!isIntrastate && item.taxType === 'CGST_SGST' && !isUntaxedZeroRated(invoice)) {
                issues.push({
                    id: `pos-cgst-conflict-line-${index + 1}`,
                    ruleId: 'RULE_PLACE_OF_SUPPLY',
                    severity: 'critical',
                    category: 'Place of Supply',
                    title: `PoS Conflict: CGST+SGST on Interstate Supply — Line ${index + 1}`,
                    description: invoice.sezSupply
                        ? 'A supply to or by an SEZ unit is always inter-state, but CGST+SGST is charged'
                        : `Place of Supply (${invoice.placeOfSupply}) differs from Supplier state (${supplierState}), but CGST+SGST is charged`,
                    location: `Line ${index + 1}: ${item.description}`,
                    found: 'CGST + SGST',
                    expected: 'IGST (interstate supply)',
                    howToFix: 'Change tax type to IGST for interstate supplies.',
                    impact: 'Wrong tax type. Buyer ITC will fail in GSTR-2B reconciliation.',
                    gstLawContext: 'Section 7 of IGST Act: supply is interstate if PoS and supplier location are in different states.',
                });
            }
        });

        return issues;
    },
};

// ─── RULE 14: Invoice Type Validation ──────────────────────────────
export const invoiceTypeRule: ValidationRule = {
    id: 'RULE_INVOICE_TYPE',
    name: 'Invoice Type Compliance',
    category: 'Invoice Type',
    severityWeight: 7,
    gstLawRef: 'Section 31 of CGST Act — Type of Invoice',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        if (!invoice.invoiceType || invoice.invoiceType === 'tax_invoice') {
            return issues; // Default — no extra checks needed
        }

        const totalTax = invoice.lineItems.reduce(
            (sum, item) => sum + item.cgst + item.sgst + item.igst, 0
        );

        // Bill of Supply: exempt/composition — must have 0 tax
        if (invoice.invoiceType === 'bill_of_supply' && totalTax > 0) {
            issues.push({
                id: 'bos-has-tax',
                ruleId: 'RULE_INVOICE_TYPE',
                severity: 'critical',
                category: 'Invoice Type',
                title: 'Bill of Supply Cannot Have GST',
                description: `Bill of Supply is for exempt goods/composition dealers — no GST should be charged. Found ₹${totalTax.toFixed(2)} in tax.`,
                found: `₹${totalTax.toFixed(2)} GST charged`,
                expected: 'Zero tax (₹0.00)',
                howToFix: 'Either change to Tax Invoice, or remove all tax amounts. Bill of Supply is only for exempt supplies or composition dealers.',
                impact: 'Composition dealers are prohibited from collecting GST. Charging GST on BoS is a serious violation.',
                gstLawContext: 'Section 10(1) of CGST Act: Composition dealers cannot collect tax from recipients. Rule 49 permits Bill of Supply instead of Tax Invoice.',
            });
        }

        // Export Invoice: should ideally have 0 tax (LUT/Bond) or IGST only
        if (invoice.invoiceType === 'export_invoice') {
            const hasCgstSgst = invoice.lineItems.some(
                (item) => item.taxType === 'CGST_SGST' && (item.cgst > 0 || item.sgst > 0)
            );
            if (hasCgstSgst) {
                issues.push({
                    id: 'export-has-cgst-sgst',
                    ruleId: 'RULE_INVOICE_TYPE',
                    severity: 'critical',
                    category: 'Invoice Type',
                    title: 'Export Invoice Cannot Have CGST/SGST',
                    description: 'Export invoices must charge either zero tax (under LUT/Bond) or IGST only',
                    found: 'CGST + SGST',
                    expected: 'IGST or Zero-rated (under LUT)',
                    howToFix: 'Change tax type to IGST. For zero-rated exports under LUT, set all taxes to 0.',
                    impact: 'GSTR-1 will not accept CGST/SGST on export invoices.',
                    gstLawContext: 'Section 16 of IGST Act: Exports are zero-rated supplies. Tax can only be IGST (to be refunded) or nil (under LUT/Bond).',
                });
            }
        }

        return issues;
    },
};

// ─── RULE 15: Reverse Charge Mechanism (RCM) ───────────────────────
export const reverseChargeRule: ValidationRule = {
    id: 'RULE_REVERSE_CHARGE',
    name: 'Reverse Charge Mechanism (RCM)',
    category: 'Reverse Charge',
    severityWeight: 6,
    gstLawRef: 'Section 9(3) & 9(4) of CGST Act — Reverse Charge',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        if (invoice.reverseCharge === true) {
            // RCM invoices: supplier charges 0 tax, buyer pays tax directly
            const totalTax = invoice.lineItems.reduce(
                (sum, item) => sum + item.cgst + item.sgst + item.igst, 0
            );

            if (totalTax > 1) {
                issues.push({
                    id: 'rcm-tax-charged',
                    ruleId: 'RULE_REVERSE_CHARGE',
                    severity: 'warning',
                    category: 'Reverse Charge',
                    title: 'RCM Invoice Should Have Zero Tax from Supplier',
                    description: `Reverse Charge is enabled, but ₹${totalTax.toFixed(2)} in tax is charged. Under RCM, the buyer pays tax directly to the government.`,
                    found: `Supplier charging ₹${totalTax.toFixed(2)} GST`,
                    expected: '₹0.00 GST (buyer pays directly)',
                    howToFix: 'For RCM supplies, set all tax amounts to ₹0. The buyer will self-assess and pay GST.',
                    impact: 'Double taxation risk. The buyer cannot claim ITC on supplier-charged tax in RCM.',
                    gstLawContext: 'Under Section 9(3) of CGST Act, for notified RCM supplies, tax liability shifts to recipient. Supplier must not charge GST.',
                });
            } else {
                // RCM is correctly set — add informational note
                issues.push({
                    id: 'rcm-note',
                    ruleId: 'RULE_REVERSE_CHARGE',
                    severity: 'info',
                    category: 'Reverse Charge',
                    title: 'Reverse Charge Applicable',
                    description: 'This invoice is under Reverse Charge Mechanism. The buyer is liable to pay GST directly to the government.',
                    howToFix: 'No action needed. The buyer reports and pays this tax in GSTR-3B.',
                    impact: 'Buyer must pay RCM GST and can then claim ITC in the same return period.',
                    gstLawContext: 'Section 9(3) of CGST Act. The buyer pays through GSTR-3B and claims ITC subject to conditions in Section 16.',
                });
            }
        }

        return issues;
    },
};


// ─── RULE 16: Invoice-Level Tax Rounding ───────────────────────────
/**
 * GSTN recomputes tax on the taxable value aggregated per rate slab, not line
 * by line. Software that rounds each line's tax and then sums those rounded
 * figures produces a total that drifts from what the portal calculates, and the
 * upload is rejected with RET191205 even though every individual line looks
 * correct when checked on its own.
 *
 * Raised by a practitioner on CAclubindia: "Apply rounding AT INVOICE LEVEL,
 * not line level. GSTN computes tax on taxable value at invoice level. Summing
 * rounded line-level taxes = rounding error."
 *
 * This rule deliberately stays silent whenever any single line fails its own
 * check — RULE_GST_CALCULATION owns that case, and reporting both would
 * describe one defect twice. It fires only in the gap the practitioner
 * identified: every line reconciles, the slab total does not.
 */
export const invoiceLevelTaxRule: ValidationRule = {
    id: 'RULE_INVOICE_LEVEL_TAX',
    name: 'Invoice-Level Tax Rounding',
    category: 'GST Calculation',
    severityWeight: 8,
    gstLawRef: 'GSTR-1 aggregates taxable value per rate; tax is computed on that total',
    execute: (invoice) => {
        const issues: ValidationIssue[] = [];

        // Under reverse charge the supplier collects no tax, so there is
        // nothing to reconcile. RULE_REVERSE_CHARGE owns that case.
        if (invoice.reverseCharge === true) return issues;
        if (invoice.lineItems.length < 2) return issues;

        const TOLERANCE = 1;

        // If any single line is already wrong, the line-level rule is reporting
        // it and this one must not pile on.
        const aLineIsWrong = invoice.lineItems.some((item) => {
            const expected = (item.taxableAmount * item.taxRate) / 100;
            const actual = item.cgst + item.sgst + item.igst;
            return Math.abs(expected - actual) > TOLERANCE;
        });
        if (aLineIsWrong) return issues;

        // Group by rate slab, which is how GSTR-1 reports.
        const slabs = new Map<number, { taxable: number; declared: number; lines: number }>();
        for (const item of invoice.lineItems) {
            const slab = slabs.get(item.taxRate) ?? { taxable: 0, declared: 0, lines: 0 };
            slab.taxable += item.taxableAmount;
            slab.declared += item.cgst + item.sgst + item.igst;
            slab.lines += 1;
            slabs.set(item.taxRate, slab);
        }

        for (const [rate, slab] of slabs) {
            if (slab.lines < 2) continue;

            const aggregateTaxable = Math.round(slab.taxable * 100) / 100;
            const expected = Math.round(((aggregateTaxable * rate) / 100) * 100) / 100;
            const declared = Math.round(slab.declared * 100) / 100;
            const difference = Math.round(Math.abs(expected - declared) * 100) / 100;

            if (difference > TOLERANCE) {
                issues.push({
                    id: `invoice-level-tax-${rate}`,
                    ruleId: 'RULE_INVOICE_LEVEL_TAX',
                    severity: 'critical',
                    category: 'GST Calculation',
                    title: `Tax Total Drifts at ${rate}% — Rounding Applied Per Line`,
                    description: `Each line at ${rate}% reconciles on its own, but the slab total does not. Taxable ₹${aggregateTaxable.toFixed(2)} × ${rate}% = ₹${expected.toFixed(2)}, while the lines declare ₹${declared.toFixed(2)} in total — a difference of ₹${difference.toFixed(2)} across ${slab.lines} lines.`,
                    location: `${slab.lines} lines at ${rate}%`,
                    expected: `₹${expected.toFixed(2)}`,
                    found: `₹${declared.toFixed(2)}`,
                    difference,
                    howToFix: `Compute tax once on the aggregated taxable value for the ${rate}% slab (₹${aggregateTaxable.toFixed(2)} × ${rate}% = ₹${expected.toFixed(2)}) and round there, rather than rounding each line and summing the results.`,
                    impact: 'GSTR-1 upload will be rejected with RET191205, even though every line looks correct when checked individually.',
                    gstLawContext: 'The portal computes tax on taxable value aggregated per rate slab. Rounding at line level and summing produces a different figure from rounding once at slab level.',
                });
            }
        }

        return issues;
    },
};

// ─── APPEND NEW RULES TO REGISTRY ──────────────────────────────────
// Done here (after declarations) to avoid "used before declaration" TS errors
ALL_RULES.push(placeOfSupplyRule, invoiceTypeRule, reverseChargeRule, invoiceLevelTaxRule);
