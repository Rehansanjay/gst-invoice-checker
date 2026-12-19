'use client';

/**
 * The instant "is this invoice genuine?" box.
 *
 * Search Console says most visitors arrive holding an invoice someone else
 * issued and asking whether it is real. The full checker asks them to type
 * four sections first; they leave in about 13 seconds. This answers the
 * question they came with in one field, and only then offers the full check.
 *
 * The QR is read in the browser and never leaves the device. A GSTIN that
 * passes format and checksum is looked up on the server (/api/gstin-status)
 * for its live GST status and registered name (Dec 2026); if that lookup is
 * unavailable, the result falls back to saying only that the number is
 * correctly formed. A decoded QR is not a verified signature, and says so.
 */

import { useState, useRef } from 'react';
import Link from 'next/link';
import { CheckCircle2, XCircle, AlertTriangle, QrCode, Hash, Upload, ExternalLink, ArrowRight, Loader2 } from 'lucide-react';
import { readGstin, type GstinReading } from '@/lib/gstin';
import { readEInvoiceQr, OFFICIAL_QR_VERIFIER_URL, type QrReading } from '@/lib/einvoiceQr';
import { track } from '@/lib/analytics';
import FeedbackPrompt from '@/components/FeedbackPrompt';
import SupplierReportOffer from '@/components/SupplierReportOffer';

type Mode = 'gstin' | 'qr';

/** Decode the first QR found in an image file. Downscales huge photos first. */
async function decodeQrFromFile(file: File): Promise<string | null> {
    const { default: jsQR } = await import('jsqr');
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = url;
        });
        // Try full size (capped) then smaller: dense e-invoice QRs read best
        // near native size, noisy phone photos read better scaled down.
        for (const max of [2000, 1200, 800]) {
            const scale = Math.min(1, max / Math.max(img.width, img.height));
            const w = Math.round(img.width * scale);
            const h = Math.round(img.height * scale);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return null;
            ctx.drawImage(img, 0, 0, w, h);
            const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
            if (found?.data) return found.data;
        }
        return null;
    } finally {
        URL.revokeObjectURL(url);
    }
}

function Row({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between gap-4 py-1.5 text-[13.5px] border-b last:border-b-0" style={{ borderColor: 'var(--warm-border-light)' }}>
            <span style={{ color: 'var(--warm-text-secondary)' }}>{label}</span>
            <span className="font-medium text-right break-all" style={{ color: 'var(--warm-text)' }}>{value || '—'}</span>
        </div>
    );
}

function Verdict({ good, title, children }: { good: boolean | 'warn'; title: string; children?: React.ReactNode }) {
    const color = good === true ? 'var(--warm-success)' : good === 'warn' ? '#B7791F' : 'var(--warm-danger)';
    const Icon = good === true ? CheckCircle2 : good === 'warn' ? AlertTriangle : XCircle;
    return (
        <div className="flex gap-2.5 items-start">
            <Icon className="w-5 h-5 shrink-0 mt-0.5" style={{ color }} />
            <div>
                <p className="font-semibold text-[15px]" style={{ color: 'var(--warm-text)' }}>{title}</p>
                {children && <div className="text-[13.5px] leading-relaxed mt-1" style={{ color: 'var(--warm-charcoal-soft)' }}>{children}</div>}
            </div>
        </div>
    );
}

function PortalNote() {
    return (
        <div className="mt-3 rounded-lg p-3" style={{ background: 'var(--warm-cream-dark)' }}>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--warm-charcoal-soft)' }}>
                Format &amp; checksum valid — this proves the number is correctly formed, not that the business is
                active or what it is registered to sell.
            </p>
            <a
                href="#full-check"
                className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold underline-offset-4 hover:underline"
                style={{ color: 'var(--warm-accent)' }}
            >
                Upload the full invoice above to check all 16 GST &amp; ITC compliance rules
                <ArrowRight className="w-3 h-3" />
            </a>
        </div>
    );
}

type LiveStatus = {
    source: 'cache' | 'live' | 'offline';
    status?: 'Active' | 'Cancelled' | 'Suspended' | 'Unknown';
    legalName?: string;
    taxpayerType?: 'Regular' | 'Composition' | 'Unknown';
};

function LiveStatusBlock({ live, loading }: { live: LiveStatus | null; loading: boolean }) {
    if (loading) {
        return (
            <p className="mt-3 flex items-center gap-2 text-[13.5px]" style={{ color: 'var(--warm-text-secondary)' }}>
                <Loader2 className="w-4 h-4 animate-spin" /> Checking GST records…
            </p>
        );
    }
    if (!live || live.source === 'offline' || !live.status || live.status === 'Unknown') return <PortalNote />;
    if (live.status === 'Active') {
        return (
            <div className="mt-3">
                <Verdict good title="Registered and active on GST">
                    {live.legalName ? <>Registered to <strong>{live.legalName}</strong>. Check this matches the name on the invoice.</> : 'Check the name on the GST portal matches the invoice.'}
                    {live.taxpayerType === 'Composition' && (
                        <> This supplier is under the <strong>composition scheme</strong>: they cannot charge GST, so you cannot claim input tax credit on their invoices.</>
                    )}
                </Verdict>
            </div>
        );
    }
    return (
        <div className="mt-3">
            <Verdict good={false} title={`This GSTIN is ${live.status.toLowerCase()}`}>
                {live.legalName && <>Registered to <strong>{live.legalName}</strong>. </>}
                A supplier whose registration is {live.status.toLowerCase()} should not be charging GST.
                Ask them before you pay: input tax credit on invoices issued after cancellation cannot be claimed.
            </Verdict>
        </div>
    );
}

function GstinResult({ r, live, liveLoading }: { r: GstinReading; live: LiveStatus | null; liveLoading: boolean }) {
    if (!r.valid) {
        return (
            <Verdict good={false} title="This GSTIN cannot be real">
                <ul className="list-disc pl-4 space-y-0.5">
                    {r.problems.map((p) => <li key={p}>{p}</li>)}
                </ul>
            </Verdict>
        );
    }
    return (
        <>
            <Verdict good title="The GSTIN is correctly formed" />
            <div className="mt-3">
                <Row label="State" value={`${r.stateName} (${r.stateCode})`} />
                <Row label="PAN inside it" value={r.pan ?? ''} />
                <Row label="Holder type" value={r.holderType ?? 'Unknown'} />
            </div>
            <LiveStatusBlock live={live} loading={liveLoading} />
        </>
    );
}

function QrResult({ r }: { r: QrReading }) {
    if (r.kind !== 'einvoice') {
        return <Verdict good="warn" title={r.kind === 'upi' ? 'This is a payment QR' : 'Not a GST e-invoice QR'}>{r.note}</Verdict>;
    }
    const f = r.fields;
    return (
        <>
            {r.problems.length === 0 ? (
                <Verdict good title="The e-invoice QR reads correctly">
                    Compare every line below with what is printed on the invoice. If any of them differ, the invoice was
                    changed after it was registered.
                </Verdict>
            ) : (
                <Verdict good={false} title="The QR has problems">
                    <ul className="list-disc pl-4 space-y-0.5">
                        {r.problems.map((p) => <li key={p}>{p}</li>)}
                    </ul>
                </Verdict>
            )}
            <div className="mt-3">
                <Row label="Supplier GSTIN" value={f.sellerGstin} />
                <Row label="Buyer GSTIN" value={f.buyerGstin} />
                <Row label="Invoice number" value={f.docNo} />
                <Row label="Invoice date" value={f.docDate} />
                <Row label="Total value" value={f.totalValue === null ? '' : `₹${f.totalValue.toLocaleString('en-IN')}`} />
                <Row label="Line items" value={f.itemCount === null ? '' : String(f.itemCount)} />
                <Row label="Main HSN" value={f.mainHsn} />
                <Row label="Registered on" value={f.irnDate} />
                <Row label="Issued by" value={f.issuer} />
            </div>
            <p className="text-[13px] leading-relaxed mt-3 p-3 rounded-lg" style={{ background: 'var(--warm-cream-dark)', color: 'var(--warm-charcoal-soft)' }}>
                We read the QR but do not check its digital signature. The government&apos;s{' '}
                <a href={OFFICIAL_QR_VERIFIER_URL} target="_blank" rel="noopener noreferrer" className="underline font-medium inline-flex items-center gap-0.5" style={{ color: 'var(--warm-accent)' }}>
                    e-Invoice QR Verifier app <ExternalLink className="w-3 h-3" />
                </a>{' '}
                does, and confirms the invoice was really registered.
            </p>
        </>
    );
}

export default function InvoiceVerifier() {
    const [mode, setMode] = useState<Mode>('gstin');
    const [gstin, setGstin] = useState('');
    const [qrText, setQrText] = useState('');
    const [gstinResult, setGstinResult] = useState<GstinReading | null>(null);
    const [live, setLive] = useState<LiveStatus | null>(null);
    const [liveLoading, setLiveLoading] = useState(false);
    const [qrResult, setQrResult] = useState<QrReading | null>(null);
    const [qrError, setQrError] = useState('');
    const [reading, setReading] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    const checkGstin = (e: React.FormEvent) => {
        e.preventDefault();
        if (!gstin.trim()) return;
        const r = readGstin(gstin);
        setGstinResult(r);
        setLive(null);
        track('verify_gstin', { valid: r.valid });
        if (!r.valid) return;
        // Only a well-formed GSTIN is ever looked up (each live answer is a paid call).
        setLiveLoading(true);
        fetch('/api/gstin-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gstin: r.normalised }),
        })
            .then((res) => (res.ok ? res.json() : { source: 'offline' }))
            .then((data: LiveStatus) => {
                setLive(data);
                track('verify_gstin_live', { source: data.source, status: data.status ?? 'none' });
            })
            .catch(() => setLive({ source: 'offline' }))
            .finally(() => setLiveLoading(false));
    };

    const showQr = (text: string) => {
        const r = readEInvoiceQr(text);
        setQrResult(r);
        track('verify_qr', { kind: r.kind, problems: r.kind === 'einvoice' ? r.problems.length : 0 });
    };

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        setQrError('');
        setQrResult(null);
        setReading(true);
        try {
            const text = await decodeQrFromFile(file);
            if (!text) {
                setQrError('No QR code found in that image. Try a sharper photo, or a screenshot cropped around the QR.');
                track('verify_qr', { kind: 'unreadable' });
            } else {
                setQrText(text);
                showQr(text);
            }
        } catch {
            setQrError('That file could not be opened as an image. Use a JPG or PNG; for a PDF invoice, take a screenshot of the QR.');
        } finally {
            setReading(false);
            if (fileRef.current) fileRef.current.value = '';
        }
    };

    const tab = (m: Mode, label: string, Icon: typeof Hash) => (
        <button
            type="button"
            onClick={() => setMode(m)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[13.5px] font-semibold rounded-lg transition-colors"
            style={mode === m
                ? { background: 'var(--warm-charcoal)', color: 'var(--warm-cream)' }
                : { background: 'transparent', color: 'var(--warm-charcoal-soft)' }}
            aria-pressed={mode === m}
        >
            <Icon className="w-4 h-4" /> {label}
        </button>
    );

    const hasResult = mode === 'gstin' ? !!gstinResult : !!qrResult;

    return (
        <div className="rounded-2xl p-5 sm:p-6 text-left" style={{ background: 'var(--warm-cream)', boxShadow: '0 20px 60px rgba(0,0,0,0.25)' }}>
            <p className="font-heading text-[1.35rem] leading-tight mb-1" style={{ color: 'var(--warm-text)' }}>
                Is this invoice genuine?
            </p>
            <p className="text-[13.5px] mb-4" style={{ color: 'var(--warm-text-secondary)' }}>
                Check whether a supplier&apos;s GSTIN is active on GST, or read the QR on an e-invoice. Free and instant.
            </p>

            <div className="flex gap-1 p-1 rounded-xl mb-4" style={{ background: 'var(--warm-bg-alt)' }}>
                {tab('gstin', 'GSTIN', Hash)}
                {tab('qr', 'e-invoice QR', QrCode)}
            </div>

            {mode === 'gstin' ? (
                <form onSubmit={checkGstin} className="flex flex-col sm:flex-row gap-2">
                    <label htmlFor="verify-gstin" className="sr-only">Supplier GSTIN</label>
                    <input
                        id="verify-gstin"
                        value={gstin}
                        onChange={(e) => { setGstin(e.target.value); setGstinResult(null); setLive(null); }}
                        placeholder="e.g. 27AAPFU0939F1ZV"
                        maxLength={20}
                        autoCapitalize="characters"
                        autoComplete="off"
                        spellCheck={false}
                        className="flex-1 px-4 py-3 rounded-lg border text-[15px] font-mono uppercase outline-none focus:ring-2"
                        style={{ borderColor: 'var(--warm-border)', background: '#fff', color: 'var(--warm-text)' }}
                    />
                    <button type="submit" className="btn-warm-primary px-5 py-3 text-[15px] inline-flex items-center justify-center gap-1.5">
                        Check GSTIN
                    </button>
                </form>
            ) : (
                <div className="space-y-2">
                    <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
                    <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        disabled={reading}
                        className="btn-warm-primary w-full px-5 py-3 text-[15px] inline-flex items-center justify-center gap-2"
                    >
                        {reading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                        {reading ? 'Reading QR…' : 'Upload a photo or screenshot of the QR'}
                    </button>
                    <details className="text-[13px]" style={{ color: 'var(--warm-text-secondary)' }}>
                        <summary className="cursor-pointer">Or paste the scanned QR text</summary>
                        <textarea
                            value={qrText}
                            onChange={(e) => setQrText(e.target.value)}
                            rows={3}
                            placeholder="eyJhbGciOi…"
                            className="w-full mt-2 px-3 py-2 rounded-lg border font-mono text-[12px]"
                            style={{ borderColor: 'var(--warm-border)', background: '#fff', color: 'var(--warm-text)' }}
                        />
                        <button type="button" onClick={() => qrText.trim() && showQr(qrText)} className="btn-warm-secondary mt-2 px-4 py-2 text-[13px]">
                            Read this QR
                        </button>
                    </details>
                    {qrError && <p className="text-[13px]" style={{ color: 'var(--warm-danger)' }}>{qrError}</p>}
                </div>
            )}

            {hasResult && (
                <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--warm-border)' }} aria-live="polite">
                    <div data-clarity-mask="true">
                        {mode === 'gstin' && gstinResult && <GstinResult r={gstinResult} live={live} liveLoading={liveLoading} />}
                        {mode === 'qr' && qrResult && <QrResult r={qrResult} />}
                    </div>

                    <Link
                        href="/check"
                        onClick={() => track('verify_full_check_clicked', { from: mode })}
                        className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-semibold"
                        style={{ color: 'var(--warm-accent)' }}
                    >
                        Check the whole invoice — tax, HSN and format <ArrowRight className="w-4 h-4" />
                    </Link>
                    {/* This was a grey 13px line reading "Buy from many suppliers? Get told
                        when one stops filing", sitting under a louder CTA. GA says ~137 people
                        a month reach this point and the watch page drew 0 views in 7 days: the
                        line asked them to self-identify as a certain kind of buyer and to
                        imagine a hypothetical, right after they had asked about one specific
                        supplier. Say it about the supplier they just checked instead, and give
                        it the same weight as the other offer. The format check above cannot
                        answer whether this supplier is actually filing, which is the thing that
                        costs money, so this is a genuine next question rather than an upsell. */}
                    {/* With a live answer, the next question ("are they filing?") is now
                        something we can actually sell: the supplier filing report. */}
                    {mode === 'gstin' && gstinResult?.valid && live && live.source !== 'offline' && live.status && live.status !== 'Unknown' && (
                        <SupplierReportOffer gstin={gstinResult.normalised} />
                    )}
                    {mode === 'gstin' && gstin.trim().length > 0 && !(gstinResult?.valid && live && live.source !== 'offline' && live.status && live.status !== 'Unknown') && (
                        <div
                            className="mt-4 rounded-lg px-4 py-3"
                            style={{ background: 'var(--warm-cream-dark)' }}
                        >
                            <p className="text-[14px] font-semibold" style={{ color: 'var(--warm-text)' }}>
                                Is this supplier still filing their GST returns?
                            </p>
                            <p className="mt-1 text-[13px]" style={{ color: 'var(--warm-charcoal-soft)' }}>
                                A correctly formed GSTIN says nothing about whether they are filing.
                                If a supplier stops, your input tax credit on their invoices is at
                                risk and you usually find out months later.
                            </p>
                            <Link
                                href={`/vendor-gst-watch?gstin=${encodeURIComponent(gstin.trim().toUpperCase())}&from=${mode}`}
                                onClick={() => track('watch_prompt_clicked', { from: mode })}
                                className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-semibold"
                                style={{ color: 'var(--warm-accent)' }}
                            >
                                Watch this supplier for me <ArrowRight className="w-4 h-4" />
                            </Link>
                        </div>
                    )}


                    <div className="mt-4">
                        <FeedbackPrompt key={mode} tool="verify" />
                    </div>
                </div>
            )}
        </div>
    );
}
