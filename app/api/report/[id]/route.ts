import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { verifyReportToken } from '@/lib/reportLink';
import { checkRateLimit } from '@/lib/rateLimit';

/**
 * GET /api/report/[id]?t=…&purpose=report|resume
 *
 * Opens a check for someone holding a signed link (lib/reportLink.ts) rather
 * than a session. Guests who pay have no account, so before this the "View
 * full report" button in their email led to a blank form, and closing the
 * tab lost the report they had paid for.
 *
 *   purpose=report  → the paid report. Refused unless the check was paid for
 *                     and completed; a resume link cannot open it.
 *   purpose=resume  → only the invoice as entered, so an unpaid check can be
 *                     reloaded and finished. Never returns findings.
 */

const querySchema = z.object({
    id: z.string().uuid(),
    t: z.string().regex(/^[a-f0-9]{32}$/),
    purpose: z.enum(['report', 'resume']).default('report'),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        || request.headers.get('x-real-ip')
        || 'unknown';
    const rl = checkRateLimit(ip, '/api/report', { limit: 60, windowMs: 60 * 60 * 1000 });
    if (!rl.allowed) {
        return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
    }

    const { id } = await params;
    const sp = request.nextUrl.searchParams;
    const parsed = querySchema.safeParse({
        id,
        t: sp.get('t') ?? '',
        purpose: sp.get('purpose') ?? undefined,
    });
    // Same answer for a malformed link and a forged one, so the response
    // says nothing about which check ids exist.
    if (!parsed.success || !verifyReportToken(parsed.data.id, parsed.data.t, parsed.data.purpose)) {
        return NextResponse.json({ error: 'This link is not valid.' }, { status: 404 });
    }
    const { purpose } = parsed.data;

    const { data, error } = await supabaseAdmin
        .from('checks')
        .select('id, status, payment_status, invoice_number, validation_result, parsed_data')
        .eq('id', parsed.data.id)
        .single();

    if (error || !data) {
        return NextResponse.json({ error: 'This report could not be found.' }, { status: 404 });
    }

    if (purpose === 'resume') {
        if (!data.parsed_data) {
            return NextResponse.json({ error: 'This check can no longer be reloaded.' }, { status: 404 });
        }
        return NextResponse.json({ invoiceData: data.parsed_data });
    }

    const paid = data.payment_status === 'success' && data.status === 'completed';
    if (!paid || !data.validation_result) {
        return NextResponse.json({ error: 'This report is not available yet.' }, { status: 404 });
    }

    return NextResponse.json({
        invoiceNumber: data.invoice_number || 'Invoice',
        validationResult: data.validation_result,
        invoiceData: data.parsed_data ?? undefined,
    });
}
