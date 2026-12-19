import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import Razorpay from 'razorpay';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { checkRateLimit } from '@/lib/rateLimit';
import { readGstin } from '@/lib/gstin';
import { SUPPLIER_REPORT_PRICE_PAISE, SUPPLIER_REPORT_PRICE_RUPEES } from '@/lib/pricing';

/**
 * Creates the order for the supplier filing report (lib/services/supplierReport).
 *
 * Anonymous, like /api/quick-check: an email is the only identifier delivery
 * needs. The GSTIN is written into the Razorpay order's notes, and
 * /api/supplier-report/deliver reads it back from Razorpay, so the report a
 * payment buys is fixed here and cannot be swapped by the client afterwards.
 */

const schema = z.object({
    gstin: z.string().trim().min(15).max(20),
    email: z.string().trim().email('Enter an email address so the report can reach you.').max(200),
    isOwnerTest: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
    try {
        const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
            || request.headers.get('x-real-ip')
            || 'unknown';
        const rl = checkRateLimit(ip, '/api/supplier-report/order', { limit: 5, windowMs: 60 * 60 * 1000 });
        if (!rl.allowed) {
            return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
        }

        const parsed = schema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) {
            const emailIssue = parsed.error.issues.find((i) => i.path[0] === 'email');
            return NextResponse.json({ error: emailIssue?.message ?? 'Invalid request.' }, { status: 400 });
        }
        const reading = readGstin(parsed.data.gstin);
        if (!reading.valid) {
            return NextResponse.json({ error: 'That GSTIN is not valid.' }, { status: 400 });
        }
        const email = parsed.data.email.toLowerCase();

        const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
        const keySecret = process.env.RAZORPAY_KEY_SECRET;
        if (!keyId || !keySecret) {
            console.error('Razorpay credentials missing for supplier report order');
            return NextResponse.json({ error: 'Payment is not available right now. Please try again later.' }, { status: 503 });
        }
        if (!process.env.GSTIN_API_KEY) {
            // Never take money for a report we cannot produce.
            return NextResponse.json({ error: 'The supplier report is not available right now.' }, { status: 503 });
        }

        const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
        let order;
        try {
            order = await razorpay.orders.create({
                amount: SUPPLIER_REPORT_PRICE_PAISE,
                currency: 'INR',
                receipt: `sup_${String(Date.now()).slice(-10)}`,
                notes: { product: 'supplier_report', gstin: reading.normalised },
            });
        } catch (rzpError: unknown) {
            const e = rzpError as { statusCode?: number; error?: { code?: string; description?: string } };
            console.error('Razorpay order creation failed (supplier report):', {
                statusCode: e?.statusCode, code: e?.error?.code, description: e?.error?.description,
            });
            return NextResponse.json(
                { error: 'Could not reach the payment gateway. Please try again shortly.', reason: e?.error?.description ?? null },
                { status: 502 }
            );
        }

        const { error: insertError } = await supabaseAdmin.from('payments').insert({
            razorpay_order_id: order.id,
            amount: SUPPLIER_REPORT_PRICE_RUPEES,
            payment_type: 'supplier_report',
            package_type: 'single',
            customer_email: email,
            status: 'created',
            // No gstin column on payments; it lives in the order notes. This
            // marks owner tests so revenue queries can exclude them.
            coupon_code: parsed.data.isOwnerTest ? 'owner_test' : null,
        });
        // Non-fatal: the signature and the order notes are what deliver relies on.
        if (insertError) console.error('Supplier report payment row insert failed:', insertError.message);

        return NextResponse.json({
            orderId: order.id,
            amount: SUPPLIER_REPORT_PRICE_RUPEES,
            razorpayKeyId: keyId,
        });
    } catch (error) {
        console.error('Supplier report order error:', error);
        return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
    }
}
