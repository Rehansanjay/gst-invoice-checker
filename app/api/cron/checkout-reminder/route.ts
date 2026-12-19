import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { isSendableEmail } from '@/lib/emailHygiene';
import { fulfilSupplierReport } from '@/lib/services/supplierReportDelivery';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { unsubscribeUrl } from '@/lib/unsubscribe';
import {
    pickReminders,
    reminderSubject,
    buildCheckoutReminderEmail,
    type AbandonedCheckout,
} from '@/lib/checkoutReminder';

/**
 * Daily: one reminder to each person who opened the ₹49 checkout and left
 * without paying.
 *
 * Why it exists: of 12 checkouts opened at ₹49 before this, 10 were closed
 * without any payment attempt. Until the unlock panel started requiring an
 * email (11 Dec) there was no way to reach any of them again.
 *
 * Window: abandoned between 1 and 48 hours ago. Daily rather than hourly
 * because Vercel's Hobby plan only runs crons once a day, and a 48-hour
 * window means every abandonment is seen by exactly one run.
 *
 * Each payment row is claimed (checkout_reminder_sent_at set) before sending,
 * so overlapping runs cannot both email the same person.
 */

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://invoicecheck.in';
const REPLY_TO = process.env.LEAD_NOTIFY_EMAIL || 'mailtoinvoicecheck@gmail.com';

interface IssueLike { severity?: string }

export async function GET(request: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Safety net first: a supplier report paid for but never delivered (the
    // browser did not return and the webhook could not read the GST record)
    // is fulfilled here, at most once a day, instead of being forgotten.
    const fulfilled = await sweepUndeliveredSupplierReports();

    const now = Date.now();
    const from = new Date(now - 48 * 3600_000).toISOString();
    const to = new Date(now - 1 * 3600_000).toISOString();

    const { data: payments, error } = await supabaseAdmin
        .from('payments')
        .select('id, created_at, customer_email')
        .eq('payment_type', 'quick_check')
        .eq('status', 'created')
        .is('checkout_reminder_sent_at', null)
        .not('customer_email', 'is', null)
        .gte('created_at', from)
        .lte('created_at', to);

    if (error) {
        console.error('checkout-reminder: payments query failed:', error.message);
        return NextResponse.json({ error: 'query failed' }, { status: 500 });
    }
    if (!payments?.length) return NextResponse.json({ candidates: 0, sent: 0, supplierReportsDelivered: fulfilled });

    const { data: checks } = await supabaseAdmin
        .from('checks')
        .select('id, payment_id, status, utm_source, invoice_number, invoice_total_amount, issues_found')
        .in('payment_id', payments.map(p => p.id));
    const checkByPayment = new Map((checks ?? []).map(c => [c.payment_id as string, c]));

    const emails = [...new Set(payments.map(p => String(p.customer_email).trim().toLowerCase()))];

    // Anyone who paid for anything after abandoning — no nudge needed.
    const { data: paid } = await supabaseAdmin
        .from('payments')
        .select('customer_email, created_at')
        .eq('status', 'captured')
        .in('customer_email', emails);
    const paidAfter = new Map<string, string>();
    for (const p of paid ?? []) {
        const e = String(p.customer_email).toLowerCase();
        if (!paidAfter.has(e) || String(p.created_at) > paidAfter.get(e)!) paidAfter.set(e, String(p.created_at));
    }

    const { data: unsubs } = await supabaseAdmin
        .from('leads')
        .select('email')
        .not('unsubscribed_at', 'is', null)
        .in('email', emails);
    const unsubscribed = new Set((unsubs ?? []).map(u => String(u.email).toLowerCase()));

    const rows: AbandonedCheckout[] = payments.flatMap((p) => {
        const c = checkByPayment.get(p.id);
        if (!c) return [];
        // Placeholder and disposable addresses only bounce; see lib/emailHygiene.
        if (!isSendableEmail(String(p.customer_email))) return [];
        const issues: IssueLike[] = Array.isArray(c.issues_found) ? c.issues_found : [];
        return [{
            paymentId: p.id,
            paymentCreatedAt: String(p.created_at),
            email: String(p.customer_email),
            checkId: c.id,
            checkStatus: c.status,
            utmSource: c.utm_source,
            invoiceNumber: c.invoice_number,
            invoiceTotal: Number(c.invoice_total_amount) || 0,
            issueCount: issues.length,
            criticalCount: issues.filter(i => i.severity === 'critical').length,
        }];
    });

    const chosen = pickReminders(rows, paidAfter, unsubscribed);
    const chosenIds = new Set(chosen.map(r => r.paymentId));
    const resend = new Resend(process.env.RESEND_API_KEY!);
    let sent = 0;
    const errors: string[] = [];

    for (const row of chosen) {
        // Claim first. Every other abandoned checkout for the same address is
        // claimed too, so the address is never reminded about an older one.
        const sameAddress = rows
            .filter(r => r.email.trim().toLowerCase() === row.email)
            .map(r => r.paymentId);
        const { data: claimed } = await supabaseAdmin
            .from('payments')
            .update({ checkout_reminder_sent_at: new Date().toISOString() })
            .in('id', sameAddress)
            .is('checkout_reminder_sent_at', null)
            .select('id');
        if (!claimed?.some(c => c.id === row.paymentId)) continue;

        try {
            await resend.emails.send({
                from: 'Rehan at InvoiceCheck.in <noreply@invoicecheck.in>',
                to: row.email,
                replyTo: REPLY_TO,
                subject: reminderSubject(row),
                html: buildCheckoutReminderEmail(row, APP_URL),
                headers: { 'List-Unsubscribe': `<${unsubscribeUrl(row.email, APP_URL)}>` },
            });
            sent++;
        } catch (err) {
            // Left claimed on purpose: a second attempt tomorrow risks a
            // duplicate if the send actually succeeded, and one missed nudge
            // costs less than an annoyed buyer.
            errors.push(`${row.paymentId}: ${err instanceof Error ? err.message : 'unknown'}`);
        }
    }

    console.log(`checkout-reminder: ${payments.length} candidates, ${chosenIds.size} chosen, ${sent} sent`);
    return NextResponse.json({
        candidates: payments.length,
        chosen: chosenIds.size,
        sent,
        supplierReportsDelivered: fulfilled,
        errors: errors.length ? errors.slice(0, 10) : undefined,
    });
}

async function sweepUndeliveredSupplierReports(): Promise<number> {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const { data: stuck } = await supabaseAdmin
        .from('payments')
        .select('razorpay_order_id, razorpay_payment_id')
        .eq('payment_type', 'supplier_report')
        .eq('status', 'captured')
        .lt('created_at', tenMinutesAgo)
        .limit(20);
    let done = 0;
    for (const p of stuck ?? []) {
        if (!p.razorpay_order_id || !p.razorpay_payment_id) continue;
        try {
            const r = await fulfilSupplierReport(String(p.razorpay_order_id), String(p.razorpay_payment_id));
            if (r.ok) done++;
            else console.error('[checkout-reminder] supplier report still undelivered:', r.error);
        } catch (err) {
            console.error('[checkout-reminder] supplier report sweep failed:', err);
        }
    }
    if (done) console.log(`[checkout-reminder] delivered ${done} stuck supplier report(s)`);
    return done;
}
