/**
 * lib/services/supplierReportDelivery.ts
 * ─────────────────────────────────────────────────────────────────────
 * Fulfils a paid supplier filing report. Called from two places:
 *
 *  - /api/supplier-report/deliver, when the buyer's browser comes back from
 *    Razorpay with a signed response (shows the report on screen);
 *  - /api/webhook on payment.captured, so the report is emailed even when
 *    the browser never comes back. On 19 Dec 2026 the owner's own phone test
 *    paid by UPI and the page never called deliver: payment captured, no
 *    report. A customer would have paid for nothing.
 *
 * Exactly one email per payment, whichever arrives first: the payment row is
 * claimed by flipping it to 'completed' in one conditional update, and only
 * the caller that wins the claim sends the email. The other still gets the
 * report to show, re-read from the GST record.
 */

import Razorpay from 'razorpay';
import { Resend } from 'resend';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { readGstin } from '@/lib/gstin';
import { buildSupplierReport, fetchSupplierRecord, type SupplierReport } from '@/lib/services/supplierReport';

export type FulfilResult =
    | { ok: true; report: SupplierReport; emailed: boolean }
    | { ok: false; status: number; error: string };

function esc(s: string | null | undefined): string {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function reportEmailHtml(r: SupplierReport): string {
    const bad = r.verdict !== 'regular';
    const accent = bad ? '#C44B3F' : '#2F7D4F';
    const rows = r.filings.map((f) => `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #E8E0D8;">${esc(f.form)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #E8E0D8;">${esc(f.period)} ${esc(f.financialYear)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #E8E0D8;">${esc(f.status)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #E8E0D8;">${esc(f.filedOn ?? '—')}</td></tr>`).join('');
    return `<!DOCTYPE html><html><body style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#281E15;max-width:640px;margin:0 auto;padding:24px;line-height:1.55;">
  <p style="margin:0 0 4px;color:#9E8A78;font-size:13px;">Supplier filing report · InvoiceCheck.in</p>
  <h1 style="margin:0 0 4px;font-size:20px;">${esc(r.legalName ?? r.gstin)}</h1>
  <p style="margin:0 0 20px;color:#52402F;">GSTIN ${esc(r.gstin)}${r.tradeName ? ` · trades as ${esc(r.tradeName)}` : ''}</p>
  <div style="border-left:4px solid ${accent};background:#F5F0EA;padding:14px 18px;border-radius:8px;margin-bottom:20px;">
    <p style="margin:0 0 6px;font-weight:700;color:${accent};">${esc(r.verdictTitle)}</p>
    <p style="margin:0;color:#52402F;">${esc(r.verdictDetail)}</p>
  </div>
  <p style="margin:0 0 4px;"><strong>Status:</strong> ${esc(r.status)}</p>
  <p style="margin:0 0 4px;"><strong>Registered:</strong> ${esc(r.registrationDate ?? '—')}${r.cancellationDate ? ` · <strong>Cancelled:</strong> ${esc(r.cancellationDate)}` : ''}</p>
  <p style="margin:0 0 16px;"><strong>Taxpayer type:</strong> ${esc(r.taxpayerType ?? '—')}</p>
  ${rows ? `<table style="border-collapse:collapse;width:100%;font-size:14px;"><thead><tr style="text-align:left;color:#9E8A78;">
    <th style="padding:6px 8px;">Return</th><th style="padding:6px 8px;">Period</th><th style="padding:6px 8px;">Status</th><th style="padding:6px 8px;">Filed on</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No returns on record.</p>'}
  <p style="font-size:12px;color:#9E8A78;margin-top:24px;">Read from GST records${r.portalReadOn ? ` as of ${esc(r.portalReadOn)}` : ''}. General information, not tax advice. Confirm on <a href="https://services.gst.gov.in/services/searchtp" style="color:#9E8A78;">the GST portal</a> or with your CA. Questions or a refund: reply to this email.</p>
</body></html>`;
}


export async function fulfilSupplierReport(orderId: string, paymentId: string, signature?: string): Promise<FulfilResult> {
    const razorpay = new Razorpay({ key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID!, key_secret: process.env.RAZORPAY_KEY_SECRET! });
    const order = await razorpay.orders.fetch(orderId);
    const notes = (order?.notes ?? {}) as Record<string, string>;
    const reading = readGstin(String(notes.gstin ?? ''));
    if (notes.product !== 'supplier_report' || !reading.valid) {
        return { ok: false, status: 400, error: 'This payment is not for a supplier report.' };
    }

    const raw = await fetchSupplierRecord(reading.normalised);
    if (!raw) {
        console.error('[supplier-report] paid, but GST record unavailable', { order: orderId });
        return {
            ok: false,
            status: 502,
            error: 'Your payment went through, but the GST record could not be read just now. Your payment has not been used: try again in a minute, or reply to our email and we will send the report or refund you.',
        };
    }
    const report = buildSupplierReport(raw);

    // Claim: only the first caller flips the row to 'completed' and emails.
    const { data: claimed } = await supabaseAdmin
        .from('payments')
        .update({
            status: 'completed',
            razorpay_payment_id: paymentId,
            ...(signature ? { razorpay_signature: signature } : {}),
            captured_at: new Date().toISOString(),
        })
        .eq('razorpay_order_id', orderId)
        .neq('status', 'completed')
        .select('customer_email')
        .maybeSingle();

    let emailed = false;
    const email = claimed?.customer_email ? String(claimed.customer_email) : null;
    if (email && process.env.RESEND_API_KEY) {
        try {
            await new Resend(process.env.RESEND_API_KEY).emails.send({
                from: 'InvoiceCheck.in <noreply@invoicecheck.in>',
                replyTo: 'mailtoinvoicecheck@gmail.com',
                to: email,
                subject: `Supplier filing report: ${report.legalName ?? report.gstin}`,
                html: reportEmailHtml(report),
            });
            emailed = true;
        } catch (err) {
            console.error('[supplier-report] email failed:', err);
        }
    }
    console.log('[supplier-report] fulfilled', JSON.stringify({ order: orderId, claimed: !!claimed, emailed, verdict: report.verdict }));
    return { ok: true, report, emailed };
}
