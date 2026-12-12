import { resumeUrl } from '@/lib/reportLink';
import { unsubscribeUrl } from '@/lib/unsubscribe';
import { SINGLE_CHECK_PRICE_RUPEES } from '@/lib/pricing';

/**
 * lib/checkoutReminder.ts
 * ─────────────────────────────────────────────────────────────────────
 * Who gets an abandoned-checkout reminder, and what it says.
 *
 * Kept apart from the cron route so the selection rules can be tested
 * without a database: they are the part that decides whether someone gets
 * an email they did not want, or gets two.
 */

export interface AbandonedCheckout {
    paymentId: string;
    paymentCreatedAt: string;
    email: string;
    checkId: string;
    checkStatus: string | null;
    utmSource: string | null;
    invoiceNumber: string | null;
    invoiceTotal: number;
    issueCount: number;
    criticalCount: number;
}

/**
 * At most one reminder per address per run — the most recent abandoned
 * checkout — and none for:
 *   - owner test runs,
 *   - checks that were later paid for (status completed),
 *   - addresses that paid for anything after abandoning this one,
 *   - addresses that have unsubscribed.
 */
export function pickReminders(
    rows: AbandonedCheckout[],
    paidAfter: Map<string, string>,
    unsubscribed: Set<string>,
): AbandonedCheckout[] {
    const latestByEmail = new Map<string, AbandonedCheckout>();
    for (const row of rows) {
        const email = row.email.trim().toLowerCase();
        if (!email) continue;
        if (row.utmSource === 'owner_test') continue;
        if (row.checkStatus === 'completed') continue;
        if (unsubscribed.has(email)) continue;
        const lastPaid = paidAfter.get(email);
        if (lastPaid && lastPaid > row.paymentCreatedAt) continue;
        const seen = latestByEmail.get(email);
        if (!seen || row.paymentCreatedAt > seen.paymentCreatedAt) {
            latestByEmail.set(email, { ...row, email });
        }
    }
    return [...latestByEmail.values()];
}

const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

export function reminderSubject(row: AbandonedCheckout): string {
    if (row.criticalCount > 0) {
        return `Your invoice check found ${row.criticalCount} critical ${row.criticalCount === 1 ? 'issue' : 'issues'}`;
    }
    return 'Your invoice check is still waiting';
}

export function buildCheckoutReminderEmail(row: AbandonedCheckout, appUrl: string): string {
    // Tagged so a payment that comes back through the reminder can be told
    // apart from the original visit's source when reading checks.
    const link = resumeUrl(row.checkId, appUrl, 'checkout_reminder');
    const unsub = unsubscribeUrl(row.email, appUrl);
    const invoice = row.invoiceNumber ? ` ${escapeHtml(row.invoiceNumber)}` : '';
    const found = row.issueCount > 0
        ? `found <strong>${row.issueCount} ${row.issueCount === 1 ? 'issue' : 'issues'}</strong>${row.criticalCount > 0 ? `, ${row.criticalCount} of them critical` : ''}`
        : 'is ready';
    const worth = row.invoiceTotal > 0 ? ` on an invoice worth <strong>${inr(row.invoiceTotal)}</strong>` : '';

    return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,Segoe UI,Arial,sans-serif;line-height:1.6;color:#1e293b;max-width:600px;margin:0 auto;padding:24px;">
  <p>Hi,</p>
  <p>You checked invoice${invoice} on InvoiceCheck.in and started to unlock the full report, but the payment didn't go through.</p>
  <p>The check ${found}${worth}. The full report shows each one with the exact line, the GST rule behind it, and the corrected value.</p>
  <p style="text-align:center;margin:28px 0;">
    <a href="${link}" style="background:#6d28d9;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block;">
      Finish unlocking — ₹${SINGLE_CHECK_PRICE_RUPEES}
    </a>
  </p>
  <p style="font-size:14px;color:#475569;">The link reopens your invoice exactly as you entered it, so there's nothing to type again. Full refund within 48 hours if the report is wrong.</p>
  <p style="font-size:14px;color:#475569;">If something went wrong at the payment step, just reply to this email and tell me.</p>
  <p>Rehan<br><span style="color:#64748b;font-size:14px;">InvoiceCheck.in</span></p>
  <p style="font-size:12px;color:#94a3b8;margin-top:32px;">This is the only reminder you'll get about this check. <a href="${unsub}" style="color:#94a3b8;">Unsubscribe</a> from all InvoiceCheck emails.</p>
</body></html>`;
}
