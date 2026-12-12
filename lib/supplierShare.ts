/**
 * "Send this check to your supplier."
 *
 * When a buyer's free check finds problems, the supplier is the one who has
 * to fix them, and the one whose payment waits on the fix. The share link
 * re-opens the same free check on the supplier's phone (the signed resume
 * link from lib/reportLink), tagged so its visits and payments can be counted
 * apart from everything else.
 */

/** utm_source carried by every share link. Read back by CheckTool and by SQL. */
export const SUPPLIER_SHARE_SOURCE = 'supplier_share';

export interface ShareCounts {
    invoiceNumber?: string;
    issues: number;
    critical: number;
}

/**
 * The WhatsApp message, written as the buyer would send it. Plain and short:
 * the buyer can edit it before sending, and it must not read like an advert,
 * so it carries no price and no brand pitch, only what was found and the link.
 */
export function buildSupplierMessage({ invoiceNumber, issues, critical }: ShareCounts, url: string): string {
    const which = invoiceNumber?.trim() ? `invoice ${invoiceNumber.trim()}` : 'your invoice';
    const found = `${issues} ${issues === 1 ? 'issue' : 'issues'}`
        + (critical > 0 ? `, ${critical} of them critical` : '');
    return `Hi, I checked ${which} before paying it and the GST check flagged ${found}. `
        + `You can open the same check here: ${url}`;
}

/** wa.me with no number opens WhatsApp's contact picker with the text filled in. */
export function whatsappHref(text: string): string {
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Severity counts from the free preview: the revealed issue plus the locked ones. */
export function countIssues(
    revealed: { severity: string } | null | undefined,
    locked: ReadonlyArray<{ severity: string }> | null | undefined,
): { issues: number; critical: number } {
    const all = [...(revealed ? [revealed] : []), ...(locked ?? [])];
    return { issues: all.length, critical: all.filter((i) => i.severity === 'critical').length };
}
