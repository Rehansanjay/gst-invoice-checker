'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Upload, X, ZoomIn, FileImage, Lock, CreditCard, Loader2, Sparkles, Zap, Wand2, Camera, Pencil } from 'lucide-react';
import InvoiceForm from '@/components/InvoiceForm';
import ReportViewer from '@/components/ReportViewer';
import ProcessingView, { type ProcessingMode } from '@/components/ProcessingView';
import CheckResultPreview from '@/components/CheckResultPreview';
import EmailReportCapture from '@/components/EmailReportCapture';
import { SupplierShareCard, SupplierArrivalNote } from '@/components/SupplierShare';
import { SUPPLIER_SHARE_SOURCE, countIssues } from '@/lib/supplierShare';
import FeedbackPrompt from '@/components/FeedbackPrompt';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { ParsedInvoice, ValidationResult, PreviewResult } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { track, trackPurchase } from '@/lib/analytics';
import { SAMPLE_INVOICE } from '@/lib/sample-invoice';
import { SINGLE_CHECK_PRICE_RUPEES } from '@/lib/pricing';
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

interface CheckToolProps {
    /** 'page' renders the back/sign-in header used on /check. 'embedded' drops
     * the header and page chrome so this can sit inside another page, such as
     * the homepage hero. */
    variant?: 'page' | 'embedded';
    /** Shows a "test with a sample invoice" button above the upload box, which
     * runs a canned faulty invoice through the same guest flow. Homepage-only:
     * it exists to get a first-time mobile visitor into the result preview in
     * two seconds, without them needing an invoice on hand. */
    showSampleButton?: boolean;
}

export default function CheckTool({ variant = 'page', showSampleButton = false }: CheckToolProps) {
    const embedded = variant === 'embedded';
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
    const cameraInputRef = useRef<HTMLInputElement>(null);
    // The last invoice actually submitted for validation — reused to
    // pre-fill the "Edit Extracted Fields" drawer once results are shown.
    const [lastInvoiceData, setLastInvoiceData] = useState<ParsedInvoice | null>(null);
    const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
    // The `checks` row id /api/preview-check already inserted for this guest
    // run, if the save succeeded — reused by /api/quick-check on Unlock so it
    // updates that row instead of inserting a second one for the same check.
    const [previewCheckId, setPreviewCheckId] = useState<string | null>(null);
    const [shareUrl, setShareUrl] = useState<string | null>(null);

    // ── Freemium 3-check model (guest users only) ──
    // Owned here rather than inside InvoiceForm so it stays correct when an
    // extraction is confident enough to auto-submit and skip the form.
    const FREE_CHECKS_KEY = 'gst_free_checks_used';
    const MAX_FREE_CHECKS = 3;
    const [freeChecksUsed, setFreeChecksUsed] = useState(0);
    const isGuest = !loading && !user;

    useEffect(() => {
        if (isGuest) {
            const stored = parseInt(localStorage.getItem(FREE_CHECKS_KEY) || '0', 10);
            setFreeChecksUsed(stored);
        }
    }, [isGuest]);

    const freeChecksRemaining = Math.max(0, MAX_FREE_CHECKS - freeChecksUsed);
    const hasUsedAllFreeChecks = isGuest && freeChecksUsed >= MAX_FREE_CHECKS;

    // ── Read UTM & referral params from URL ──────────────────────────
    const searchParams = useSearchParams();
    const utmSource = searchParams.get('utm_source');
    const utmMedium = searchParams.get('utm_medium');
    const utmCampaign = searchParams.get('utm_campaign');
    const refCode = searchParams.get('ref');

    // ── Owner's own test traffic ──────────────────────────────────────
    // Lets the owner tag their own manual runs (?test=1, sticky via
    // localStorage so a bookmarked link keeps tagging on later visits) so
    // they never get mistaken for real guest activity in `checks`.
    useEffect(() => {
        if (searchParams.get('test') === '1') {
            localStorage.setItem('ic_owner', '1');
        }
    }, [searchParams]);
    // /check?resume=<checkId>&t=<token> — from the abandoned-checkout reminder
    // email. Reloads the invoice exactly as entered and re-runs the preview, so
    // the visitor lands back on the unlock panel instead of a blank form.
    const resumeId = searchParams.get('resume');
    const resumeToken = searchParams.get('t');
    const resumedRef = useRef(false);
    // Opened from a buyer's "send to supplier" link (lib/supplierShare).
    const isSupplierView = !!resumeId && utmSource === SUPPLIER_SHARE_SOURCE;

    const isOwnerTest = searchParams.get('test') === '1'
        || (typeof window !== 'undefined' && localStorage.getItem('ic_owner') === '1');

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
        if (cameraInputRef.current) cameraInputRef.current.value = '';

        // Kick off one-shot LLM extraction
        runExtraction(file);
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

    const runExtraction = async (file: File) => {
        setIsOcrLoading(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            const res = await fetch('/api/extract-invoice', { method: 'POST', body: fd });
            const data = await res.json();

            if (res.ok && data.success && data.extracted) {
                const extracted = data.extracted as ParsedInvoice;

                if (data.complete) {
                    // Confident enough to skip the manual form entirely —
                    // go straight to validation and show the result.
                    toast.success('Invoice read — checking it now...');
                    setExtractedData(extracted);
                    await handleSubmit(extracted);
                    return;
                }

                // Partial read: fall back to the manual form, pre-filled.
                const filledCount = [
                    extracted.supplierGSTIN, extracted.buyerGSTIN, extracted.supplierName,
                    extracted.buyerName, extracted.invoiceNumber, extracted.invoiceDate,
                ].filter(Boolean).length + (extracted.lineItems.length > 0 ? 1 : 0);

                setExtractedData(extracted);
                const unread: string[] = Array.isArray(data.unread) ? data.unread : [];
                if (filledCount > 0 && unread.length > 0) {
                    toast.info(`Could not read: ${unread.join(', ')}. Please fill that in and check the rest.`);
                } else if (filledCount > 0) {
                    toast.info(`Read ${filledCount} field${filledCount > 1 ? 's' : ''} — please check and fill in the rest.`);
                } else {
                    toast.info('Could not read the document clearly. Please fill manually.');
                }
            } else {
                toast.warning(data.error || 'Could not extract data — please fill manually.');
            }
        } catch {
            toast.warning('Could not read the document — please fill in the form manually.');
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

    const handleCheckAnother = () => {
        resetToForm();
        setLastInvoiceData(null);
        removeImage();
    };

    const handleSubmit = async (invoiceData: ParsedInvoice) => {
        console.log('handleSubmit called, user:', user?.email ?? 'guest', 'loading:', loading);

        if (loading) {
            console.log('Auth still loading, ignoring submit');
            return;
        }

        setIsProcessing(true);
        setIsEditDrawerOpen(false);
        setLastInvoiceData(invoiceData);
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
                    body: JSON.stringify({ invoiceData, isOwnerTest, utm_source: utmSource || undefined }),
                });

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.error || 'Preview failed');
                }

                setPreviewResult(data.result);
                setPreviewCheckId(data.checkId ?? null);
                setShareUrl(typeof data.shareUrl === 'string' ? data.shareUrl : null);
                track('check_completed', {
                    flow,
                    issues: (data.result?.revealedIssue ? 1 : 0) + (data.result?.lockedIssues?.length ?? 0),
                    health_score: data.result?.healthScore,
                });
                if (isGuest) {
                    const newCount = freeChecksUsed + 1;
                    localStorage.setItem(FREE_CHECKS_KEY, String(newCount));
                    setFreeChecksUsed(newCount);
                }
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

    useEffect(() => {
        if (!resumeId || !resumeToken || loading || resumedRef.current) return;
        resumedRef.current = true;
        (async () => {
            try {
                const res = await fetch(
                    `/api/report/${encodeURIComponent(resumeId)}?purpose=resume&t=${encodeURIComponent(resumeToken)}`
                );
                const data = await res.json();
                if (!res.ok || !data.invoiceData) {
                    toast.error(data.error || 'That link has expired. Please enter the invoice again.');
                    return;
                }
                track(isSupplierView ? 'supplier_link_opened' : 'checkout_resumed', { item: 'single_check' });
                await handleSubmit(data.invoiceData as ParsedInvoice);
            } catch {
                toast.error('Could not reload that check. Please enter the invoice again.');
            }
        })();
        // handleSubmit is recreated every render; this must run once per link.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resumeId, resumeToken, loading]);

    const handleTrySample = () => {
        track('sample_invoice_clicked', { source: embedded ? 'homepage' : 'check_page' });
        handleSubmit(SAMPLE_INVOICE);
    };

    const handleUnlockReport = async (reportEmail: string, phone: string) => {
        if (!invoiceDataForPayment) {
            toast.error('Session expired. Please re-enter details.');
            return;
        }

        // A signed-in user's address comes from their account; a guest's from
        // the field in the unlock panel. It has to reach /api/quick-check,
        // which writes checks.guest_email — the column checkProcessingService
        // reads to decide whether to send the report at all.
        const deliveryEmail = (user?.email || reportEmail || '').trim();

        track('unlock_clicked', { item: 'single_check' });
        setIsProcessing(true);
        setProcessingMode('checkout');
        setProcessingStep('Initializing payment...');

        try {
            console.log('Calling /api/quick-check...');
            const requestBody = {
                invoiceData: invoiceDataForPayment,
                guestEmail: deliveryEmail,
                // Reuses the row /api/preview-check already inserted, instead
                // of /api/quick-check inserting a duplicate for the same check.
                checkId: previewCheckId || undefined,
                isOwnerTest,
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

            // Collected in the unlock panel. Prefilled, Razorpay skips its own
            // "enter your mobile number" screen and opens on UPI.
            const guestPhone: string | undefined = phone || undefined;

            const options = {
                key: orderData.razorpayKeyId || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
                amount: orderData.amount,
                currency: 'INR',
                name: 'InvoiceCheck.in',
                description: `GST Invoice Validation — ₹${SINGLE_CHECK_PRICE_RUPEES}`,
                // Razorpay asks for a square PNG/JPG; the SVG did not reliably
                // render, leaving an unbranded window at the moment of payment.
                image: 'https://invoicecheck.in/icon-512.png',
                order_id: orderData.orderId,
                // Email is now collected before checkout. Without it Razorpay
                // recorded the one paying customer as void@razorpay.com, its
                // placeholder for "no address collected".
                prefill: (deliveryEmail || guestPhone)
                    ? {
                        ...(deliveryEmail ? { email: deliveryEmail } : {}),
                        ...(guestPhone ? { contact: guestPhone } : {}),
                    }
                    : undefined,
                // Opens straight into UPI (QR / intent apps) — most guests are on
                // mobile and already pay this way — while still listing cards,
                // netbanking and wallets below it rather than hiding them.
                config: {
                    display: {
                        blocks: {
                            upi_block: {
                                name: 'Pay via UPI',
                                instruments: [{ method: 'upi' }],
                            },
                        },
                        sequence: ['block.upi_block'],
                        preferences: { show_default_blocks: true },
                    },
                },

                handler: async function (response: RazorpaySuccessResponse) {
                    console.log('Payment success response:', response);
                    setProcessingMode('payment');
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

    const resetToForm = () => {
        setValidationResult(null);
        setPreviewResult(null);
        setInvoiceDataForPayment(null);
        setPreviewCheckId(null);
    };

    const body = (
        <>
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
                    {lastInvoiceData && (
                        <div className="mx-auto mb-3 w-full max-w-3xl flex justify-end">
                            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setIsEditDrawerOpen(true)}>
                                <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit Extracted Fields
                            </Button>
                        </div>
                    )}
                    <div data-clarity-mask="true">
                        <ReportViewer result={validationResult} invoiceData={lastInvoiceData ?? undefined} />
                    </div>
                    <div className="mx-auto mt-6 w-full max-w-3xl">
                        <FeedbackPrompt tool="check" />
                    </div>
                </>
            ) : previewResult ? (
                <>
                    {lastInvoiceData && (
                        <div className="mx-auto mb-3 w-full max-w-3xl flex justify-end">
                            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setIsEditDrawerOpen(true)}>
                                <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit Extracted Fields
                            </Button>
                        </div>
                    )}
                    {isSupplierView && <SupplierArrivalNote invoiceNumber={invoiceDataForPayment?.invoiceNumber} />}
                    <div data-clarity-mask="true">
                        <CheckResultPreview
                            result={previewResult}
                            onUnlock={handleUnlockReport}
                            isProcessing={isProcessing}
                            invoiceTotal={invoiceDataForPayment?.invoiceTotalAmount}
                            taxAmount={invoiceDataForPayment?.totalTaxAmount}
                            taxableAmount={invoiceDataForPayment?.taxableTotalAmount}
                            supplierGstin={invoiceDataForPayment?.supplierGSTIN}
                            buyerGstin={invoiceDataForPayment?.buyerGSTIN || undefined}
                            requireEmail={!user}
                            defaultEmail={user?.email ?? ''}
                        />
                    </div>
                    {(() => {
                        // Only when there is something for the supplier to fix,
                        // and never back to the supplier who is already looking.
                        const counts = countIssues(previewResult.revealedIssue, previewResult.lockedIssues);
                        return shareUrl && counts.issues > 0 && !isSupplierView ? (
                            <SupplierShareCard
                                shareUrl={shareUrl}
                                counts={{ ...counts, invoiceNumber: invoiceDataForPayment?.invoiceNumber }}
                            />
                        ) : null;
                    })()}
                    <div className="mx-auto mt-6 w-full max-w-3xl">
                        {/* Only issue titles/categories are sent — the email carries
                            the same depth as the free tier, never the fixes. The
                            revealed issue only ever had category+severity on the
                            free tier (never a specific title), so it's named the
                            same way here. */}
                        <EmailReportCapture
                            source="check"
                            summary={{
                                invoiceNumber: invoiceDataForPayment?.invoiceNumber ?? '',
                                healthScore: previewResult.healthScore,
                                issueTitles: [
                                    ...(previewResult.revealedIssue
                                        ? [`${previewResult.revealedIssue.severity === 'critical' ? 'Critical issue' : 'Issue'} in ${previewResult.revealedIssue.category}`]
                                        : []),
                                    ...previewResult.lockedIssues.map((i) => i.title),
                                ],
                            }}
                            heading="Checking on your phone?"
                            subheading="Email this check link to open on your office desktop (free)."
                        />
                        <div className="mt-4">
                            <FeedbackPrompt tool="check" />
                        </div>
                    </div>
                </>
            ) : (
                <>
                    {!embedded && (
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
                    )}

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
                                    Your free check tells you what&apos;s wrong with the invoice; the ₹{SINGLE_CHECK_PRICE_RUPEES} report
                                    adds how to fix each issue.
                                </p>
                            </div>
                        </div>
                    </div>

                    {showSampleButton && (
                        <div className="max-w-2xl mx-auto mb-6 text-center">
                            <button
                                type="button"
                                onClick={handleTrySample}
                                className="inline-flex items-center gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/10"
                            >
                                <Wand2 className="w-4 h-4" />
                                No invoice handy? Test with a sample ₹14.8L faulty invoice →
                            </button>
                        </div>
                    )}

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
                                        <p className="font-semibold text-sm">Reading your invoice...</p>
                                        <p className="text-xs text-muted-foreground">Extracting fields and checking compliance</p>
                                    </div>
                                ) : !uploadedImage ? (
                                    <div className="flex flex-col gap-3">
                                        {/* Mobile: camera is the primary action — this is how most of
                                            our visitors arrive (phone photo of a paper bill or a
                                            WhatsApp forward), so it comes before any form field. */}
                                        <button
                                            type="button"
                                            onClick={() => cameraInputRef.current?.click()}
                                            className="sm:hidden w-full py-4 rounded-lg bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform"
                                        >
                                            <Camera className="w-5 h-5" /> Take Photo of Invoice
                                        </button>
                                        <div
                                            onClick={() => fileInputRef.current?.click()}
                                            className={`rounded-lg text-center cursor-pointer transition-all border
                                                /* Mobile: compact secondary strip; Desktop: tall primary card */
                                                p-4 sm:p-6 lg:aspect-[3/4] lg:p-12
                                                flex flex-col items-center justify-center gap-2 sm:gap-3
                                                ${isDragging
                                                    ? 'bg-primary/5 border-primary border-solid'
                                                    : 'bg-slate-50 hover:bg-slate-100 border-transparent hover:border-primary/20'
                                                }`}
                                        >
                                            <div className={`w-10 h-10 sm:w-12 sm:h-12 lg:w-16 lg:h-16 rounded-full shadow-sm flex items-center justify-center transition-colors ${isDragging ? 'bg-primary/10' : 'bg-white'
                                                }`}>
                                                <Upload className={`w-5 h-5 sm:w-6 sm:h-6 lg:w-8 lg:h-8 transition-colors ${isDragging ? 'text-primary scale-110' : 'text-primary'}`} />
                                            </div>
                                            <div>
                                                <p className="font-semibold mb-1 text-sm">
                                                    {isDragging ? 'Drop to upload!' : <span className="sm:hidden">Choose from Gallery or PDF</span>}
                                                    <span className="hidden sm:inline">{isDragging ? '' : 'Upload PDF/Image'}</span>
                                                </p>
                                                <p className="text-xs text-muted-foreground">
                                                    {isDragging ? 'Release to read the invoice' : 'Drag & drop or tap. Max 10MB.'}
                                                </p>
                                            </div>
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
                                <input
                                    ref={cameraInputRef}
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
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
                                "Validate Invoice -- Rs 49" once they are gone. */}
                            <InvoiceForm
                                onSubmit={handleSubmit}
                                isAuthLoading={loading}
                                isGuest={isGuest}
                                submitLabel={user ? 'Validate Invoice' : undefined}
                                initialData={extractedData ?? undefined}
                                freeChecksRemaining={freeChecksRemaining}
                                hasUsedAllFreeChecks={hasUsedAllFreeChecks}
                            />
                        </div>
                    </div>
                </>
            )}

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

            {/* ── Edit Extracted Fields drawer ──
                Shown only after a result is already on screen, so nobody
                sees the 4-step form before they've seen their health score. */}
            <Dialog open={isEditDrawerOpen} onOpenChange={setIsEditDrawerOpen}>
                <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Edit Extracted Fields</DialogTitle>
                    </DialogHeader>
                    {lastInvoiceData && (
                        <InvoiceForm
                            onSubmit={handleSubmit}
                            isAuthLoading={loading}
                            isGuest={isGuest}
                            submitLabel={user ? 'Re-check Invoice' : undefined}
                            initialData={lastInvoiceData}
                            freeChecksRemaining={freeChecksRemaining}
                            hasUsedAllFreeChecks={hasUsedAllFreeChecks}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );

    if (embedded) {
        return <div>{body}</div>;
    }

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
                                onClick={handleCheckAnother}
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
                {body}
            </main>
        </div>
    );
}
