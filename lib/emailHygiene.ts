/**
 * Which captured addresses are worth emailing at all.
 *
 * Signup and lead forms collect placeholders like testaccount@gmail.com and
 * alpha@gmail.com. The deadline reminder of 17 and 19 Dec 2026 went to ~20
 * addresses and ~4 bounced or were suppressed, a ~20% bounce rate. Email
 * providers start throttling or suspending a sender at about 4%, and the same
 * sender delivers the reports people pay for. Skipping obvious junk before
 * sending protects that.
 *
 * Deliberately conservative: it only rejects addresses that cannot be a real
 * customer. Resend itself suppresses an address after a hard bounce, which
 * covers real-looking addresses that turn out dead.
 */

const RESERVED_DOMAINS = /(^|\.)(example\.(com|org|net)|test|invalid|localhost|example)$/i;

/** Throwaway inbox services: never a customer we can reach twice. */
const DISPOSABLE_DOMAINS = new Set([
    'mailinator.com', 'sharklasers.com', 'guerrillamail.com', 'guerrillamail.info',
    'grr.la', 'yopmail.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org',
    'trashmail.com', 'getnada.com', 'dispostable.com', 'maildrop.cc', 'throwawaymail.com',
]);

/** Local parts people type to get past a form on a free webmail domain. */
const PLACEHOLDER_LOCAL = /^(test|testing|tester|testaccount|testuser|test\d*|demo|sample|fake|dummy|abc|abcd|abc123|asdf|asdfgh|qwerty|xyz|alpha|beta|user|admin|foo|bar|aaa+|none|na|no|noreply|null)$/i;
const FREE_WEBMAIL = new Set(['gmail.com', 'yahoo.com', 'yahoo.in', 'outlook.com', 'hotmail.com', 'rediffmail.com', 'icloud.com']);

export function isSendableEmail(raw: string | null | undefined): boolean {
    if (!raw) return false;
    const email = raw.trim().toLowerCase();
    const m = /^([^\s@]+)@([^\s@]+\.[^\s@]{2,})$/.exec(email);
    if (!m) return false;
    const [, local, domain] = m;
    if (RESERVED_DOMAINS.test(domain)) return false;
    if (DISPOSABLE_DOMAINS.has(domain)) return false;
    if (FREE_WEBMAIL.has(domain) && PLACEHOLDER_LOCAL.test(local)) return false;
    return true;
}
