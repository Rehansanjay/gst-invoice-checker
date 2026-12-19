'use client';

/**
 * The paid supplier filing report, offered under a live GSTIN result in the
 * free verifier. For visitors who have only a GSTIN, not a whole invoice:
 * until this, they had nothing to buy.
 */

import { useState } from 'react';
import { Loader2, Lock, CheckCircle2, AlertTriangle } from 'lucide-react';
import { SUPPLIER_REPORT_PRICE_RUPEES } from '@/lib/pricing';
import { track, trackPurchase } from '@/lib/analytics';
import type { SupplierReport } from '@/lib/services/supplierReport';

interface RazorpayResponse { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
type RazorpayConstructor = new (opts: Record<string, unknown>) => { open: () => void };

const RAZORPAY_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

function razorpayCheckout(): RazorpayConstructor | null {
    const ctor = (window as unknown as { Razorpay?: unknown }).Razorpay;
    return typeof ctor === 'function' ? (ctor as RazorpayConstructor) : null;
}

function loadRazorpay(): Promise<RazorpayConstructor | null> {
    return new Promise((resolve) => {
        const already = razorpayCheckout();
        if (already) { resolve(already); return; }
        const existing = document.querySelector<HTMLScriptElement>(`script[src="${RAZORPAY_SRC}"]`);
        if (existing) {
            existing.addEventListener('load', () => resolve(razorpayCheckout()), { once: true });
            existing.addEventListener('error', () => resolve(null), { once: true });
            return;
        }
        const el = document.createElement('script');
        el.src = RAZORPAY_SRC;
        el.async = true;
        el.onload = () => resolve(razorpayCheckout());
        el.onerror = () => resolve(null);
        document.body.appendChild(el);
    });
}

function ReportView({ r }: { r: SupplierReport }) {
    const good = r.verdict === 'regular';
    const Icon = good ? CheckCircle2 : AlertTriangle;
    const color = good ? 'var(--warm-success)' : 'var(--warm-danger)';
    return (
        <div className="mt-4 rounded-xl p-4" style={{ background: '#fff', border: '1px solid var(--warm-border)' }} data-clarity-mask="true">
            <div className="flex gap-2.5 items-start">
                <Icon className="w-5 h-5 shrink-0 mt-0.5" style={{ color }} />
                <div>
                    <p className="font-semibold text-[15px]" style={{ color: 'var(--warm-text)' }}>{r.verdictTitle}</p>
                    <p className="text-[13.5px] leading-relaxed mt-1" style={{ color: 'var(--warm-charcoal-soft)' }}>{r.verdictDetail}</p>
                </div>
            </div>
            <div className="mt-3 text-[13.5px] space-y-0.5" style={{ color: 'var(--warm-charcoal-soft)' }}>
                <p><strong>{r.legalName ?? r.gstin}</strong>{r.tradeName ? ` · trades as ${r.tradeName}` : ''}</p>
                <p>Status: {r.status} · Registered {r.registrationDate ?? '—'}{r.cancellationDate ? ` · Cancelled ${r.cancellationDate}` : ''}</p>
                <p>Taxpayer type: {r.taxpayerType ?? '—'}</p>
            </div>
            {r.filings.length > 0 && (
                <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-[13px]">
                        <thead>
                            <tr className="text-left" style={{ color: 'var(--warm-text-secondary)' }}>
                                <th className="py-1 pr-3 font-medium">Return</th>
                                <th className="py-1 pr-3 font-medium">Period</th>
                                <th className="py-1 pr-3 font-medium">Status</th>
                                <th className="py-1 font-medium">Filed on</th>
                            </tr>
                        </thead>
                        <tbody>
                            {r.filings.map((f, i) => (
                                <tr key={`${f.form}-${f.period}-${f.financialYear}-${i}`} className="border-t" style={{ borderColor: 'var(--warm-border-light)' }}>
                                    <td className="py-1 pr-3">{f.form}</td>
                                    <td className="py-1 pr-3">{f.period} {f.financialYear}</td>
                                    <td className="py-1 pr-3">{f.status}</td>
                                    <td className="py-1">{f.filedOn ?? '—'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <p className="mt-3 text-[12px]" style={{ color: 'var(--warm-text-secondary)' }}>
                Read from GST records{r.portalReadOn ? ` as of ${r.portalReadOn}` : ''}. A copy has been emailed to you. General information, not tax advice.
            </p>
        </div>
    );
}

export default function SupplierReportOffer({ gstin }: { gstin: string }) {
    const [email, setEmail] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [report, setReport] = useState<SupplierReport | null>(null);

    if (report) return <ReportView r={report} />;

    const buy = async () => {
        setError('');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
            setError('Enter an email address so the report can reach you.');
            return;
        }
        setBusy(true);
        track('unlock_clicked', { item: 'supplier_report' });
        try {
            const orderRes = await fetch('/api/supplier-report/order', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ gstin, email: email.trim(), isOwnerTest: new URLSearchParams(window.location.search).get('test') === '1' }),
            });
            const order = await orderRes.json();
            if (!orderRes.ok) { setError(order.reason || order.error || 'Could not start the payment.'); setBusy(false); return; }

            const Checkout = await loadRazorpay();
            if (!Checkout) { setError('Payment could not load. Check your connection and try again.'); setBusy(false); return; }

            const rzp = new Checkout({
                key: order.razorpayKeyId,
                amount: order.amount * 100,
                currency: 'INR',
                name: 'InvoiceCheck.in',
                description: 'Supplier filing report',
                order_id: order.orderId,
                prefill: { email: email.trim() },
                theme: { color: '#9E542F' },
                handler: async (response: RazorpayResponse) => {
                    setBusy(true);
                    try {
                        const res = await fetch('/api/supplier-report/deliver', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                razorpayOrderId: response.razorpay_order_id,
                                razorpayPaymentId: response.razorpay_payment_id,
                                razorpaySignature: response.razorpay_signature,
                            }),
                        });
                        const data = await res.json();
                        if (!res.ok) { setError(data.error || 'The report could not be produced.'); return; }
                        setReport(data.report);
                        trackPurchase('supplier_report', response.razorpay_payment_id, order.amount);
                    } finally {
                        setBusy(false);
                    }
                },
                modal: { ondismiss: () => { track('checkout_dismissed', { item: 'supplier_report' }); setBusy(false); } },
            });
            rzp.open();
            track('checkout_opened', { item: 'supplier_report' });
        } catch {
            setError('Something went wrong. Please try again.');
            setBusy(false);
        }
    };

    return (
        <div className="mt-4 rounded-xl p-4" style={{ background: 'var(--warm-cream-dark)' }}>
            <p className="text-[14.5px] font-semibold" style={{ color: 'var(--warm-text)' }}>
                Is this supplier filing their returns?
            </p>
            <p className="mt-1 text-[13px] leading-relaxed" style={{ color: 'var(--warm-charcoal-soft)' }}>
                Your input tax credit depends on the supplier filing GSTR-1 and GSTR-3B. See their filing record
                for the last 12 months and a plain verdict on whether your credit is at risk.
            </p>
            <ul className="mt-2 space-y-1 text-[13px]" style={{ color: 'var(--warm-charcoal-soft)' }}>
                <li className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Last GSTR-3B and GSTR-1 filed, with dates</li>
                <li className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Filing record, last 12 months</li>
                <li className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Registration and cancellation dates</li>
            </ul>
            <div className="mt-3 flex flex-col sm:flex-row gap-2">
                <label htmlFor="supplier-report-email" className="sr-only">Email for the report</label>
                <input
                    id="supplier-report-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setError(''); }}
                    className="flex-1 px-3 py-2.5 rounded-lg border text-[14px] outline-none focus:ring-2"
                    style={{ borderColor: 'var(--warm-border)', background: '#fff', color: 'var(--warm-text)' }}
                />
                <button
                    type="button"
                    onClick={buy}
                    disabled={busy}
                    className="btn-warm-primary px-4 py-2.5 text-[14px] inline-flex items-center justify-center gap-1.5 whitespace-normal"
                >
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                    See filing record — ₹{SUPPLIER_REPORT_PRICE_RUPEES}
                </button>
            </div>
            {error && <p className="mt-2 text-[13px]" style={{ color: 'var(--warm-danger)' }}>{error}</p>}
            <p className="mt-2 text-[12px]" style={{ color: 'var(--warm-text-secondary)' }}>
                One-time payment via Razorpay. The report is shown here and emailed to you.
            </p>
        </div>
    );
}
