import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import Razorpay from 'razorpay';
import { Resend } from 'resend';
import { verifyPaymentSignature } from '@/lib/razorpaySignature';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { checkRateLimit } from '@/lib/rateLimit';
import { readGstin } from '@/lib/gstin';
import { buildSupplierReport, fetchSupplierRecord, type SupplierReport } from '@/lib/services/supplierReport';

/**
 * Verifies the payment, reads the supplier's GST record live, returns the
 * report and emails a copy.
 *
 * The GSTIN comes from the Razorpay order's notes (set server-side at order
 * time), never from this request, so one payment buys the report it was for.
 * A payment row marked 'completed' is refused, so a signature is redeemed
 * once. If the GST record cannot be read, nothing is marked completed and the
 * buyer is told their payment has not been used.
 */

const schema = z.object({
    razorpayOrderId: z.string().min(4).max(64),
    razorpayPaymentId: z.string().min(4).max(64),
    razorpaySignature: z.string().min(16).max(256),
});

function esc(s: string | null | undefined): string {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function reportEmailHtml(r: SupplierReport): string {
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

export async function POST(request: NextRequest) {
    try {
        const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
            || request.headers.get('x-real-ip')
            || 'unknown';
        const rl = checkRateLimit(ip, '/api/supplier-report/deliver', { limit: 10, windowMs: 60 * 60 * 1000 });
        if (!rl.allowed) return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });

        const parsed = schema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
        const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = parsed.data;

        const sig = verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature, process.env.RAZORPAY_KEY_SECRET);
        if (!sig.valid) {
            return sig.reason === 'NO_SECRET'
                ? NextResponse.json({ error: 'Payment verification unavailable.' }, { status: 503 })
                : NextResponse.json({ error: 'Payment could not be verified.' }, { status: 400 });
        }

        const { data: paymentRow } = await supabaseAdmin
            .from('payments')
            .select('status, customer_email')
            .eq('razorpay_order_id', razorpayOrderId)
            .maybeSingle();
        if (paymentRow?.status === 'completed') {
            return NextResponse.json({ error: 'This payment has already been used. Check your inbox for the report.' }, { status: 409 });
        }

        // The GSTIN this payment bought, from the order itself.
        const razorpay = new Razorpay({ key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID!, key_secret: process.env.RAZORPAY_KEY_SECRET! });
        const order = await razorpay.orders.fetch(razorpayOrderId);
        const notes = (order?.notes ?? {}) as Record<string, string>;
        const reading = readGstin(String(notes.gstin ?? ''));
        if (notes.product !== 'supplier_report' || !reading.valid) {
            return NextResponse.json({ error: 'This payment is not for a supplier report.' }, { status: 400 });
        }

        const raw = await fetchSupplierRecord(reading.normalised);
        if (!raw) {
            console.error('[supplier-report] paid, but GST record unavailable', { order: razorpayOrderId });
            return NextResponse.json(
                { error: 'Your payment went through, but the GST record could not be read just now. Your payment has not been used: try again in a minute, or reply to our email and we will send the report or refund you.' },
                { status: 502 }
            );
        }
        const report = buildSupplierReport(raw);

        const email = paymentRow?.customer_email ? String(paymentRow.customer_email) : null;
        if (email && process.env.RESEND_API_KEY) {
            try {
                await new Resend(process.env.RESEND_API_KEY).emails.send({
                    from: 'InvoiceCheck.in <noreply@invoicecheck.in>',
                    replyTo: 'mailtoinvoicecheck@gmail.com',
                    to: email,
                    subject: `Supplier filing report: ${report.legalName ?? report.gstin}`,
                    html: reportEmailHtml(report),
                });
            } catch (err) {
                // The report is on screen already; a failed copy must not undo the sale.
                console.error('[supplier-report] email failed:', err);
            }
        }

        const { error: updateError } = await supabaseAdmin
            .from('payments')
            .update({
                status: 'completed',
                razorpay_payment_id: razorpayPaymentId,
                razorpay_signature: razorpaySignature,
                captured_at: new Date().toISOString(),
            })
            .eq('razorpay_order_id', razorpayOrderId);
        if (updateError) console.error('[supplier-report] payment row update failed:', updateError.message);

        return NextResponse.json({ success: true, report, emailed: !!email });
    } catch (error) {
        console.error('Supplier report delivery error:', error);
        return NextResponse.json({ error: 'Something went wrong. If you were charged, reply to our email and we will sort it out.' }, { status: 500 });
    }
}
