/**
 * lib/pricing.ts
 * ─────────────────────────────────────────────────────────────────────
 * One source of truth for the single-check price.
 *
 * It needs one because it has already drifted in the worst possible way.
 * On 11 Dec 2026 the live site charged ₹49 while every file in this repo
 * said ₹99, and the ₹49 had never been committed to any branch — the
 * deployed build had been edited outside git. Worse, the build that
 * changed the gateway amount and the page copy did not change the row
 * written to `payments`, so the database recorded ₹99 against a ₹49
 * charge and overstated revenue by 2×.
 *
 * Two prices in two places is a bug waiting to happen; thirty-odd
 * hardcoded "₹99" strings across routes, components and marketing copy
 * is a guarantee. Everything that states or charges the price reads it
 * from here, and tests/single-check-price.ts fails the build if a new
 * hardcoded one appears.
 *
 * ── Why 499 ───────────────────────────────────────────────────────────
 * This number is a deliberate experiment, not a settled price.
 *
 *   ₹99  — the unlock was reached ~180 times over six months. Nobody paid.
 *   ₹49  — two checkouts ever opened, one paid (9 Dec 2026). First revenue.
 *
 * ₹49 cannot become a business: at the measured ~133 visitors and 2.9%
 * conversion it earns about ₹190 a month. But the people who pay are not
 * price-shopping a ₹49 tool — the December data splits cleanly. Checks
 * that come back high risk carry an average invoice value of ₹6,31,575;
 * low-risk ones average ₹39,762, and not one of them has ever paid. The
 * single sale found ₹1,74,600 of input tax credit at risk. ₹499 is 0.29%
 * of what was at stake on that invoice.
 *
 * So the test is whether the stake justifies the price, and it is cheap
 * to be wrong: if a month passes with no sale at ₹499, change the one
 * number below back to 99. The downside is a few forgone ₹49 sales; the
 * upside is the only path to a price that makes this worth running.
 */

/** What a single check's full report costs, in rupees. Change only this. */
export const QUICK_CHECK_PRICE_RUPEES = 499;

/** The same price in paisa, which is the only unit Razorpay accepts. */
export const QUICK_CHECK_PRICE_PAISA = QUICK_CHECK_PRICE_RUPEES * 100;

/** Rendered price, for copy and for Razorpay's checkout description. */
export const QUICK_CHECK_PRICE_LABEL = `₹${QUICK_CHECK_PRICE_RUPEES}`;

/**
 * Liability is capped at the amount actually paid, which is why it has to
 * be derived rather than written as a number in a disclaimer. The cap was
 * stated as "₹99" in the PDF footer, the emailed report, the on-screen
 * report and the terms — four places that would all have become false the
 * moment the price moved.
 */
export const MAX_LIABILITY_LABEL = QUICK_CHECK_PRICE_LABEL;
