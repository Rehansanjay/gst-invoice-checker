/**
 * lib/pricing.ts
 * ─────────────────────────────────────────────────────────────────────
 * The single-check price, shared by the order-creation route and every
 * place in the UI that states it.
 *
 * Previously ₹99 was hardcoded independently in `/api/quick-check` (the
 * route that actually creates the Razorpay order) and restated as copy in
 * about a dozen components and pages, with no shared source. Lowering the
 * price meant finding every string by hand, and nothing would have caught
 * a missed one — the same class of silent-drift bug `tests/pricing-consistency.ts`
 * was written to catch for the credit packs. This constant, plus that
 * test's new assertion, closes the single-check side of the same gap.
 *
 * The liability cap in ReportViewer, emailService and reportBuilder says
 * "the amount you paid", matching section 8 of the terms. It said ₹99,
 * labelled "(amount paid)", long after the price became ₹49.
 */

export const SINGLE_CHECK_PRICE_RUPEES = 49;
export const SINGLE_CHECK_PRICE_PAISE = SINGLE_CHECK_PRICE_RUPEES * 100;

/**
 * Unlocking a guest's free `/bulk` batch result: full per-invoice issue
 * titles and fixes, plus a CSV export. A separate one-off price from the
 * single-check and credit-pack ladders — a batch is worth more than one
 * check but this isn't a subscription credit pack, so it doesn't belong on
 * the pack ladder tests/pricing-consistency.ts guards.
 */
export const BULK_UNLOCK_PRICE_RUPEES = 299;
export const BULK_UNLOCK_PRICE_PAISE = BULK_UNLOCK_PRICE_RUPEES * 100;

/**
 * The supplier filing report sold from the free GSTIN box (Dec 2026): live
 * registration status plus the supplier's GSTR-1 / GSTR-3B filing record, for
 * a visitor who has only a GSTIN, not a whole invoice. Same price as a single
 * check while price-by-stake is being tested.
 */
export const SUPPLIER_REPORT_PRICE_RUPEES = 49;
export const SUPPLIER_REPORT_PRICE_PAISE = SUPPLIER_REPORT_PRICE_RUPEES * 100;
