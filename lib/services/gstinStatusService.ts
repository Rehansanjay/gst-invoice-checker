/**
 * lib/services/gstinStatusService.ts
 * ─────────────────────────────────────────────────────────────────────
 * Live GSTIN status — Active/Cancelled/Suspended, legal name, Regular vs.
 * Composition, last filing — cache-first against `gstin_lookups` (7-day
 * TTL, migrations/add_gstin_lookups.sql), with an env-driven provider
 * adapter behind it.
 *
 * Dec 2026: the provider is IndiaCos (Rs 0.40 per successful lookup, read
 * from the GST portal, includes return filings). It is used by the paid
 * report AND, since then, by the free verifier through /api/gstin-status:
 * most visitors search "invoice number check" wanting to know whether a
 * supplier is real, and "Active / Cancelled" is that answer. The free route
 * shows status and name only; filing detail stays in the paid report. A
 * daily cap on live calls (GSTIN_LIVE_DAILY_CAP) bounds the spend.
 *
 * With no GSTIN_API_KEY it degrades to an explicit "offline" result (never
 * a thrown error, never a guess dressed up as data). GSTIN_API_PROVIDER
 * defaults to 'indiacos' when a key is set.
 */

import { supabaseAdmin } from '@/lib/supabase-admin';

export type GstinLiveStatus = 'Active' | 'Cancelled' | 'Suspended' | 'Unknown';
export type GstinTaxpayerType = 'Regular' | 'Composition' | 'Unknown';

export interface GstinStatusResult {
    gstin: string;
    /** Where this answer came from — lets callers decide whether to show it. */
    source: 'cache' | 'live' | 'offline';
    status?: GstinLiveStatus;
    legalName?: string;
    taxpayerType?: GstinTaxpayerType;
    lastFiledAt?: string | null;
    fetchedAt?: string;
}

const TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface GstinLookupRow {
    gstin: string;
    legal_name: string | null;
    status: GstinLiveStatus | null;
    taxpayer_type: GstinTaxpayerType | null;
    last_filed_at: string | null;
    fetched_at: string;
    expires_at: string;
}

function rowToResult(row: GstinLookupRow): GstinStatusResult {
    return {
        gstin: row.gstin,
        source: 'cache',
        status: row.status ?? 'Unknown',
        legalName: row.legal_name ?? undefined,
        taxpayerType: row.taxpayer_type ?? 'Unknown',
        lastFiledAt: row.last_filed_at,
        fetchedAt: row.fetched_at,
    };
}

/**
 * Calls whichever provider GSTIN_API_PROVIDER names, using GSTIN_API_KEY.
 * Returns null — never throws — on a missing key, an unrecognised
 * provider, or any network/parse failure, so a bad response degrades to
 * the offline result rather than breaking the check.
 */
async function callProvider(gstin: string): Promise<Omit<GstinStatusResult, 'gstin' | 'source'> | null> {
    const apiKey = process.env.GSTIN_API_KEY;
    const provider = process.env.GSTIN_API_PROVIDER || 'indiacos';

    if (!apiKey || !provider) return null;

    try {
        switch (provider) {
            // Each case owns its own request shape and response mapping.
            // Add a new provider by adding a case here — the cache and the
            // call site never need to change.
            case 'indiacos': {
                // GET /api/v1/gst/{gstin}. A GSTIN never seen before comes back
                // 202 "checking" (not billed); treat it as offline for now
                // rather than holding the visitor for a retry.
                const res = await fetch(`https://indiacos.com/api/v1/gst/${gstin}`, {
                    headers: { Authorization: `Bearer ${apiKey}` },
                    signal: AbortSignal.timeout(12000),
                });
                if (res.status !== 200) return null;
                const data = await res.json();
                if (!data || typeof data !== 'object' || !data.status) return null;
                return {
                    status: normaliseStatus(data.status),
                    legalName: data.legal_name ?? undefined,
                    taxpayerType: normaliseTaxpayerType(data.taxpayer_type),
                    lastFiledAt: latestFiledOn(data.return_filings),
                };
            }
            case 'sandbox': {
                const res = await fetch(`https://api.sandbox.co.in/gsp/public/gstin/${gstin}/details`, {
                    headers: { Authorization: `Bearer ${apiKey}` },
                });
                if (!res.ok) return null;
                const data = await res.json();
                return {
                    status: normaliseStatus(data?.status ?? data?.data?.sts),
                    legalName: data?.legalName ?? data?.data?.lgnm ?? undefined,
                    taxpayerType: normaliseTaxpayerType(data?.taxpayerType ?? data?.data?.dty),
                    lastFiledAt: data?.lastFiledAt ?? null,
                };
            }
            case 'appyflow': {
                const res = await fetch(
                    `https://appyflow.in/api/verifyGST?gstNo=${gstin}&key_secret=${apiKey}`
                );
                if (!res.ok) return null;
                const data = await res.json();
                const info = data?.taxpayerInfo;
                if (!info) return null;
                return {
                    status: normaliseStatus(info?.sts),
                    legalName: info?.lgnm ?? undefined,
                    taxpayerType: normaliseTaxpayerType(info?.dty),
                    lastFiledAt: null,
                };
            }
            default:
                console.warn(`[gstinStatusService] Unknown GSTIN_API_PROVIDER: ${provider}`);
                return null;
        }
    } catch (err) {
        console.error('[gstinStatusService] Provider call failed:', err);
        return null;
    }
}

interface ReturnFiling { form?: string; status?: string; filed_on?: string | null }

/** Most recent filed_on across the returns IndiaCos lists, or null. */
export function latestFiledOn(filings: unknown): string | null {
    if (!Array.isArray(filings)) return null;
    let latest: string | null = null;
    for (const f of filings as ReturnFiling[]) {
        const d = f?.filed_on;
        if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) && /^filed\b/i.test(String(f.status ?? 'Filed').trim())) {
            if (!latest || d > latest) latest = d.slice(0, 10);
        }
    }
    return latest;
}

export function normaliseStatus(raw: unknown): GstinLiveStatus {
    const s = String(raw ?? '').toLowerCase();
    // Cancelled/suspended first: "Inactive" or "Cancelled ... active" must
    // never read as Active.
    if (s.includes('cancel') || s.includes('inactive')) return 'Cancelled';
    if (s.includes('suspend')) return 'Suspended';
    if (s.includes('active')) return 'Active';
    return 'Unknown';
}

export function normaliseTaxpayerType(raw: unknown): GstinTaxpayerType {
    const s = String(raw ?? '').toLowerCase();
    if (s.includes('composition')) return 'Composition';
    if (s.includes('regular')) return 'Regular';
    return 'Unknown';
}

/**
 * Cache-first GSTIN status lookup. Best-effort: a cache or provider
 * failure returns an "offline" result rather than throwing, so this can
 * never be what breaks a paid report from generating.
 */
/** Live lookups made today (IST), counted from the cache table. */
async function liveCallsToday(): Promise<number> {
    const now = new Date();
    const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
    const startIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 5.5 * 3600 * 1000;
    const { count } = await supabaseAdmin
        .from('gstin_lookups')
        .select('gstin', { count: 'exact', head: true })
        .gte('fetched_at', new Date(startIst).toISOString());
    return count ?? 0;
}

export async function getGstinStatus(gstin: string, opts: { respectDailyCap?: boolean } = {}): Promise<GstinStatusResult> {
    const normalised = gstin.trim().toUpperCase();

    try {
        const { data: cached } = await supabaseAdmin
            .from('gstin_lookups')
            .select('*')
            .eq('gstin', normalised)
            .gte('expires_at', new Date().toISOString())
            .maybeSingle();

        if (cached) return rowToResult(cached as GstinLookupRow);
    } catch (err) {
        console.error('[gstinStatusService] Cache read failed:', err);
    }

    if (opts.respectDailyCap) {
        const cap = Number(process.env.GSTIN_LIVE_DAILY_CAP ?? 300);
        try {
            if ((await liveCallsToday()) >= cap) return { gstin: normalised, source: 'offline' };
        } catch {
            return { gstin: normalised, source: 'offline' };
        }
    }

    const live = await callProvider(normalised);
    if (!live) {
        return { gstin: normalised, source: 'offline' };
    }

    const fetchedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + TTL_MS).toISOString();

    try {
        await supabaseAdmin.from('gstin_lookups').upsert({
            gstin: normalised,
            legal_name: live.legalName ?? null,
            status: live.status ?? 'Unknown',
            taxpayer_type: live.taxpayerType ?? 'Unknown',
            last_filed_at: live.lastFiledAt ?? null,
            fetched_at: fetchedAt,
            expires_at: expiresAt,
        });
    } catch (err) {
        // Cache write failing must never discard a live answer we already have.
        console.error('[gstinStatusService] Cache write failed:', err);
    }

    return { gstin: normalised, source: 'live', ...live, fetchedAt };
}
