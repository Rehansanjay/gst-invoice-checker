'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ArrowLeft, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ReportViewer from '@/components/ReportViewer';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { ParsedInvoice, ValidationResult } from '@/types';

export default function ReportPage() {
    const params = useParams();
    const router = useRouter();
    const { user, loading: authLoading } = useAuth();

    const checkId = params?.id as string;
    // A signed link from the report email. Guests who paid have no account,
    // so the link itself is their access (see /api/report/[id]).
    const linkToken = useSearchParams().get('t');
    const isGuestLink = !!linkToken;

    const [report, setReport] = useState<{
        validationResult: ValidationResult;
        invoiceNumber: string;
        invoiceData?: ParsedInvoice;
    } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!isGuestLink && !authLoading && !user) {
            router.replace('/login');
        }
    }, [user, authLoading, router, isGuestLink]);

    useEffect(() => {
        if (!checkId) return;
        if (isGuestLink) {
            fetchGuestReport();
            return;
        }
        if (authLoading || !user) return;
        fetchReport();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [checkId, user, authLoading, isGuestLink]);

    const fetchGuestReport = async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/report/${checkId}?t=${encodeURIComponent(linkToken ?? '')}`);
            const data = await res.json();
            if (!res.ok) {
                setError(data.error || 'Report not found.');
                return;
            }
            setReport({
                validationResult: data.validationResult,
                invoiceNumber: data.invoiceNumber,
                invoiceData: data.invoiceData,
            });
        } catch (err) {
            setError('Failed to load report. Please try again.');
            console.error('fetchGuestReport error:', err);
        } finally {
            setLoading(false);
        }
    };

    const fetchReport = async () => {
        setLoading(true);
        setError(null);

        try {
            const { data, error: dbError } = await supabase
                .from('checks')
                .select('id, invoice_number, validation_result, parsed_data, supplier_gstin, buyer_gstin, line_items, invoice_date, invoice_total_amount, taxable_total_amount, total_tax_amount, user_id')
                .eq('id', checkId)
                .single();

            if (dbError || !data) {
                setError('Report not found. It may have been deleted or you may not have access.');
                return;
            }

            // Only the owner can view their report
            if (data.user_id !== user?.id) {
                setError('You do not have permission to view this report.');
                return;
            }

            // Try validation_result column first, fall back to parsed result
            const validationResult: ValidationResult | null =
                data.validation_result ?? null;

            if (!validationResult) {
                setError('Report data is incomplete. Please re-validate this invoice.');
                return;
            }

            // `parsed_data` is the authoritative snapshot when present; older
            // rows predate that column, so fall back to reconstructing from
            // the individual columns rather than hiding the export buttons
            // for every report saved before it existed.
            const invoiceData: ParsedInvoice | undefined = data.parsed_data ?? (
                data.supplier_gstin
                    ? {
                        invoiceNumber: data.invoice_number || '',
                        invoiceDate: data.invoice_date || '',
                        supplierGSTIN: data.supplier_gstin,
                        buyerGSTIN: data.buyer_gstin || '',
                        lineItems: data.line_items || [],
                        taxableTotalAmount: data.taxable_total_amount || 0,
                        totalTaxAmount: data.total_tax_amount || 0,
                        invoiceTotalAmount: data.invoice_total_amount || 0,
                    }
                    : undefined
            );

            setReport({
                validationResult,
                invoiceNumber: data.invoice_number || 'Invoice',
                invoiceData,
            });
        } catch (err) {
            setError('Failed to load report. Please try again.');
            console.error('fetchReport error:', err);
        } finally {
            setLoading(false);
        }
    };

    // Loading states
    if ((!isGuestLink && authLoading) || (loading && !error)) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
                <div className="text-center space-y-3">
                    <Loader2 className="w-10 h-10 animate-spin text-primary mx-auto" />
                    <p className="text-muted-foreground text-sm">Loading report...</p>
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
                <div className="text-center max-w-md space-y-4 p-6">
                    <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto">
                        <AlertTriangle className="w-8 h-8 text-red-500" />
                    </div>
                    <h2 className="text-xl font-bold">Report Not Found</h2>
                    <p className="text-muted-foreground text-sm">{error}</p>
                    <div className="flex gap-3 justify-center">
                        <Button variant="outline" onClick={() => router.back()}>
                            <ArrowLeft className="w-4 h-4 mr-2" />
                            Go Back
                        </Button>
                        <Button asChild>
                            <Link href={isGuestLink ? '/check' : '/dashboard/history'}>
                                {isGuestLink ? 'Check an invoice' : 'View All Reports'}
                            </Link>
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    if (!report) return null;

    return (
        <div className="min-h-screen bg-slate-50">
            {/* Header */}
            <header className="bg-white border-b sticky top-0 z-10">
                <div className="container mx-auto px-4 h-14 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => router.back()}
                            className="gap-1.5 text-muted-foreground hover:text-foreground"
                        >
                            <ArrowLeft className="w-4 h-4" />
                            Back
                        </Button>
                        <span className="text-sm font-medium text-muted-foreground hidden sm:inline">
                            Report · {report.invoiceNumber}
                        </span>
                    </div>
                    <div className="flex items-center gap-3">
                        {!isGuestLink && (
                            <Link href="/dashboard/history">
                                <Button variant="ghost" size="sm" className="text-muted-foreground">
                                    History
                                </Button>
                            </Link>
                        )}
                        <Link href="/check">
                            <Button size="sm" className="gap-1.5">
                                Check New Invoice
                            </Button>
                        </Link>
                    </div>
                </div>
            </header>

            {/* Report */}
            <main className="container mx-auto px-4 py-8">
                <ReportViewer
                    result={report.validationResult}
                    invoiceNumber={report.invoiceNumber}
                    invoiceData={report.invoiceData}
                />
            </main>
        </div>
    );
}
