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

/**
 * The key that signs guest links (report, resume, unsubscribe).
 *
 * Production had neither INTERNAL_API_SECRET nor CRON_SECRET set, so every
 * signer threw: the free check 500'd once it started minting share links
 * (#82), and the paid-report email would have failed at its first line
 * (#80). SUPABASE_SERVICE_ROLE_KEY is always present where a link can be
 * minted, because nothing gets saved without it, so the fallback is a key
 * derived from it. The HMAC is one-way: a link never reveals the service key.
 */
export function linkSigningSecret(): string {
    // An explicit key wins, for anyone who wants to manage one on purpose.
    if (process.env.LINK_SIGNING_SECRET) return process.env.LINK_SIGNING_SECRET;
    // Then the service key, ahead of CRON_SECRET and INTERNAL_API_SECRET.
    // Those two have their own jobs: CRON_SECRET is what Vercel sends to
    // authorise the daily crons, and production must set it for any of them
    // to run. If it also signed links, setting it would silently rotate the
    // key and break every report, resume and unsubscribe link already sent.
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (service) return crypto.createHmac('sha256', service).update('invoicecheck:guest-link-signing:v1').digest('hex');
    // Local development has no service key; tests set INTERNAL_API_SECRET.
    const local = process.env.INTERNAL_API_SECRET || process.env.CRON_SECRET;
    if (local) return local;
    throw new Error('No LINK_SIGNING_SECRET, SUPABASE_SERVICE_ROLE_KEY, INTERNAL_API_SECRET or CRON_SECRET set for signed links');
}

const secret = linkSigningSecret;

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
