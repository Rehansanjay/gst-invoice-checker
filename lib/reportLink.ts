import crypto from 'crypto';

/**
 * lib/reportLink.ts
 * ─────────────────────────────────────────────────────────────────────
 * Signed links for guests who have no account.
 *
 * A guest who pays has nothing to log in with, so the report email has to
 * carry its own proof of access. The token is an HMAC of the check id, so a
 * link only opens the check it was issued for: editing the id in the URL
 * produces a token that no longer matches.
 *
 * Two purposes, kept apart by a prefix in the signed string, so a link that
 * can resume an unpaid check can never be replayed to open a paid report.
 *
 *   report  — the full paid report (/report/[id]?t=…)
 *   resume  — reload an unpaid check to finish paying (/check?resume=…&t=…)
 */

export type ReportLinkPurpose = 'report' | 'resume';

function secret(): string {
    // Same server secrets lib/unsubscribe.ts already relies on, so no new
    // environment variable is needed on Vercel.
    const s = process.env.INTERNAL_API_SECRET || process.env.CRON_SECRET;
    if (!s) throw new Error('No INTERNAL_API_SECRET or CRON_SECRET set for report links');
    return s;
}

export function reportToken(checkId: string, purpose: ReportLinkPurpose = 'report'): string {
    return crypto
        .createHmac('sha256', secret())
        .update(`${purpose}:${checkId.trim().toLowerCase()}`)
        .digest('hex')
        .slice(0, 32);
}

export function verifyReportToken(checkId: string, token: string, purpose: ReportLinkPurpose = 'report'): boolean {
    try {
        const a = Buffer.from(reportToken(checkId, purpose));
        const b = Buffer.from(token);
        // Constant-time compare; timingSafeEqual throws on length mismatch.
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
        return false;
    }
}

export function reportUrl(checkId: string, appUrl: string): string {
    return `${appUrl}/report/${checkId}?t=${reportToken(checkId, 'report')}`;
}

export function resumeUrl(checkId: string, appUrl: string, utmSource?: string): string {
    const utm = utmSource ? `&utm_source=${encodeURIComponent(utmSource)}` : '';
    return `${appUrl}/check?resume=${checkId}&t=${reportToken(checkId, 'resume')}${utm}`;
}
