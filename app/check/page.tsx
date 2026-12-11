'use client';

import { useState, useRef, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Upload, X, ZoomIn, FileImage, Lock, CreditCard, Loader2, Sparkles, Zap } from 'lucide-react';
import InvoiceForm from '@/components/InvoiceForm';
import ReportViewer from '@/components/ReportViewer';
import ProcessingView, { type ProcessingMode } from '@/components/ProcessingView';
import CheckResultPreview from '@/components/CheckResultPreview';
import EmailReportCapture from '@/components/EmailReportCapture';
import FeedbackPrompt from '@/components/FeedbackPrompt';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ParsedInvoice, ValidationResult, PreviewResult } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { track, trackPurchase } from '@/lib/analytics';
import { QUICK_CHECK_PRICE_LABEL } from '@/lib/pricing';
import { toast } from 'sonner';
import type { RazorpaySuccessResponse, RazorpayFailureResponse } from '@/types/razorpay';

const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
        if (window.Razorpay) {
            resolve(true);
            return;
        }
        const existingScript = document.getElementById('razorpay-script');
        if (existingScript) {
            existingScript.remove();
        }
        const script = document.createElement('script');
        script.id = 'razorpay-script';
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.onload = () => {
            console.log('Razorpay script loaded');
            resolve(true);
        };
        script.onerror = () => {
            console.error('Failed to load Razorpay script');
            resolve(false);
        };
        document.body.appendChild(script);
    });
};

function CheckPageInner() {
    const router = useRouter();
    const { user, loading } = useAuth();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
    const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
    const [invoiceDataForPayment, setInvoiceDataForPayment] = useState<ParsedInvoice | null>(null);
    const [uploadedImage, setUploadedImage] = useState<string | null>(null);
    const [imageName, setImageName] = useState<string>('');
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [processingStep, setProcessingStep] = useState<string>('');
    // Drives which copy ProcessingView shows — the free validation flow has no
    // payment step and must not claim one.
    const [processingMode, setProcessingMode] = useState<ProcessingMode>('validate');
    const [outOfCredits, setOutOfCredits] = useState(false);
    const [isOcrLoading, setIsOcrLoading] = useState(false);
    const [extractedData, setExtractedData] = useState<Partial<ParsedInvoice> | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const uploadedFileRef = useRef<File | null>(null);

    // ── Read UTM & referral params from URL ──────────────────────────
    const searchParams = useSearchParams();
    const utmSource = searchParams.get('utm_source');
    const utmMedium = searchParams.get('utm_medium');
    const utmCampaign = searchParams.get('utm_campaign');
    const refCode = searchParams.get('ref');

    useEffect(() => {
        loadRazorpayScript();
    }, []);

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp', 'application/pdf'];
        if (!allowedTypes.includes(file.type)) {
            alert('Please upload an image (JPG, PNG, WebP) or PDF file.');
            return;
        }
        if (file.size > 10 * 1024 * 1024) {
            alert('File too large. Maximum 10MB.');
            return;
        }

        setImageName(file.name);
        uploadedFileRef.current = file;
        setExtractedData(null);

        if (file.type === 'application/pdf') {
            setUploadedImage('pdf');
        } else {
            const reader = new FileReader();
            reader.onload = (event) => {
                setUploadedImage(event.target?.result as string);
            };
            reader.readAsDataURL(file);
        }

        if (fileInputRef.current) fileInputRef.current.value = '';

        // Kick off OCR extraction
        runOcr(file);
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        const syntheticEvent = { target: { files: e.dataTransfer.files, value: '' } } as unknown as React.ChangeEvent<HTMLInputElement>;
        handleFileSelect(syntheticEvent);
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = () => setIsDragging(false);

    const runOcr = async (file: File) => {
        setIsOcrLoading(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            const res = await fetch('/api/ocr-extract', { method: 'POST', body: fd });
            const data = await res.json();
            if (res.ok && data.success && data.extracted) {
                const e = data.extracted;
                // Only apply fields that were actually found
                const partial: Partial<ParsedInvoice> = {};
                if (e.supplierGSTIN) partial.supplierGSTIN = e.supplierGSTIN;
                if (e.buyerGSTIN) partial.buyerGSTIN = e.buyerGSTIN;
                if (e.supplierName) partial.supplierName = e.supplierName;
                if (e.buyerName) partial.buyerName = e.buyerName;
                if (e.invoiceNumber) partial.invoiceNumber = e.invoiceNumber;
                if (e.invoiceDate) partial.invoiceDate = e.invoiceDate;
                if (e.hsnCode || e.taxableAmount) {
                    partial.lineItems = [{
                        lineNumber: 1,
                        description: '',
                        hsnCode: e.hsnCode || '',
                        quantity: 1,
                        rate: e.taxableAmount || 0,
                        taxableAmount: e.taxableAmount || 0,
                        taxRate: 18,
                        taxType: e.taxType as 'CGST_SGST' | 'IGST',
                        cgst: e.cgst || 0,
                        sgst: e.sgst || 0,
                        igst: e.igst || 0,
                        totalAmount: e.totalAmount || 0,
                    }];
                }
                const filledCount = Object.keys(partial).length;
                if (filledCount > 0) {
                    setExtractedData(partial);
                    toast.success(`✓ Auto-filled ${filledCount} field${filledCount > 1 ? 's' : ''} from your document`);
                } else {
                    toast.info('OCR complete — no fields detected. Please fill manually.');
                }
            } else {
                toast.warning(data.error || 'Could not extract data — please fill manually.');
            }
        } catch {
            toast.warning('OCR failed — please fill in the form manually.');
        } finally {
            setIsOcrLoading(false);
        }
    };

    const removeImage = () => {
        setUploadedImage(null);
        setImageName('');
        setIsFullscreen(false);
        setExtractedData(null);
        uploadedFileRef.current = null;
    };

    const handleSubmit = async (invoiceData: ParsedInvoice) => {
        console.log('handleSubmit called, user:', user?.email ?? 'guest', 'loading:', loading);

        if (loading) {
            console.log('Auth still loading, ignoring submit');
            return;
        }

        setIsProcessing(true);
        // Reset from any earlier unlock attempt, so a re-check after an
        // abandoned or failed payment does not show payment copy.
        setProcessingMode('validate');
        setProcessingStep('Starting...');
        const flow = user ? 'user' : 'guest';
        track('check_submitted', { flow });

        try {
            if (user) {
                console.log('Logged-in user flow starting...');
                setProcessingStep('Validating invoice...');

                const response = await fetch('/api/validate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ invoiceData }),
                });

                const data = await response.json();
                console.log('Validate response:', data);

                if (!response.ok) {
                    if (data.code === 'insufficient_credits') {
                        setOutOfCredits(true);
                        setIsProcessing(false);
                        setProcessingStep('');
                        return;
                    }
                    throw new Error(data.error || 'Validation failed');
                }

                if (data.success || data.result) {
                    setValidationResult(data.result);
                    track('check_completed', { flow, issues: data.result?.issuesFound?.length ?? 0 });
                } else {
                    throw new Error(data.error || 'Unknown validation error');
                }

                setIsProcessing(false);

            } else {
                console.log('Guest flow starting (Preview)...');
                setProcessingStep('Analyzing invoice...');

                setInvoiceDataForPayment(invoiceData);

                const response = await fetch('/api/preview-check', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ invoiceData }),
                });

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.error || 'Preview failed');
                }

                setPreviewResult(data.result);
                track('check_completed', {
                    flow,
                    issues: (data.result?.revealedIssue ? 1 : 0) + (data.result?.lockedIssues?.length ?? 0),
                    health_score: data.result?.healthScore,
                });
                setIsProcessing(false);
                setProcessingStep('');
                toast.success('Analysis complete! Issues found.');
            }

        } catch (error) {
            console.error('handleSubmit error:', error);
            track('check_failed', { flow });
            toast.error((error instanceof Error && error.message) || 'Something went wrong. Please try again.');
            setIsProcessing(false);
            setProcessingStep('');
        }
    };

    const handleUnlockReport = async (reportEmail: string) => {
        if (!invoiceDataForPayment) {
            toast.error('Session expired. Please re-enter details.');
            return;
        }

        // A signed-in user's address comes from their account; a guest's comes
        // from the field in the unlock panel. Either way it has to reach
        // /api/quick-check, which writes it to checks.guest_email — the column
        // checkProcessingService reads to decide whether to send the report.
        const deliveryEmail = (user?.email || reportEmail || '').trim();

        track('unlock_clicked', { item: 'single_check' });
        setIsProcessing(true);
        setProcessingMode('payment');
        setProcessingStep('Initializing payment...');

        try {
            console.log('Calling /api/quick-check...');
            const requestBody = {
                invoiceData: invoiceDataForPayment,
                guestEmail: deliveryEmail,
                // Attribution — pass through from URL params
                utm_source: utmSource || undefined,
                utm_medium: utmMedium || undefined,
                utm_campaign: utmCampaign || undefined,
                ref_code: refCode || undefined,
            };

            const orderResponse = await fetch('/api/quick-check', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestBody),
            });

            const orderData = await orderResponse.json();

            if (!orderResponse.ok || !orderData.orderId) {
                throw new Error(orderData.error || 'Failed to create payment order');
            }

            if (!window.Razorpay) {
                await loadRazorpayScript();
            }

            if (!window.Razorpay) {
                throw new Error('Payment gateway failed to load.');
            }

            setProcessingStep('Opening payment...');

            const options = {
                key: orderData.razorpayKeyId || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
                amount: orderData.amount,
                currency: 'INR',
                name: 'InvoiceCheck.in',
                description: `GST Invoice Validation — ${QUICK_CHECK_PRICE_LABEL}`,
                image: 'https://invoicecheck.in/invoicecheck-logo.svg',
                order_id: orderData.orderId,

                handler: async function (response: RazorpaySuccessResponse) {
                    console.log('Payment success response:', response);
                    setProcessingStep('Verifying payment...');

                    try {
                        const resultResponse = await fetch('/api/process-check', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                checkId: orderData.checkId,
                                paymentId: orderData.paymentId,
                                razorpayPaymentId: response.razorpay_payment_id,
                                razorpayOrderId: response.razorpay_order_id,
                                razorpaySignature: response.razorpay_signature,
                            }),
                        });

                        const data = await resultResponse.json();

                        if (!resultResponse.ok || !data.success) {
                            throw new Error(data.error || 'Processing failed');
                        }

                        trackPurchase('single_check', response.razorpay_payment_id, orderData.amount / 100);
                        toast.success('Payment verified! Showing your report.');
                        setValidationResult(data.result);
                        setPreviewResult(null);
                        setIsProcessing(false);

                    } catch (err) {
                        console.error('Process-check error:', err);
                        toast.error('Payment processing failed. Contact support.');
                        setIsProcessing(false);
                    }
                },

                // Without this Razorpay recorded the payer as void@razorpay.com,
                // its placeholder for "no address collected" — so even the
                // gateway held no way to reach the one person who paid.
                ...(deliveryEmail ? { prefill: { email: deliveryEmail } } : {}),

                modal: {
                    ondismiss: () => {
                        track('checkout_dismissed', { item: 'single_check' });
                        setIsProcessing(false);
                        setProcessingStep('');
                        toast('Payment cancelled');
                    },
                },

                theme: {
                    color: '#6d28d9',
                },
            };

            const rzp = new window.Razorpay(options);
            rzp.on('payment.failed', (response: RazorpayFailureResponse) => {
                track('payment_failed', { item: 'single_check' });
                toast.error(`Payment failed: ${response.error.description}`);
                setIsProcessing(false);
            });

            rzp.open();
            track('checkout_opened', { item: 'single_check' });

        } catch (error) {
            console.error('Payment error:', error);
            toast.error((error instanceof Error && error.message) || 'Payment initiation failed.');
            setIsProcessing(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50">
            <header className="bg-white border-b sticky top-0 z-10">
                <div className="container mx-auto px-4 h-14 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 shrink-0">
                        <button onClick={() => router.push('/')} className="text-muted-foreground hover:text-foreground transition-colors">
                            <ArrowLeft className="w-5 h-5" />
                        </button>
                        <h1
                            className="text-base sm:text-xl font-bold tracking-tight cursor-pointer"
                            onClick={() => router.push('/')}
                        >
                            InvoiceCheck.in
                        </h1>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        {(validationResult || previewResult) && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-xs sm:text-sm px-2 sm:px-3"
                                onClick={() => {
                                    setValidationResult(null);
                                    setPreviewResult(null);
                                    setInvoiceDataForPayment(null);
                                }}
                            >
                                <span className="hidden sm:inline">Check Another Invoice</span>
                                <span className="sm:hidden">Retry</span>
                            </Button>
                        )}
                        {!loading && !user && (
                            <Button variant="outline" size="sm" className="text-xs sm:text-sm px-2 sm:px-3" onClick={() => router.push('/')}>
                                <span className="hidden sm:inline">Sign In / Sign Up</span>
                                <span className="sm:hidden">Sign In</span>
                            </Button>
                        )}
                    </div>
                </div>
            </header>

            <main className="container mx-auto px-4 py-8">
                {isProcessing ? (
                    <div className="flex flex-col items-center justify-center min-h-[60vh]">
                        <ProcessingView mode={processingMode} />
                        <p className="mt-4 text-muted-foreground animate-pulse">{processingStep}</p>
                    </div>
                ) : outOfCredits ? (
                    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
                        <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mb-6">
                            <Lock className="w-10 h-10 text-red-500" />
                        </div>
                        <h2 className="text-2xl font-bold mb-2">Free Trial Used</h2>
                        <p className="text-muted-foreground max-w-md mb-6">
                            You&apos;ve used your 1 free invoice check. Purchase a credit pack to keep validating GST invoices.
                        </p>
                        <div className="flex gap-3">
                            <Button size="lg" className="gap-2" onClick={() => router.push('/pricing')}>
                                <CreditCard className="w-5 h-5" /> View Pricing Plans
                            </Button>
                            <Button size="lg" variant="outline" onClick={() => setOutOfCredits(false)}>
                                Go Back
                            </Button>
                        </div>
                    </div>
                ) : validationResult ? (
                    <>
                        <div data-clarity-mask="true">
                            <ReportViewer result={validationResult} />
                        </div>
                        <div className="mx-auto mt-6 w-full max-w-3xl">
                            <FeedbackPrompt tool="check" />
                        </div>
                    </>
                ) : previewResult ? (
                    <>
                        <div data-clarity-mask="true">
                            <CheckResultPreview
                                result={previewResult}
                                onUnlock={handleUnlockReport}
                                isProcessing={isProcessing}
                                invoiceTotal={invoiceDataForPayment?.invoiceTotalAmount}
                                taxAtRisk={invoiceDataForPayment?.totalTaxAmount}
                                requireEmail={!user}
                                defaultEmail={user?.email ?? ''}
                            />
                        </div>
                        <div className="mx-auto mt-6 w-full max-w-3xl">
                            {/* Only issue titles are sent — the email carries the
                                same depth as the free tier, never the fixes.

                                The unlock panel directly above now asks for an
                                email too, so these two boxes sit a hundred
                                pixels apart and must not read as alternatives
                                to each other. This one is explicitly the
                                don't-pay path: same free summary that is
                                already on screen, no fixes. Without that
                                framing a visitor who meant to buy types their
                                address into the wrong box and gets a free
                                summary instead of the report. */}
                            <EmailReportCapture
                                source="check"
                                summary={{
                                    invoiceNumber: invoiceDataForPayment?.invoiceNumber ?? '',
                                    healthScore: previewResult.healthScore,
                                    issueTitles: [
                                        ...(previewResult.revealedIssue ? [previewResult.revealedIssue.title] : []),
                                        ...previewResult.lockedIssues.map((i) => i.title),
                                    ],
                                }}
                                heading="Not buying the report? Email yourself the free summary"
                                subheading="Just what is on screen above — the issues by name, without the corrected values or the fixes."
                            />
                            <div className="mt-4">
                                <FeedbackPrompt tool="check" />
                            </div>
                        </div>
                    </>
                ) : (
                    <>
                        <div className="mb-8 text-center max-w-2xl mx-auto">
                            <div className="inline-flex items-center gap-1.5 bg-primary/10 text-primary text-xs font-semibold px-3 py-1 rounded-full mb-3">
                                <Zap className="w-3 h-3" />
                                AI-Powered Validation
                            </div>
                            <h2 className="text-3xl font-bold mb-2 bg-gradient-to-r from-foreground via-foreground to-primary/70 bg-clip-text text-transparent">
                                Enter Invoice Details
                            </h2>
                            <p className="text-muted-foreground">
                                Fill in your invoice information for instant GST compliance validation.
                            </p>
                        </div>

                        {/* Manual Entry Recommendation */}
                        <div className="max-w-2xl mx-auto mb-6">
                            <div className="flex items-start gap-3 px-4 py-3 bg-blue-50 border border-blue-200 rounded-lg text-sm">
                                <div className="shrink-0 mt-0.5">
                                    <svg className="w-4 h-4 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
                                        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                                    </svg>
                                </div>
                                <div>
                                    {/* This banner used to open with "enter data manually for best
                                        results" and describe the OCR as unreliable. 38 people a month
                                        reached this page and only 10 submitted: the ask jumps from
                                        pasting one GSTIN on the home page to transcribing a whole
                                        invoice, and the one shortcut that avoids that was being
                                        argued against in its own tooltip. Lead with the upload, keep
                                        the caveat, and say what the free check actually returns so
                                        nobody does the work before learning the price. */}
                                    <p className="font-semibold text-blue-900 mb-0.5">Upload your invoice — we&apos;ll fill this in</p>
                                    <p className="text-blue-700">
                                        Drop a PDF or photo on the left and the fields fill themselves. Check the
                                        values before submitting, and type anything the scan misreads.
                                        Your free check tells you what&apos;s wrong with the invoice; the{' '}
                                        {QUICK_CHECK_PRICE_LABEL} report adds how to fix each issue.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                            {/* Upload panel — compact on mobile, sticky sidebar on desktop */}
                            <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
                                <Card
                                    className={`p-4 border-2 border-dashed bg-white shadow-sm transition-all duration-200 ${isDragging ? 'border-primary bg-primary/5 scale-[1.01]' : 'border-slate-200'
                                        }`}
                                    onDrop={handleDrop}
                                    onDragOver={handleDragOver}
                                    onDragLeave={handleDragLeave}
                                >
                                    <div className="flex items-center justify-between mb-4">
                                        <h3 className="font-semibold text-sm uppercase tracking-wide text-muted-foreground">
                                            Invoice Preview
                                        </h3>
                                        {uploadedImage && (
                                            <span className="text-xs bg-green-100 text-green-800 px-2 py-0.5 rounded font-medium">
                                                ✓ Loaded
                                            </span>
                                        )}
                                    </div>

                                    {isOcrLoading ? (
                                        <div className="bg-slate-50 rounded-lg aspect-[3/4] flex flex-col items-center justify-center gap-3">
                                            <Loader2 className="w-10 h-10 text-primary animate-spin" />
                                            <p className="font-semibold text-sm">Reading document...</p>
                                            <p className="text-xs text-muted-foreground">Extracting invoice fields</p>
                                        </div>
                                    ) : !uploadedImage ? (
                                        <div
                                            onClick={() => fileInputRef.current?.click()}
                                            className={`rounded-lg text-center cursor-pointer transition-all border
                                                /* Mobile: compact horizontal strip; Desktop: tall card */
                                                p-6 lg:aspect-[3/4] lg:p-12
                                                flex flex-col items-center justify-center gap-3
                                                ${isDragging
                                                    ? 'bg-primary/5 border-primary border-solid'
                                                    : 'bg-slate-50 hover:bg-slate-100 border-transparent hover:border-primary/20'
                                                }`}
                                        >
                                            <div className={`w-12 h-12 lg:w-16 lg:h-16 rounded-full shadow-sm flex items-center justify-center transition-colors ${isDragging ? 'bg-primary/10' : 'bg-white'
                                                }`}>
                                                <Upload className={`w-6 h-6 lg:w-8 lg:h-8 transition-colors ${isDragging ? 'text-primary scale-110' : 'text-primary'}`} />
                                            </div>
                                            <div>
                                                <p className="font-semibold mb-1 text-sm">{isDragging ? 'Drop to upload!' : 'Upload PDF/Image'}</p>
                                                <p className="text-xs text-muted-foreground">
                                                    {isDragging ? 'Release to auto-fill fields' : 'Drag & drop or tap. Max 10MB. Auto-fills form.'}
                                                </p>
                                            </div>
                                        </div>
                                    ) : uploadedImage === 'pdf' ? (
                                        <div className="bg-slate-50 rounded-lg p-8 aspect-[3/4] flex flex-col items-center justify-center">
                                            <FileImage className="w-20 h-20 text-red-500 mb-4" />
                                            <p className="font-medium truncate max-w-full px-4">{imageName}</p>
                                            <p className="text-xs text-muted-foreground mb-6">PDF Document</p>
                                            <Button variant="outline" size="sm" onClick={removeImage}>Remove</Button>
                                        </div>
                                    ) : (
                                        <div className="relative group h-full">
                                            <div className="aspect-[3/4] bg-slate-900 rounded-lg overflow-hidden border">
                                                <img src={uploadedImage} alt="Preview" className="w-full h-full object-contain" />
                                            </div>
                                            <div className="absolute top-2 right-2 flex gap-2">
                                                <Button
                                                    size="icon" variant="secondary"
                                                    className="h-8 w-8 rounded-full shadow-md opacity-0 group-hover:opacity-100 transition-opacity"
                                                    onClick={() => setIsFullscreen(true)}
                                                >
                                                    <ZoomIn className="w-4 h-4" />
                                                </Button>
                                                <Button
                                                    size="icon" variant="destructive"
                                                    className="h-8 w-8 rounded-full shadow-md opacity-0 group-hover:opacity-100 transition-opacity"
                                                    onClick={removeImage}
                                                >
                                                    <X className="w-4 h-4" />
                                                </Button>
                                            </div>
                                        </div>
                                    )}

                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept="image/jpeg,image/png,image/jpg,image/webp,application/pdf"
                                        onChange={handleFileSelect}
                                        className="hidden"
                                    />
                                </Card>
                            </div>

                            <div className="lg:col-span-7">
                                {extractedData && (
                                    <div className="flex items-center gap-2 mb-4 px-4 py-2.5 bg-green-50 border border-green-200 rounded-lg text-sm text-green-800">
                                        <Sparkles className="w-4 h-4 shrink-0" />
                                        <span><strong>Fields auto-filled from your document</strong> — please verify and correct if needed.</span>
                                    </div>
                                )}
                                {/* Only the signed-in label is fixed here. A guest's label has to
                                    come from the form's own free-check counter: a guest who has
                                    spent all three still sees this button, and hard-coding "Free"
                                    told them the fourth check was free too -- the exact promise
                                    #67 was opened to stop making. Passing undefined lets the form
                                    say "Check Invoice Free" while checks remain and
                                    "Validate Invoice -- Rs 99" once they are gone. */}
                                <InvoiceForm
                                    onSubmit={handleSubmit}
                                    isAuthLoading={loading}
                                    isGuest={!loading && !user}
                                    submitLabel={user ? 'Validate Invoice' : undefined}
                                    initialData={extractedData ?? undefined}
                                />
                            </div>
                        </div>
                    </>
                )}
            </main>

            {isFullscreen && uploadedImage && uploadedImage !== 'pdf' && (
                <div
                    className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4 backdrop-blur-sm"
                    onClick={() => setIsFullscreen(false)}
                >
                    <button
                        onClick={(e) => { e.stopPropagation(); setIsFullscreen(false); }}
                        className="absolute top-6 right-6 text-white/80 hover:text-white"
                    >
                        <X className="w-8 h-8" />
                    </button>
                    <img
                        src={uploadedImage}
                        alt="Full view"
                        className="max-w-full max-h-[90vh] object-contain rounded-sm shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            )}
        </div>
    );
}

export default function CheckPage() {
    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>}>
            <CheckPageInner />
        </Suspense>
    );
}
