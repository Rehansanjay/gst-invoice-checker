'use client';
import { useState } from 'react';
import { Check, Copy, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { track } from '@/lib/analytics';
import { buildSupplierMessage, whatsappHref, type ShareCounts } from '@/lib/supplierShare';

/**
 * Shown under a free check that found problems: send it to the supplier, who
 * is the one that has to correct the invoice. See lib/supplierShare.
 */
export function SupplierShareCard({ shareUrl, counts }: { shareUrl: string; counts: ShareCounts }) {
    const [copied, setCopied] = useState(false);
    const message = buildSupplierMessage(counts, shareUrl);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(message);
            setCopied(true);
            track('supplier_share_clicked', { channel: 'copy' });
            setTimeout(() => setCopied(false), 2500);
        } catch {
            // Clipboard can be blocked (http, old browsers); WhatsApp still works.
        }
    };

    return (
        <div className="mx-auto mt-6 w-full max-w-3xl rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-slate-900">Is this a supplier&apos;s invoice? Send them the check.</h3>
            <p className="mt-1 text-sm text-slate-600">
                Your supplier is the one who has to correct it. Send them this check on WhatsApp before you
                pay, and ask for a corrected invoice.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <Button asChild className="h-11 bg-[#25D366] font-semibold text-white hover:bg-[#1ebe5b]">
                    <a
                        href={whatsappHref(message)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => track('supplier_share_clicked', { channel: 'whatsapp' })}
                    >
                        <Send className="mr-2 h-4 w-4" /> Send to supplier on WhatsApp
                    </a>
                </Button>
                <Button variant="outline" className="h-11" onClick={copy}>
                    {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                    {copied ? 'Message copied' : 'Copy message'}
                </Button>
            </div>
            <p className="mt-3 text-xs text-slate-500">
                The link opens this invoice&apos;s free check, including its amounts and GSTINs, so send it only
                to the supplier. It shows what was found, not the fixes.
            </p>
        </div>
    );
}

/** Shown to a supplier who opened a check their customer sent them. */
export function SupplierArrivalNote({ invoiceNumber }: { invoiceNumber?: string }) {
    const which = invoiceNumber?.trim() ? `your invoice ${invoiceNumber.trim()}` : 'your invoice';
    return (
        <div className="mx-auto mb-4 w-full max-w-3xl rounded-2xl border border-sky-200 bg-sky-50 p-5">
            <h2 className="text-lg font-semibold text-slate-900">A customer sent you this check of {which}</h2>
            <p className="mt-1 text-sm text-slate-600">
                They ran it before paying. Below is what it found. The full report explains each issue and how
                to correct it, so you can send them a corrected invoice.
            </p>
        </div>
    );
}
