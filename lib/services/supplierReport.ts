/**
 * lib/services/supplierReport.ts
 * ─────────────────────────────────────────────────────────────────────
 * The paid "supplier filing report": is this supplier registered, and are
 * they filing their returns? Sold from the free GSTIN box for visitors who
 * only have a GSTIN, not a whole invoice.
 *
 * Why buyers care: input tax credit on a supplier's invoice depends on the
 * supplier reporting it (GSTR-1) and paying the tax (GSTR-3B). A supplier who
 * has stopped filing puts the buyer's credit at risk.
 *
 * The verdict is deliberately cautious. Quarterly (QRMP) filers file GSTR-3B
 * once a quarter, so a month without a return is normal for them; only a
 * long gap since the last GSTR-3B is called out. Every figure is shown with
 * the date IndiaCos last read it from the GST portal.
 */

export interface FilingEntry {
    form: string;
    financialYear: string;
    period: string;
    filedOn: string | null;
    status: string;
}

export type SupplierVerdict = 'cancelled' | 'suspended' | 'gap' | 'regular' | 'no_data';

export interface SupplierReport {
    gstin: string;
    legalName: string | null;
    tradeName: string | null;
    status: string;
    registrationDate: string | null;
    cancellationDate: string | null;
    taxpayerType: string | null;
    portalReadOn: string | null;
    /** Newest first, at most 24 entries (about 12 months of GSTR-1 + GSTR-3B). */
    filings: FilingEntry[];
    last3bFiledOn: string | null;
    lastGstr1FiledOn: string | null;
    daysSinceLast3b: number | null;
    verdict: SupplierVerdict;
    verdictTitle: string;
    verdictDetail: string;
}

/** A GSTR-3B more than this many days old is a gap even for a quarterly filer. */
export const GAP_DAYS = 120;

type Raw = Record<string, unknown>;

function str(v: unknown): string | null {
    return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function isFiled(status: unknown): boolean {
    return /^filed\b/i.test(String(status ?? '').trim());
}

function daysBetween(fromIso: string, to: Date): number {
    const from = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
    return Math.floor((to.getTime() - from) / 86_400_000);
}

export function buildSupplierReport(raw: Raw, today: Date = new Date()): SupplierReport {
    const gstin = String(raw.gstin ?? '').toUpperCase();
    const status = str(raw.status) ?? 'Unknown';
    const profile = (raw.profile ?? {}) as Raw;

    const filingsRaw = Array.isArray(raw.return_filings) ? (raw.return_filings as Raw[]) : [];
    const filings: FilingEntry[] = filingsRaw
        .map((f) => ({
            form: String(f.form ?? ''),
            financialYear: String(f.financial_year ?? ''),
            period: String(f.period ?? ''),
            filedOn: str(f.filed_on)?.slice(0, 10) ?? null,
            status: String(f.status ?? ''),
        }))
        .filter((f) => f.form)
        .sort((a, b) => (b.filedOn ?? '').localeCompare(a.filedOn ?? ''))
        .slice(0, 24);

    const latest = (form: RegExp) =>
        filingsRaw
            .filter((f) => form.test(String(f.form ?? '')) && isFiled(f.status) && str(f.filed_on))
            .map((f) => String(f.filed_on).slice(0, 10))
            .sort()
            .pop() ?? null;

    const last3bFiledOn = latest(/^GSTR-?3B$/i);
    const lastGstr1FiledOn = latest(/^GSTR-?1$/i);
    const daysSinceLast3b = last3bFiledOn ? daysBetween(last3bFiledOn, today) : null;

    const s = status.toLowerCase();
    let verdict: SupplierVerdict;
    let verdictTitle: string;
    let verdictDetail: string;

    if (s.includes('cancel') || s.includes('inactive')) {
        verdict = 'cancelled';
        verdictTitle = 'Registration cancelled';
        verdictDetail = `This GSTIN's registration is cancelled${str(raw.cancellation_date) ? ` (from ${str(raw.cancellation_date)})` : ''}. A supplier with a cancelled registration should not be charging GST, and input tax credit on invoices issued after cancellation cannot be claimed. Ask the supplier before you pay.`;
    } else if (s.includes('suspend')) {
        verdict = 'suspended';
        verdictTitle = 'Registration suspended';
        verdictDetail = 'This GSTIN is suspended. A suspended supplier cannot issue tax invoices while the suspension lasts. Ask the supplier before you pay.';
    } else if (daysSinceLast3b === null) {
        verdict = 'no_data';
        verdictTitle = 'No GSTR-3B on record';
        verdictDetail = 'The registration is active, but no filed GSTR-3B appears in the GST record we read. A new registration may simply not have filed yet; otherwise ask the supplier for proof of their latest return before you claim credit.';
    } else if (daysSinceLast3b > GAP_DAYS) {
        verdict = 'gap';
        verdictTitle = `No GSTR-3B filed in ${daysSinceLast3b} days`;
        verdictDetail = `The last GSTR-3B on record was filed on ${last3bFiledOn}. Even a quarterly filer should have filed since then. If a supplier does not file, the tax on their invoices is not paid to the government and your input tax credit is at risk. Ask them before you pay.`;
    } else {
        verdict = 'regular';
        verdictTitle = 'Active and filing';
        verdictDetail = `The registration is active and the last GSTR-3B was filed on ${last3bFiledOn}${lastGstr1FiledOn ? `, the last GSTR-1 on ${lastGstr1FiledOn}` : ''}. Credit still depends on this invoice appearing in your GSTR-2B, so match it there before you claim.`;
    }

    return {
        gstin,
        legalName: str(raw.legal_name),
        tradeName: str(raw.trade_name),
        status,
        registrationDate: str(raw.registration_date),
        cancellationDate: str(raw.cancellation_date),
        taxpayerType: str(raw.taxpayer_type),
        portalReadOn: str(profile.last_read_from_portal) ?? str((raw.portal_checks as Raw | undefined)?.checked_on),
        filings,
        last3bFiledOn,
        lastGstr1FiledOn,
        daysSinceLast3b,
        verdict,
        verdictTitle,
        verdictDetail,
    };
}

/**
 * The full IndiaCos record for one GSTIN, fetched live (not from the 7-day
 * status cache, which keeps no filing list). Null on any failure.
 */
export async function fetchSupplierRecord(gstin: string): Promise<Raw | null> {
    const apiKey = process.env.GSTIN_API_KEY;
    if (!apiKey) return null;
    try {
        const res = await fetch(`https://indiacos.com/api/v1/gst/${gstin}`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: AbortSignal.timeout(25000),
        });
        if (res.status !== 200) return null;
        const data = await res.json();
        return data && typeof data === 'object' && data.status ? (data as Raw) : null;
    } catch (err) {
        console.error('[supplierReport] IndiaCos fetch failed:', err);
        return null;
    }
}
