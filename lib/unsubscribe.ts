import crypto from 'crypto';
import { linkSigningSecret } from '@/lib/reportLink';

/**
 * lib/unsubscribe.ts
 * ─────────────────────────────────────────────────────────────────────
 * One-click unsubscribe links for the filing-deadline reminders.
 *
 * The token is an HMAC of the address, so a link only ever unsubscribes the
 * person it was sent to — without it, anyone could unsubscribe an arbitrary
 * address by editing the query string.
 */

// Shared with lib/reportLink so both sign with the same key and fallback.
const secret = linkSigningSecret;

export function unsubscribeToken(email: string): string {
    return crypto
        .createHmac('sha256', secret())
        .update(email.trim().toLowerCase())
        .digest('hex')
        .slice(0, 32);
}

export function verifyUnsubscribeToken(email: string, token: string): boolean {
    try {
        const expected = unsubscribeToken(email);
        const a = Buffer.from(expected);
        const b = Buffer.from(token);
        // Constant-time compare; timingSafeEqual throws on length mismatch.
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
        return false;
    }
}

export function unsubscribeUrl(email: string, appUrl: string): string {
    const e = encodeURIComponent(email.trim().toLowerCase());
    return `${appUrl}/unsubscribe?email=${e}&token=${unsubscribeToken(email)}`;
}
