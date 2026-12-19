import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkRateLimit } from '@/lib/rateLimit';
import { readGstin } from '@/lib/gstin';
import { getGstinStatus } from '@/lib/services/gstinStatusService';

/**
 * Free live GSTIN status for the homepage verifier: Active / Cancelled /
 * Suspended and the registered name. Filing detail is deliberately left to
 * the paid report.
 *
 * Cost control, since every live answer is a paid provider call:
 *  - only a GSTIN whose format AND checksum pass is ever looked up;
 *  - answers are cached for 7 days (gstin_lookups);
 *  - 20 lookups per IP per hour;
 *  - a daily cap on live calls (GSTIN_LIVE_DAILY_CAP, default 300).
 */

const schema = z.object({ gstin: z.string().trim().min(15).max(20) });

export async function POST(request: NextRequest) {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        || request.headers.get('x-real-ip')
        || 'unknown';
    const rl = checkRateLimit(ip, '/api/gstin-status', { limit: 20, windowMs: 60 * 60 * 1000 });
    if (!rl.allowed) {
        return NextResponse.json({ source: 'offline', reason: 'rate_limited' }, { status: 429 });
    }

    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });

    const reading = readGstin(parsed.data.gstin);
    if (!reading.valid) return NextResponse.json({ error: 'Invalid GSTIN.' }, { status: 400 });

    const r = await getGstinStatus(reading.normalised, { respectDailyCap: true });
    // Free tier: status and name only.
    return NextResponse.json({
        gstin: r.gstin,
        source: r.source,
        status: r.status,
        legalName: r.legalName,
        taxpayerType: r.taxpayerType,
    });
}
