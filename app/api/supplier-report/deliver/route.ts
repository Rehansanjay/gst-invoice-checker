import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyPaymentSignature } from '@/lib/razorpaySignature';
import { checkRateLimit } from '@/lib/rateLimit';
import { fulfilSupplierReport } from '@/lib/services/supplierReportDelivery';

/**
 * The buyer's browser, back from Razorpay with a signed response. Verifies the
 * signature and returns the report to show. Fulfilment (GSTIN from the order
 * notes, one email per payment) lives in lib/services/supplierReportDelivery,
 * shared with the webhook. A payment the webhook already fulfilled still gets
 * its report shown here: the valid signature proves this buyer paid for it.
 */

const schema = z.object({
    razorpayOrderId: z.string().min(4).max(64),
    razorpayPaymentId: z.string().min(4).max(64),
    razorpaySignature: z.string().min(16).max(256),
});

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

        const result = await fulfilSupplierReport(razorpayOrderId, razorpayPaymentId, razorpaySignature);
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({ success: true, report: result.report, emailed: result.emailed });
    } catch (error) {
        console.error('Supplier report delivery error:', error);
        return NextResponse.json({ error: 'Something went wrong. If you were charged, reply to our email and we will sort it out.' }, { status: 500 });
    }
}
