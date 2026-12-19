import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { processInvoiceCheck } from '@/lib/services/checkProcessingService';
import { fulfilSupplierReport } from '@/lib/services/supplierReportDelivery';

export async function POST(request: NextRequest) {
    try {
        const body = await request.text();
        const signature = request.headers.get('x-razorpay-signature');

        if (!signature) {
            return NextResponse.json({ error: 'Missing signature' }, { status: 400 });
        }

        // ── Verify Razorpay Signature ────────────────────────────────
        const expectedSignature = crypto
            .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
            .update(body)
            .digest('hex');

        if (signature !== expectedSignature) {
            console.error('❌ Invalid webhook signature');
            return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
        }

        const event = JSON.parse(body);
        console.log('✅ Webhook received:', event.event);

        if (event.event === 'payment.captured') {
            const payment = event.payload.payment.entity;

            // ── IDEMPOTENCY CHECK ────────────────────────────────────
            // Razorpay retries failed webhooks. Guard against processing the
            // same payment twice (would add duplicate credits / re-run validation).
            const { data: existing } = await supabaseAdmin
                .from('payments')
                .select('id, status, payment_type')
                .eq('razorpay_payment_id', payment.id)
                .eq('status', 'captured')
                .maybeSingle();

            if (existing) {
                console.log(`⚠️ Payment ${payment.id} already processed (idempotency). Skipping.`);
                return NextResponse.json({ success: true, skipped: true });
            }
            // ────────────────────────────────────────────────────────

            // A row the product route already marked 'completed' (supplier
            // report, MSME certificate) must not be put back to 'captured':
            // 'completed' is what stops one payment being redeemed twice.
            const { data: delivered } = await supabaseAdmin
                .from('payments')
                .select('id')
                .eq('razorpay_order_id', payment.order_id)
                .eq('status', 'completed')
                .maybeSingle();
            if (delivered) {
                return NextResponse.json({ success: true, skipped: true });
            }

            // Update payment record
            const { data: paymentRecord } = await supabaseAdmin
                .from('payments')
                .update({
                    razorpay_payment_id: payment.id,
                    status: 'captured',
                    payment_method: payment.method,
                    captured_at: new Date().toISOString(), // was: completed_at (wrong column)
                })
                .eq('razorpay_order_id', payment.order_id)
                .select()
                .single();

            if (!paymentRecord) {
                console.error('❌ Payment record not found for order:', payment.order_id);
                return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
            }

            console.log(`✅ Payment captured: ${paymentRecord.payment_type}`);

            // If package purchase, add credits to user
            if (paymentRecord.payment_type === 'package_purchase' && paymentRecord.user_id) {
                await handlePackagePurchase(paymentRecord);
            }

            // If quick check, trigger processing
            if (paymentRecord.payment_type === 'quick_check') {
                await handleQuickCheck(paymentRecord);
            }

            // Supplier report: deliver by email from here, so a buyer whose
            // browser never returns from Razorpay (common with UPI on phones)
            // still gets what they paid for. Failures are logged, not thrown:
            // a 500 makes Razorpay retry, and the next retry is skipped as
            // already captured anyway.
            if (paymentRecord.payment_type === 'supplier_report') {
                try {
                    const r = await fulfilSupplierReport(payment.order_id, payment.id);
                    if (!r.ok) console.error('[webhook] supplier report not fulfilled:', r.error);
                } catch (err) {
                    console.error('[webhook] supplier report fulfilment threw:', err);
                }
            }
        }

        return NextResponse.json({ success: true });

    } catch (error) {
        console.error('❌ Webhook error:', error);
        return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
    }
}

// Columns of the `payments` row that the handlers below read.
interface CapturedPaymentRecord {
    id: string;
    user_id: string | null;
    package_type: string | null;
    credits_included: number;
    razorpay_payment_id: string;
}

async function handlePackagePurchase(paymentRecord: CapturedPaymentRecord) {
    const { data: user } = await supabaseAdmin
        .from('users')
        .select('credits_remaining, total_credits_purchased')
        .eq('id', paymentRecord.user_id)
        .single();

    if (!user) {
        console.error('❌ User not found:', paymentRecord.user_id);
        return;
    }

    const newBalance = user.credits_remaining + paymentRecord.credits_included;

    await supabaseAdmin
        .from('users')
        .update({
            credits_remaining: newBalance,
            total_credits_purchased: user.total_credits_purchased + paymentRecord.credits_included,
            current_plan: paymentRecord.package_type,
            plan_purchased_at: new Date().toISOString(),
            credits_expire_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(), // 90 days
        })
        .eq('id', paymentRecord.user_id);

    // Log credit transaction
    await supabaseAdmin
        .from('credit_transactions')
        .insert({
            user_id: paymentRecord.user_id,
            transaction_type: 'purchase',
            credits_added: paymentRecord.credits_included,
            credits_balance: newBalance,
            payment_id: paymentRecord.id,
            description: `Purchased ${paymentRecord.package_type}`,
        });

    console.log(`✅ Added ${paymentRecord.credits_included} credits to user ${paymentRecord.user_id}`);
}

async function handleQuickCheck(paymentRecord: CapturedPaymentRecord) {
    // Get the check associated with this payment
    const { data: check } = await supabaseAdmin
        .from('checks')
        .select('id')
        .eq('payment_id', paymentRecord.id)
        .single();

    if (!check) {
        console.error('❌ Check not found for payment:', paymentRecord.id);
        return;
    }

    console.log(`✅ Triggering validation for check ${check.id}`);

    try {
        // Call shared processing service directly
        // This will run validation, send email, etc.
        await processInvoiceCheck(
            check.id,
            paymentRecord.id,
            paymentRecord.razorpay_payment_id,
            // We don't have the signature here readily available in paymentRecord unless stored
            // typically webhooks are trustable locally if signature verified at entry
            // The service handles optional signature
            undefined
        );
        console.log('✅ Check processed successfully via webhook');

    } catch (error) {
        console.error('❌ Failed to process check via webhook:', error);
    }
}
