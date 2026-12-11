'use client';

import { useState } from 'react';
import { PreviewResult } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Lock, Zap, AlertTriangle, AlertCircle, Info, CheckCircle2, ShieldCheck } from 'lucide-react';
import { QUICK_CHECK_PRICE_LABEL } from '@/lib/pricing';

interface CheckResultPreviewProps {
    result: PreviewResult;
    /** Receives the address the report should be sent to ('' when signed in). */
    onUnlock: (reportEmail: string) => void;
    isProcessing: boolean;
    /**
     * Ask a guest where to send the report before taking their money.
     *
     * Not a growth tactic — a delivery requirement. The one person who has paid
     * for a check read it on screen, closed the tab, and kept nothing: no PDF,
     * no copy to show their accountant, and no way for us to reach them. The
     * send has existed in checkProcessingService all along, gated on
     * `check.guest_email`, which /check hardcoded to '' — so email_logs held
     * zero rows and not one of 43 checks ever carried an address.
     */
    requireEmail?: boolean;
    /** A signed-in user's address, so nobody is asked for what we already have. */
    defaultEmail?: string;
    /** Invoice total, used to frame the price against what is actually at stake. */
    invoiceTotal?: number;
    /**
     * GST charged on the invoice. This, not the invoice total, is the number
     * that justifies the price: the only person who has ever paid for a check
     * had ₹1,74,600 of input tax credit riding on an invoice that charged tax
     * on a reverse-charge supply. A line about the invoice being "worth
     * ₹11,44,600" says nothing about what they stand to lose.
     */
    taxAtRisk?: number;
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
    taxAtRisk,
    requireEmail = false,
    defaultEmail = '',
}: CheckResultPreviewProps) {
    const [reportEmail, setReportEmail] = useState(defaultEmail);
    const [emailTouched, setEmailTouched] = useState(false);

    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(reportEmail.trim());
    const emailMissing = requireEmail && !emailOk;
    const showEmailError = emailTouched && emailMissing;
    const {
        healthScore,
        scoreBreakdown,
        revealedIssue,
        lockedIssues,
        passedCount,
        totalCheckCount,
    } = result;

    const totalIssues = scoreBreakdown?.totalIssues ?? 0;
    const criticalCount = scoreBreakdown?.criticalCount ?? 0;
    const lockedCount = lockedIssues?.length ?? 0;

    // A clean invoice is a real outcome, not a failed upsell — say so plainly
    // rather than manufacturing alarm.
    const isClean = totalIssues === 0;

    const headline = isClean
        ? 'No compliance issues found'
        : criticalCount > 0
            ? `${criticalCount} critical ${criticalCount === 1 ? 'problem' : 'problems'} on this invoice`
            : `${totalIssues} ${totalIssues === 1 ? 'issue' : 'issues'} on this invoice`;

    const severity = revealedIssue ? SEVERITY_STYLES[revealedIssue.severity] : null;
    const SeverityIcon = severity?.icon;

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
                                healthScore >= 80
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

            {isClean ? (
                /* ── Clean invoice ──────────────────────────────────── */
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 sm:p-8">
                    <div className="flex items-start gap-3">
                        <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                        <div>
                            <h3 className="font-semibold text-emerald-900">
                                This invoice passed all {totalCheckCount} checks
                            </h3>
                            <p className="mt-1 text-sm text-emerald-800">
                                Nothing needs fixing. If you want it on record — a signed PDF report
                                showing every check that passed, to send to your buyer or keep for an
                                audit — you can download the full report below.
                            </p>
                        </div>
                    </div>
                </div>
            ) : (
                <>
                    {/* ── The one issue explained free ────────────────── */}
                    {revealedIssue && severity && SeverityIcon && (
                        <div className={`rounded-2xl border ${severity.border} ${severity.bg} p-6 sm:p-8`}>
                            <div className="mb-4 flex items-center gap-2">
                                <SeverityIcon className={`h-4 w-4 ${severity.text}`} />
                                <span className={`text-xs font-bold uppercase tracking-wide ${severity.text}`}>
                                    {severity.label}
                                </span>
                                <span className="text-xs text-slate-400">·</span>
                                <span className="text-xs font-medium text-slate-500">
                                    {revealedIssue.category}
                                </span>
                                <span className="ml-auto rounded-full bg-white/70 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                                    Shown free
                                </span>
                            </div>

                            <h3 className="text-lg font-bold text-slate-900">{revealedIssue.title}</h3>
                            <p className="mt-2 text-sm leading-relaxed text-slate-700">
                                {revealedIssue.description}
                            </p>

                            {revealedIssue.location && (
                                <p className="mt-3 text-sm text-slate-600">
                                    <span className="font-semibold">Where:</span> {revealedIssue.location}
                                </p>
                            )}

                            {revealedIssue.found !== undefined && (
                                <p className="mt-1 text-sm text-slate-600">
                                    <span className="font-semibold">Your invoice says:</span>{' '}
                                    <span className="font-mono">{String(revealedIssue.found)}</span>
                                </p>
                            )}

                            {revealedIssue.impact && (
                                <p className="mt-3 text-sm font-medium text-slate-800">
                                    {revealedIssue.impact}
                                </p>
                            )}

                            {revealedIssue.gstLawContext && (
                                <p className="mt-3 border-t border-white/60 pt-3 text-xs text-slate-500">
                                    {revealedIssue.gstLawContext}
                                </p>
                            )}

                            <div className="mt-5 grid gap-3 sm:grid-cols-2">
                                <LockedField
                                    label="What it should be"
                                    hint="The corrected value for this field"
                                />
                                <LockedField
                                    label="How to fix it"
                                    hint="Step-by-step correction for this error"
                                />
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
                {/* Lead with the tax, because that is the money in question. An
                    invoice's value is the supplier's revenue; the GST on it is
                    what the buyer claims back, and a defective invoice is what
                    puts that claim in doubt. Fall back to the invoice value only
                    for zero-tax invoices (exports, nil-rated, bills of supply),
                    where there is no credit to lose. */}
                {!isClean && taxAtRisk !== undefined && taxAtRisk > 0 ? (
                    <p className="mb-4 text-sm text-slate-600">
                        <span className="font-bold text-slate-900">{formatINR(taxAtRisk)}</span> of
                        this invoice is GST. Input tax credit can be claimed only against a valid tax
                        invoice under Section 16(2)(a) — which is exactly what these issues put in
                        doubt.
                    </p>
                ) : !isClean && invoiceTotal !== undefined && invoiceTotal > 0 ? (
                    <p className="mb-4 text-sm text-slate-600">
                        This invoice is worth{' '}
                        <span className="font-bold text-slate-900">{formatINR(invoiceTotal)}</span>,
                        and a rejected invoice is not a paid one.
                    </p>
                ) : null}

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
                                The PDF is emailed to you as well as shown here, so you have a copy
                                to send your buyer or CA.
                            </p>
                        )}
                    </div>
                )}

                <Button
                    size="lg"
                    onClick={() => {
                        if (emailMissing) {
                            setEmailTouched(true);
                            return;
                        }
                        onUnlock(reportEmail.trim());
                    }}
                    // Deliberately not disabled on a missing email: a dead button
                    // explains nothing. Let it be pressed and show the reason.
                    disabled={isProcessing}
                    className="h-12 w-full max-w-sm text-base font-bold"
                >
                    {isProcessing ? (
                        'Processing Payment...'
                    ) : (
                        <>
                            <Zap className="mr-2 h-4 w-4" />
                            {isClean
                                ? `Get the full report — ${QUICK_CHECK_PRICE_LABEL}`
                                : `Unlock all fixes — ${QUICK_CHECK_PRICE_LABEL}`}
                        </>
                    )}
                </Button>

                <ul className="mx-auto mt-5 max-w-sm space-y-2 text-left text-sm text-slate-600">
                    {!isClean && (
                        <li className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            Every issue explained, with the corrected value
                        </li>
                    )}
                    <li className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        Step-by-step fixes you can apply in Tally or Zoho
                    </li>
                    <li className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        Downloadable PDF report for your buyer or CA
                    </li>
                </ul>

                <p className="mt-5 text-xs text-slate-400">
                    One-time payment · Full refund within 48 hours if the report is wrong
                </p>
            </div>
        </div>
    );
}
