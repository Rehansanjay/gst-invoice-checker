'use client';

import { useState } from 'react';
import { PreviewResult } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Lock, Zap, AlertTriangle, AlertCircle, Info, CheckCircle2, ShieldCheck } from 'lucide-react';
import { SINGLE_CHECK_PRICE_RUPEES } from '@/lib/pricing';

interface CheckResultPreviewProps {
    result: PreviewResult;
    /** Receives the address the report should go to ('' only if not required). */
    /** `phone` is normalised to +91XXXXXXXXXX, for Razorpay's prefill. */
    onUnlock: (reportEmail: string, phone: string) => void;
    isProcessing: boolean;
    /**
     * Ask a guest where to send the report before taking their money.
     *
     * A delivery requirement, not a growth tactic. The one person who has ever
     * paid read the report on screen, closed the tab, and kept nothing — no
     * PDF for their accountant, and no way for us to reach them.
     * checkProcessingService has always tried to email the report, gated on
     * checks.guest_email, and CheckTool sent '' — so email_logs held zero rows
     * and no check ever carried an address.
     */
    requireEmail?: boolean;
    /** A signed-in user's address, so nobody is asked for what we already have. */
    defaultEmail?: string;
    /** Invoice total, used to frame the unlock price against what is actually at stake. */
    invoiceTotal?: number;
    /** Total tax on the invoice — the ITC amount the financial hook names. */
    taxAmount?: number;
    /** Extracted supplier GSTIN — shown with its structural breakdown locked. */
    supplierGstin?: string;
    /** Buyer GSTIN, when present — null/empty means a B2C guest who doesn't
     * care about ITC/GSTR-2B language, so the paywall copy is framed
     * differently. */
    buyerGstin?: string;
    /** Taxable value (invoice total minus tax) — shown in the clean-B2B
     * Tally voucher preview table alongside taxAmount. */
    taxableAmount?: number;
}

const SEVERITY_STYLES = {
    critical: {
        label: 'Critical',
        icon: AlertCircle,
        text: 'text-red-700',
        bg: 'bg-red-50',
        border: 'border-red-200',
        dot: 'bg-red-500',
    },
    warning: {
        label: 'Warning',
        icon: AlertTriangle,
        text: 'text-amber-700',
        bg: 'bg-amber-50',
        border: 'border-amber-200',
        dot: 'bg-amber-500',
    },
    info: {
        label: 'Info',
        icon: Info,
        text: 'text-sky-700',
        bg: 'bg-sky-50',
        border: 'border-sky-200',
        dot: 'bg-sky-500',
    },
} as const;

function formatINR(value: number): string {
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
    }).format(value);
}

/** A field the visitor can see only after paying. */
function LockedField({ label, hint }: { label: string; hint: string }) {
    return (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/80 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Lock className="h-3 w-3" />
                {label}
            </div>
            <p className="mt-1 text-sm text-slate-400">{hint}</p>
        </div>
    );
}

export default function CheckResultPreview({
    result,
    onUnlock,
    isProcessing,
    invoiceTotal,
    taxAmount,
    supplierGstin,
    buyerGstin,
    taxableAmount,
    requireEmail = false,
    defaultEmail = '',
}: CheckResultPreviewProps) {
    const [reportEmail, setReportEmail] = useState(defaultEmail);
    const [emailTouched, setEmailTouched] = useState(false);
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(reportEmail.trim());
    const emailMissing = requireEmail && !emailOk;
    const showEmailError = emailTouched && emailMissing;

    // Razorpay asks every buyer for a mobile number before it shows UPI, on
    // its own screen, from a merchant they found minutes ago. Of the 12
    // checkouts opened at ₹49 before this, 10 were closed without a single
    // payment attempt. Asking here, with the reason given, lets Razorpay skip
    // that screen and open straight on UPI.
    //
    // Optional since 19 Dec 2026: required, together with the email, it became
    // a two-field wall in front of the button. From 13 to 18 Dec, 24 real
    // checks (7 risky, invoices averaging ₹16–25 lakh) produced zero checkouts,
    // against ~5 a week before. Razorpay still asks for it if left blank.
    const [phone, setPhone] = useState('');
    const [phoneTouched, setPhoneTouched] = useState(false);
    const phoneDigits = phone.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
    const phoneOk = /^[6-9]\d{9}$/.test(phoneDigits);
    const phoneBlank = phoneDigits.length === 0;
    const phoneAcceptable = phoneBlank || phoneOk;
    const showPhoneError = phoneTouched && !phoneAcceptable;
    const {
        healthScore,
        scoreBreakdown,
        revealedIssue,
        lockedIssues,
        passedCount,
        totalCheckCount,
    } = result;

    const totalIssues = scoreBreakdown?.totalIssues ?? 0;
    const lockedCount = lockedIssues?.length ?? 0;
    const isB2B = !!buyerGstin;

    // A clean invoice is a real outcome, not a failed upsell — say so plainly
    // rather than manufacturing alarm.
    const isClean = totalIssues === 0;

    // Any real issue means the invoice is not verified, even if every issue
    // is low-severity — a reassuring "Low Risk" headline here is what let
    // people leave without paying OR leaving an email, since the free score
    // already told them "you're basically fine."
    const headline = isClean
        ? 'No compliance issues found'
        // No live GSTIN status claim: the paid report has never contained one.
        // Production has no GSTIN data provider, so every paid report so far
        // recorded the supplier's status as source 'offline'. The report says
        // so and links the portal; this page must not promise otherwise.
        : `⚠️ Audit Incomplete: ${totalIssues} ${totalIssues === 1 ? 'Issue' : 'Issues'} Flagged`;

    const severity = revealedIssue ? SEVERITY_STYLES[revealedIssue.severity] : null;
    const SeverityIcon = severity?.icon;

    const unlockLabel = isClean
        ? isB2B
            ? `Download Tally Prime XML, Purchase CSV & Audit PDF — ₹${SINGLE_CHECK_PRICE_RUPEES} →`
            : `Download Audit-Ready Verification PDF — ₹${SINGLE_CHECK_PRICE_RUPEES} →`
        : isB2B
            ? `Protect ${taxAmount !== undefined && taxAmount > 0 ? formatINR(taxAmount) : 'Your'} Input Tax Credit — ₹${SINGLE_CHECK_PRICE_RUPEES} →`
            // The report checks the bill's format and arithmetic; it cannot
            // establish that a seller is genuine, so it must not say it does.
            : `See Every Error & Full Bill Report — ₹${SINGLE_CHECK_PRICE_RUPEES} →`;

    return (
        <div className="mx-auto mt-8 w-full max-w-3xl space-y-6">
            {/* ── Summary ─────────────────────────────────────────────── */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h2 className="text-2xl font-bold text-slate-900">{headline}</h2>
                        <p className="mt-1 text-sm text-slate-500">
                            {passedCount} of {totalCheckCount} compliance checks passed
                        </p>
                    </div>
                    <div className="text-right">
                        <div
                            className={`text-4xl font-bold tabular-nums ${
                                isClean
                                    ? 'text-emerald-600'
                                    : healthScore >= 50
                                        ? 'text-amber-600'
                                        : 'text-red-600'
                            }`}
                        >
                            {healthScore}
                            <span className="text-lg font-medium text-slate-400">/100</span>
                        </div>
                        <p className="text-xs uppercase tracking-wide text-slate-400">Health score</p>
                    </div>
                </div>
            </div>

            {supplierGstin && (
                <LockedField
                    label={`Supplier GSTIN: ${supplierGstin}`}
                    hint={`Full GSTIN breakdown (State, PAN, Entity Type, Checksum): 🔒 Locked (Included in ₹${SINGLE_CHECK_PRICE_RUPEES} Report)`}
                />
            )}

            {isClean ? (
                /* ── Clean invoice — a paid hook, not a dead end ─────── */
                <div className="space-y-4">
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 sm:p-8">
                        <div className="flex items-start gap-3">
                            <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                            <div>
                                <h3 className="font-semibold text-emerald-900">
                                    Passed: {totalCheckCount}/{totalCheckCount} math &amp; format rules
                                </h3>
                                <p className="mt-1 text-sm text-emerald-800">
                                    No math or format errors. That is not the same as audit-proof — a
                                    buyer or auditor will still want it on record.
                                </p>
                            </div>
                        </div>
                    </div>

                    {isB2B ? (
                        /* A green pass banner alone gives a B2B buyer full
                           reassurance with no reason to unlock — so a clean
                           invoice gets the same Tally-voucher hook a flawed
                           one gets, not just a dead end. */
                        <div className="overflow-hidden rounded-2xl border-2 border-slate-900 bg-slate-900 p-6 text-white sm:p-8">
                            <h3 className="text-lg font-bold">Tally Prime XML + Audit Certificate Ready</h3>
                            <p className="mt-1 text-sm text-slate-300">
                                This invoice is clean and ready to post — the voucher below is generated
                                and waiting.
                            </p>

                            <div className="relative mt-4 overflow-hidden rounded-xl border border-white/20 bg-white/5">
                                <table className="w-full text-sm">
                                    <tbody>
                                        {supplierGstin && (
                                            <tr className="border-b border-white/10">
                                                <td className="px-4 py-2.5 text-slate-400">Supplier GSTIN</td>
                                                <td className="px-4 py-2.5 text-right font-mono">{supplierGstin}</td>
                                            </tr>
                                        )}
                                        {buyerGstin && (
                                            <tr className="border-b border-white/10">
                                                <td className="px-4 py-2.5 text-slate-400">Buyer GSTIN</td>
                                                <td className="px-4 py-2.5 text-right font-mono">{buyerGstin}</td>
                                            </tr>
                                        )}
                                        {taxableAmount !== undefined && taxableAmount > 0 && (
                                            <tr className="border-b border-white/10">
                                                <td className="px-4 py-2.5 text-slate-400">Taxable Value</td>
                                                <td className="px-4 py-2.5 text-right font-mono">{formatINR(taxableAmount)}</td>
                                            </tr>
                                        )}
                                        {taxAmount !== undefined && taxAmount > 0 && (
                                            <tr>
                                                <td className="px-4 py-2.5 text-slate-400">Tax</td>
                                                <td className="px-4 py-2.5 text-right font-mono">{formatINR(taxAmount)}</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                                <div className="absolute inset-0 flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px]">
                                    <span className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-900">
                                        <Lock className="h-3 w-3" />
                                        Tally voucher — locked
                                    </span>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                            <h3 className="mb-1 font-semibold text-slate-900">Put it on record</h3>
                            <p className="mb-4 text-sm text-slate-500">
                                A dated PDF showing every check this invoice passed — to send to your
                                buyer or keep on file for an audit.
                            </p>
                            <LockedField
                                label="Audit-ready verification certificate (PDF)"
                                hint="Every rule checked and every result, dated"
                            />
                        </div>
                    )}
                </div>
            ) : (
                <>
                    {taxAmount !== undefined && taxAmount > 0 && (
                        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-center sm:p-5">
                            <p className="font-semibold text-red-800">
                                🚨 {formatINR(taxAmount)} in Input Tax Credit (ITC) is at risk of rejection
                            </p>
                        </div>
                    )}

                    {/* ── The #1 issue, named but blurred ─────────────── */}
                    {revealedIssue && severity && SeverityIcon && (
                        <div className={`rounded-2xl border ${severity.border} ${severity.bg} p-6 sm:p-8`}>
                            <div className="mb-4 flex items-center gap-2">
                                <SeverityIcon className={`h-4 w-4 ${severity.text}`} />
                                <span className={`text-xs font-bold uppercase tracking-wide ${severity.text}`}>
                                    {severity.label} Error #1
                                </span>
                            </div>

                            {/* Category + severity only — the specific defect (title,
                                e.g. "HSN Code Missing — Line 1") stays paid. Naming
                                the category is enough to prove the check is real
                                without handing over what's wrong. */}
                            <h3 className="text-lg font-bold text-slate-900">
                                {revealedIssue.severity === 'critical' ? 'Critical Issue' : 'Issue'} Found in
                                Category: {revealedIssue.category}
                            </h3>

                            <div className="relative mt-4 overflow-hidden rounded-xl border border-white/60 bg-white/50">
                                <div aria-hidden className="select-none space-y-2 p-4 blur-sm">
                                    <p className="h-3 w-5/6 rounded bg-slate-300" />
                                    <p className="h-3 w-full rounded bg-slate-300" />
                                    <p className="h-3 w-2/3 rounded bg-slate-300" />
                                    <p className="h-3 w-1/2 rounded bg-slate-300" />
                                </div>
                                <div className="absolute inset-0 flex items-center justify-center bg-white/40">
                                    <span className="flex items-center gap-1.5 rounded-full bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-white">
                                        <Lock className="h-3 w-3" />
                                        Exact line, GST law reference &amp; corrected value — locked
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ── The rest, named but locked ──────────────────── */}
                    {lockedCount > 0 && (
                        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                            <h3 className="mb-1 font-semibold text-slate-900">
                                {lockedCount} more {lockedCount === 1 ? 'problem' : 'problems'} found
                            </h3>
                            <p className="mb-4 text-sm text-slate-500">
                                We know what each one is. Unlock to see the detail and the fix.
                            </p>

                            <ul className="space-y-2">
                                {lockedIssues.map((issue) => {
                                    const s = SEVERITY_STYLES[issue.severity];
                                    return (
                                        <li
                                            key={issue.id}
                                            className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-3"
                                        >
                                            <span className={`h-2 w-2 shrink-0 rounded-full ${s.dot}`} />
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm font-medium text-slate-800">
                                                    {issue.title}
                                                </p>
                                                <p className="text-xs text-slate-500">{issue.category}</p>
                                            </div>
                                            <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    )}
                </>
            )}

            {/* ── Unlock ──────────────────────────────────────────────── */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
                {!isClean && isB2B && invoiceTotal !== undefined && invoiceTotal > 0 && (
                    <p className="mb-4 text-sm text-slate-600">
                        This invoice is worth{' '}
                        <span className="font-bold text-slate-900">{formatINR(invoiceTotal)}</span>.
                        An error on it can hold up its payment or the buyer&apos;s tax credit.
                    </p>
                )}

                {requireEmail && (
                    <div className="mx-auto mb-4 max-w-sm text-left">
                        <label htmlFor="report-email" className="mb-1.5 block text-sm font-semibold text-slate-800">
                            Where should we send the report?
                        </label>
                        <Input
                            id="report-email"
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            placeholder="you@company.com"
                            value={reportEmail}
                            onChange={(e) => setReportEmail(e.target.value)}
                            onBlur={() => setEmailTouched(true)}
                            aria-invalid={showEmailError}
                            aria-describedby={showEmailError ? 'report-email-error' : 'report-email-hint'}
                            className={showEmailError ? 'border-red-400 focus-visible:ring-red-400' : undefined}
                        />
                        {showEmailError ? (
                            <p id="report-email-error" className="mt-1.5 text-xs text-red-600">
                                Enter an email address so the report can reach you.
                            </p>
                        ) : (
                            <p id="report-email-hint" className="mt-1.5 text-xs text-slate-500">
                                The report is emailed to you with a link that reopens it any time,
                                so you have a copy to send your buyer or CA.
                            </p>
                        )}
                    </div>
                )}

                <div className="mx-auto mb-4 max-w-sm text-left">
                    <label htmlFor="report-phone" className="mb-1.5 block text-sm font-semibold text-slate-800">
                        Mobile number <span className="font-normal text-slate-500">(optional)</span>
                    </label>
                    <div className="flex">
                        <span className="inline-flex items-center rounded-l-md border border-r-0 border-input bg-slate-50 px-3 text-sm text-slate-500">
                            +91
                        </span>
                        <Input
                            id="report-phone"
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel-national"
                            placeholder="98765 43210"
                            maxLength={14}
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            onBlur={() => setPhoneTouched(true)}
                            aria-invalid={showPhoneError}
                            aria-describedby={showPhoneError ? 'report-phone-error' : 'report-phone-hint'}
                            className={`rounded-l-none ${showPhoneError ? 'border-red-400 focus-visible:ring-red-400' : ''}`}
                        />
                    </div>
                    {showPhoneError ? (
                        <p id="report-phone-error" className="mt-1.5 text-xs text-red-600">
                            Enter a 10-digit Indian mobile number, or leave it blank.
                        </p>
                    ) : (
                        <p id="report-phone-hint" className="mt-1.5 text-xs text-slate-500">
                            Optional. Razorpay asks for it before UPI; entering it here skips that step.
                        </p>
                    )}
                </div>

                <Button
                    size="lg"
                    onClick={() => {
                        if (emailMissing || !phoneAcceptable) {
                            setEmailTouched(true);
                            setPhoneTouched(true);
                            return;
                        }
                        onUnlock(reportEmail.trim(), phoneBlank ? '' : `+91${phoneDigits}`);
                    }}
                    // Not disabled on a missing email: a dead button explains
                    // nothing. Let it be pressed and say why.
                    disabled={isProcessing}
                    // The label carries the rupee amount at risk and the price; on a
                    // 375px phone it overflowed and was clipped at both ends,
                    // hiding "₹49". Let it wrap instead.
                    className="h-auto min-h-12 w-full max-w-sm whitespace-normal py-3 text-base font-bold leading-snug"
                >
                    {isProcessing ? (
                        'Processing Payment...'
                    ) : (
                        <>
                            <Zap className="mr-2 h-4 w-4" />
                            {unlockLabel}
                        </>
                    )}
                </Button>

                {/* B2C guests (no buyer GSTIN) don't care about ITC/GSTR-2B —
                    all our real post-#74 checks so far were someone checking
                    a personal gadget bill, not a firm's purchase register. */}
                <ul className="mx-auto mt-5 max-w-sm space-y-2 text-left text-sm text-slate-600">
                    {isClean ? (
                        <>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Step-by-step fixes you can apply in Tally or Zoho
                            </li>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Downloadable PDF report for your buyer or CA
                            </li>
                        </>
                    ) : isB2B ? (
                        <>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Every issue explained, with the corrected value
                            </li>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Export validated invoice to Tally Prime XML &amp; Purchase Register CSV
                            </li>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Downloadable PDF report for your buyer or CA
                            </li>
                        </>
                    ) : (
                        <>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Seller GSTIN forensics{supplierGstin ? ` (${supplierGstin})` : ''}: state, PAN,
                                business type &amp; checksum, with a link to check its live status on the GST portal
                            </li>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Reveal the exact error{revealedIssue ? ` in ${revealedIssue.category}` : ''}{' '}
                                and the correct value
                            </li>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                Downloadable bill verification PDF
                            </li>
                        </>
                    )}
                </ul>

                <p className="mt-5 text-xs text-slate-400">
                    One-time payment · Full refund within 48 hours if the report is wrong
                </p>
                <p className="mt-1.5 flex items-center justify-center gap-1.5 text-xs text-slate-400">
                    <Lock className="h-3 w-3" aria-hidden />
                    Secured by Razorpay · UPI, cards &amp; netbanking
                </p>
            </div>
        </div>
    );
}
