export type InvoiceType =
  | 'tax_invoice'
  | 'bill_of_supply'
  | 'credit_note'
  | 'debit_note'
  | 'export_invoice';

export interface ParsedInvoice {
  invoiceNumber: string;
  invoiceDate: string;
  supplierGSTIN: string;
  buyerGSTIN: string;
  supplierName?: string;
  buyerName?: string;
  lineItems: LineItem[];
  taxableTotalAmount: number;
  totalTaxAmount: number;
  invoiceTotalAmount: number;
  /** Cess, TCS, freight and round-off printed below the GST: part of the total, not of the tax. May be negative. */
  otherCharges?: number;
  // New compliance fields
  invoiceType?: InvoiceType;
  placeOfSupply?: string;   // 2-digit state code e.g. "27"
  reverseCharge?: boolean;
  /** Supply to or by an SEZ unit or developer: always inter-state, even within one state. */
  sezSupply?: boolean;
}

export const INVOICE_TYPE_LABELS: Record<InvoiceType, string> = {
  tax_invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  credit_note: 'Credit Note',
  debit_note: 'Debit Note',
  export_invoice: 'Export Invoice',
};

export const STATE_CODE_NAMES: Record<string, string> = {
  '01': '01 - Jammu & Kashmir', '02': '02 - Himachal Pradesh',
  '03': '03 - Punjab', '04': '04 - Chandigarh',
  '05': '05 - Uttarakhand', '06': '06 - Haryana',
  '07': '07 - Delhi', '08': '08 - Rajasthan',
  '09': '09 - Uttar Pradesh', '10': '10 - Bihar',
  '11': '11 - Sikkim', '12': '12 - Arunachal Pradesh',
  '13': '13 - Nagaland', '14': '14 - Manipur',
  '15': '15 - Mizoram', '16': '16 - Tripura',
  '17': '17 - Meghalaya', '18': '18 - Assam',
  '19': '19 - West Bengal', '20': '20 - Jharkhand',
  '21': '21 - Odisha', '22': '22 - Chhattisgarh',
  '23': '23 - Madhya Pradesh', '24': '24 - Gujarat',
  '25': '25 - Daman & Diu', '26': '26 - Dadra & Nagar Haveli',
  '27': '27 - Maharashtra', '28': '28 - Andhra Pradesh (old)',
  '29': '29 - Karnataka', '30': '30 - Goa',
  '31': '31 - Lakshadweep', '32': '32 - Kerala',
  '33': '33 - Tamil Nadu', '34': '34 - Puducherry',
  '35': '35 - Andaman & Nicobar', '36': '36 - Telangana',
  '37': '37 - Andhra Pradesh', '38': '38 - Ladakh',
  '97': '97 - Other Territory',
};

export interface LineItem {
  lineNumber: number;
  description: string;
  hsnCode: string;
  quantity: number;
  rate: number;
  taxableAmount: number;
  taxRate: number;
  taxType: 'CGST_SGST' | 'IGST';
  cgst: number;
  sgst: number;
  igst: number;
  totalAmount: number;
}

export interface ValidationResult {
  checkId: string;
  invoiceHash: string;
  healthScore: number;
  riskLevel: 'low' | 'medium' | 'high';
  issuesFound: ValidationIssue[];
  checksPassed: ValidationCheck[];
  scoreBreakdown: ScoreBreakdown;
  processingTimeMs: number;
  timestamp: string;
  /**
   * Live GSTIN status for the supplier, from gstinStatusService. Paid-report
   * only — best-effort, so absent (not an error) whenever no provider key is
   * configured yet or the lookup otherwise could not complete.
   */
  supplierGstinStatus?: {
    source: 'cache' | 'live' | 'offline';
    status?: 'Active' | 'Cancelled' | 'Suspended' | 'Unknown';
    legalName?: string;
    taxpayerType?: 'Regular' | 'Composition' | 'Unknown';
    lastFiledAt?: string | null;
  };
}

export interface ValidationIssue {
  id: string;
  ruleId: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  description: string;
  location?: string;
  expected?: string | number;
  found?: string | number;
  difference?: number;
  howToFix: string;
  impact: string;
  gstLawContext?: string;
}

export interface ValidationCheck {
  id: string;
  category: string;
  title: string;
  description: string;
}

export interface ValidationRule {
  id: string;
  name: string;
  category: string;
  severityWeight: number;
  gstLawRef?: string;
  execute: (invoice: ParsedInvoice) => ValidationIssue[];
}

export interface ScoreBreakdown {
  totalIssues: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  criticalDeduction: number;
  warningDeduction: number;
  infoDeduction: number;
  totalDeduction: number;
}

/**
 * A withheld issue, as shown to an unpaid visitor. Carries only enough to prove
 * the check is real — the category and what failed. Everything actionable
 * (description, expected/found values, howToFix, impact) stays behind payment.
 */
export interface LockedIssueSummary {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  /** Present when this came from the batch flow's full-fidelity internal
   * result — used to bucket the category/root-cause title before unlock.
   * Absent (and never sent) on the single-check free preview. */
  ruleId?: string;
}

/**
 * The #1 issue, named but not explained. The visitor is told only the
 * category and severity of the single most serious problem — enough to
 * prove the check is real — but not `title` (which already names the exact
 * defect, e.g. "HSN Code Missing — Line 1"), the description, location, what
 * the invoice currently says (`found`), what it should say (`expected`,
 * `difference`), the GST law reference, or how to correct it (`howToFix`).
 * All of that is the paid remedy. A clean invoice has no revealed issue at all.
 *
 * These fields are stripped server-side, not merely hidden in the UI — the
 * withheld values never reach the browser.
 */
export type RevealedIssue = Pick<ValidationIssue, 'id' | 'ruleId' | 'severity' | 'category'>;

/**
 * Free preview payload. One issue is revealed so the visitor can verify the tool
 * found something real; the remainder are named but locked.
 */
export interface PreviewResult {
  healthScore: number;
  riskLevel: 'low' | 'medium' | 'high';
  scoreBreakdown: ScoreBreakdown;
  processingTimeMs: number;
  timestamp: string;
  revealedIssue: RevealedIssue | null;
  lockedIssues: LockedIssueSummary[];
  passedCount: number;
  totalCheckCount: number;
}

/**
 * One invoice's outcome inside a bulk run. Issues are named but not explained,
 * matching the single-invoice free tier: knowing WHICH of 200 invoices will be
 * rejected is the free value; the fixes stay paid. Keeping both surfaces at the
 * same depth also closes the obvious hole of bulk-uploading a single invoice to
 * get for free what /check charges for.
 */
export interface BulkInvoiceResult {
  invoiceNumber: string;
  invoiceDate: string;
  buyerGSTIN: string;
  invoiceTotalAmount: number;
  healthScore: number;
  riskLevel: 'low' | 'medium' | 'high';
  criticalCount: number;
  warningCount: number;
  issues: LockedIssueSummary[];
  /**
   * The original parsed invoice (line items, GSTINs, tax split) — present
   * only once a batch is unlocked, so a Tally Prime voucher XML can be
   * built client-side. Absent from the free response: the guest's own
   * upload data isn't sensitive, but handing it back pre-unlock would let
   * anyone build the paid Tally export for free.
   */
  invoiceData?: ParsedInvoice;
}

/**
 * A defect that repeats across invoices because its source is upstream —
 * a wrong GSTIN in a customer master, or a template setting — rather than a
 * one-off data entry mistake.
 *
 * Suggested by a practitioner reviewing the exception report: "these stem from
 * master data mismatches". Twelve invoices carrying the same wrong tax head for
 * the same buyer is one problem and one fix, not twelve of each, and reporting
 * it as twelve is the wrong output.
 */
export interface BulkRootCause {
  id: string;
  /** The rule that produced this defect — used to bucket `issueTitle` into
   * a broad compliance-risk category in the free response, the same way
   * single-issue previews are bucketed. Never shown directly pre-unlock. */
  ruleId: string;
  /**
   * counterparty — every affected invoice is to the same buyer GSTIN.
   * systemic    — spread across several buyers, so it looks like a template
   *               or configuration setting rather than one bad record.
   */
  scope: 'counterparty' | 'systemic';
  /** The buyer GSTIN for counterparty scope; empty for systemic. */
  key: string;
  /** Issue title with any "— Line N" suffix removed. */
  issueTitle: string;
  category: string;
  severity: 'critical' | 'warning' | 'info';
  invoiceCount: number;
  invoiceNumbers: string[];
  amountAffected: number;
  hint: string;
}

export interface BulkCheckResult {
  totalInvoices: number;
  cleanInvoices: number;
  invoicesWithCritical: number;
  totalIssues: number;
  /** Combined value of invoices carrying at least one critical issue. */
  amountAtRisk: number;
  results: BulkInvoiceResult[];
  /** Repeating defects traced to a shared upstream source, worst first. */
  rootCauses: BulkRootCause[];
  rowErrors: { row: number; message: string }[];
  /** Invoices beyond the per-batch cap, not validated. */
  droppedForLimit: number;
  limit: number;
}

export const VALID_GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40] as const;

/**
 * Rates that exist only for particular supplies. `hsn` lists the HSN/SAC
 * prefixes they belong to; null means the rate depends on the buyer, not the item.
 */
export const SPECIAL_GST_RATES: Record<string, { use: string; hsn: string[] | null }> = {
  // Notifications 40/2017-CT(Rate) and 41/2017-IT(Rate)
  '0.1': { use: 'goods sold to a registered exporter', hsn: null },
  // Notification 11/2017-CT(Rate) as amended by 3/2019, after the one-third land deduction
  '1': { use: 'affordable homes', hsn: ['9954'] },
  // Diamonds, diamond job work, and affordable homes before the land deduction
  '1.5': { use: 'diamonds, diamond job work and affordable homes', hsn: ['71', '9988', '9954'] },
  // Notification 2/2022-CT(Rate), without input tax credit
  '6': { use: 'bricks and roofing tiles sold without input tax credit', hsn: ['6815', '6901', '6904', '6905'] },
  // Other homes before the land deduction
  '7.5': { use: 'residential construction', hsn: ['9954'] },
};

/** GST 2.0: 40% begins, 12% and 28% go for almost everything (56th GST Council). */
export const GST_2_START = '2025-09-22';
/** 28% survived for tobacco products until this date (Notification 19/2025-CT(Rate)). */
export const GST_28_END = '2026-02-01';
export const VALID_STATE_CODES = [
  '01', '02', '03', '04', '05', '06', '07', '08', '09', '10',
  '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
  '21', '22', '23', '24', '25', '26', '27', '28', '29', '30',
  '31', '32', '33', '34', '35', '36', '37', '38', '97'
] as const;

// Supabase rows read by the dashboard and settings pages (only the columns they use).
export interface CheckRecord {
  id: string;
  created_at: string;
  invoice_number: string | null;
  supplier_gstin: string | null;
  invoice_total_amount: number | null;
  health_score: number | null;
  risk_level: string | null;
  issues_count?: number | null;
  line_items?: unknown;
  validation_result?: { issuesFound?: unknown[] } | null;
}

export interface UserProfile {
  full_name: string | null;
  phone: string | null;
  business_name: string | null;
  business_gstin: string | null;
  credits_remaining: number | null;
  credits_used: number | null;
  current_plan: string | null;
  credits_expire_at: string | null;
}

export interface CreditTransaction {
  id: string;
  created_at: string;
  description: string | null;
  transaction_type: string;
  credits_used: number | null;
  credits_added: number | null;
  credits_balance: number | null;
}
