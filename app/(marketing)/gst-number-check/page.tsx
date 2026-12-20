import type { Metadata } from 'next';
import Link from 'next/link';
import { BadgeCheck, Ban, FileClock, Store } from 'lucide-react';
import { SITE_URL, OG_IMAGE } from '@/lib/site';
import { SUPPLIER_REPORT_PRICE_RUPEES } from '@/lib/pricing';
import InvoiceVerifier from '@/components/InvoiceVerifier';

/**
 * Landing page for the "GST number check" search cluster (Dec 2026).
 *
 * "gst number check", "gstin check", "check gst number active or not" and
 * "gst filing status" are searched far more than the "invoice check" terms the
 * site ranks for, and until live GSTIN status (#91) the site could not answer
 * them: it could only say a number was correctly formed. Now the box at the
 * top gives the live status and registered name, and the paid supplier filing
 * report (#92) answers the filing-status half.
 *
 * Honest about the alternative: the GST portal's own taxpayer search is free.
 * What this page adds is the answer in one step, a verdict a buyer can act on,
 * and the filing record without reading the portal's tables.
 *
 * Deliberately one page, not one page per GSTIN: auto-generated pages for
 * every registration are thin content to Google and publish businesses'
 * details for no reader's benefit.
 */
export const metadata: Metadata = {
    title: 'GST Number Check — Is This GSTIN Active and Filing? (Live)',
    description:
        'Check any GST number in one step: live registration status (active, cancelled or suspended), the registered business name and taxpayer type. Free. See the supplier\'s GSTR-1 and GSTR-3B filing record before you pay.',
    alternates: { canonical: '/gst-number-check' },
    openGraph: {
        type: 'website',
        title: 'GST Number Check — Is This GSTIN Active and Filing?',
        description:
            'Live GSTIN status and registered name, free. Then the supplier\'s filing record, so you know whether your input tax credit is safe.',
        url: `${SITE_URL}/gst-number-check`,
        images: [OG_IMAGE],
    },
};

const STATUSES = [
    {
        icon: BadgeCheck,
        title: 'Active',
        body: 'The registration is in force. Check that the registered name matches the name on the invoice: a real GSTIN on someone else\'s bill is a known trick.',
        good: true,
    },
    {
        icon: Ban,
        title: 'Cancelled',
        body: 'The registration has ended. A supplier whose registration is cancelled should not be charging GST, and input tax credit on invoices issued after cancellation cannot be claimed. Ask before you pay.',
        good: false,
    },
    {
        icon: FileClock,
        title: 'Suspended',
        body: 'Usually while a cancellation is being processed or for non-filing. A suspended supplier cannot issue tax invoices while it lasts.',
        good: false,
    },
    {
        icon: Store,
        title: 'Composition taxpayer',
        body: 'Active, but under the composition scheme. Such a supplier cannot collect GST on their bills, so there is no input tax credit to claim on them.',
        good: false,
    },
];

const FAQS: { q: string; a: string }[] = [
    {
        q: 'How do I check whether a GST number is active?',
        a: 'Enter the 15-character GSTIN in the box at the top of this page. If the number is correctly formed, we look it up in GST records and show whether the registration is active, cancelled or suspended, with the registered business name and taxpayer type. The GST portal\'s own "Search Taxpayer" page shows the same registration details for free, behind a captcha.',
    },
    {
        q: 'How do I check a supplier\'s GST return filing status?',
        a: `The filing record shows which GSTR-1 and GSTR-3B returns the supplier has filed and when. After the free status check, the supplier filing report (₹${SUPPLIER_REPORT_PRICE_RUPEES}) lists the last 12 months of returns with filed dates and says plainly whether there is a gap. The portal also shows a return filing table for each GSTIN.`,
    },
    {
        q: 'Why does a supplier\'s filing matter to me as a buyer?',
        a: 'Under Section 16(2) of the CGST Act, your input tax credit depends on the supplier reporting the invoice (it then appears in your GSTR-2B) and paying the tax with their GSTR-3B. A supplier who stops filing can cost you the credit even though you paid them in full.',
    },
    {
        q: 'What if the name on the invoice does not match the registered name?',
        a: 'Treat it as a warning. The legal name or trade name on the GST registration should match the supplier on the bill. A valid, active GSTIN printed on an invoice from a different business is a common way fake invoices pass a quick glance.',
    },
    {
        q: 'A GSTIN failed the check. Is the invoice fake?',
        a: 'Not necessarily: a single mistyped character breaks the checksum. Compare the number character by character with the invoice. If it still fails, the number cannot be a real GSTIN, and the supplier should explain before you pay.',
    },
    {
        q: 'How current is the information?',
        a: 'Registration status and filings are read from GST records, and each report shows the date they were last read. A status we have looked up recently is reused for up to seven days.',
    },
];

const RELATED = [
    { href: '/verify-invoice', title: 'Verify a whole GST invoice: is this bill real or fake?' },
    { href: '/guides/how-to-check-gstin-on-invoice', title: 'How to check the GSTIN on an invoice' },
    { href: '/guides/verify-supplier-invoice-before-payment', title: 'How to verify a supplier\'s invoice before you pay it' },
    { href: '/gstr-2b-reconciliation', title: 'Find missing input tax credit before GSTR-3B' },
];

export default function GstNumberCheckPage() {
    return (
        <div className="container mx-auto px-4 py-16">
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        '@context': 'https://schema.org',
                        '@type': 'FAQPage',
                        mainEntity: FAQS.map((f) => ({
                            '@type': 'Question',
                            name: f.q,
                            acceptedAnswer: { '@type': 'Answer', text: f.a },
                        })),
                    }),
                }}
            />

            <div className="mx-auto max-w-3xl">
                <div className="mb-12 text-center">
                    <span
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                        style={{ background: 'var(--warm-bg-alt)', color: 'var(--warm-charcoal-soft)' }}
                    >
                        <BadgeCheck className="h-3 w-3" />
                        Live GST records · free
                    </span>
                    <h1
                        className="mt-4 text-4xl font-bold leading-tight font-heading sm:text-5xl"
                        style={{ color: 'var(--warm-charcoal)' }}
                    >
                        GST number check: is this supplier active?
                    </h1>
                    <p className="mx-auto mt-4 max-w-2xl text-lg" style={{ color: 'var(--warm-charcoal-soft)' }}>
                        Paste the GSTIN from the bill. See in seconds whether the registration is active,
                        cancelled or suspended, and the business it belongs to. Then, if you are about to
                        pay, check whether they are actually filing their returns.
                    </p>

                    <div className="mt-8 mx-auto max-w-xl">
                        <InvoiceVerifier />
                    </div>
                </div>

                <h2 className="mb-4 text-2xl font-bold font-heading" style={{ color: 'var(--warm-charcoal)' }}>
                    What the result means
                </h2>
                <div className="space-y-3">
                    {STATUSES.map((s) => (
                        <div
                            key={s.title}
                            className="rounded-xl p-5"
                            style={{ background: s.good ? 'var(--warm-cream)' : 'var(--warm-bg-alt)', border: '1px solid var(--warm-border)' }}
                        >
                            <div className="mb-1 flex items-center gap-2">
                                <s.icon className="h-4 w-4" style={{ color: s.good ? 'var(--warm-success)' : 'var(--warm-danger)' }} />
                                <span className="font-semibold" style={{ color: 'var(--warm-charcoal)' }}>{s.title}</span>
                            </div>
                            <p className="text-sm" style={{ color: 'var(--warm-charcoal-soft)' }}>{s.body}</p>
                        </div>
                    ))}
                </div>

                <h2 className="mb-4 mt-14 text-2xl font-bold font-heading" style={{ color: 'var(--warm-charcoal)' }}>
                    Active is not the same as safe
                </h2>
                <div className="space-y-4" style={{ color: 'var(--warm-charcoal-soft)' }}>
                    <p>
                        An active registration tells you the supplier exists. It does not tell you they are
                        paying the GST they charge you. Your input tax credit depends on that: the supplier
                        must report your invoice in GSTR-1 and pay the tax through GSTR-3B.
                    </p>
                    <p>
                        So for a payment that matters, look at the filing record too. The supplier filing
                        report (₹{SUPPLIER_REPORT_PRICE_RUPEES}, under the result above) lists their last
                        12 months of GSTR-1 and GSTR-3B with the dates filed, and tells you in one line
                        whether there is a gap. Quarterly filers are judged by quarter, so a supplier who
                        files every three months is not flagged for it.
                    </p>
                    <p>
                        Then, before you claim the credit, match the invoice in your own GSTR-2B. That is the
                        one check only you can do.
                    </p>
                </div>

                <div
                    className="mt-8 rounded-xl p-5"
                    style={{ background: 'var(--warm-cream-dark)', borderLeft: '3px solid var(--warm-accent)' }}
                >
                    <p style={{ color: 'var(--warm-charcoal-soft)' }}>
                        <strong style={{ color: 'var(--warm-charcoal)' }}>The free alternative:</strong>{' '}
                        the GST portal&apos;s{' '}
                        <a href="https://services.gst.gov.in/services/searchtp" rel="nofollow noopener" target="_blank" className="underline" style={{ color: 'var(--warm-accent)' }}>
                            Search Taxpayer
                        </a>{' '}
                        page shows registration details for any GSTIN at no cost. We read the same kind of
                        record and turn it into an answer you can act on before paying.
                    </p>
                </div>

                <h2 className="mb-4 mt-14 text-2xl font-bold font-heading" style={{ color: 'var(--warm-charcoal)' }}>
                    Questions people ask
                </h2>
                <div className="space-y-5">
                    {FAQS.map((f) => (
                        <div key={f.q}>
                            <h3 className="mb-1 font-semibold" style={{ color: 'var(--warm-charcoal)' }}>{f.q}</h3>
                            <p style={{ color: 'var(--warm-charcoal-soft)' }}>{f.a}</p>
                        </div>
                    ))}
                </div>

                <h2 className="mb-4 mt-14 text-xl font-bold font-heading" style={{ color: 'var(--warm-charcoal)' }}>
                    Related
                </h2>
                <ul className="space-y-2">
                    {RELATED.map((r) => (
                        <li key={r.href}>
                            <Link href={r.href} className="underline" style={{ color: 'var(--warm-accent)' }}>
                                {r.title}
                            </Link>
                        </li>
                    ))}
                </ul>

                <div
                    className="mt-12 rounded-2xl p-8 text-center"
                    style={{ background: 'var(--warm-bg-alt)', border: '1px solid var(--warm-border)' }}
                >
                    <h2 className="mb-2 text-xl font-bold" style={{ color: 'var(--warm-charcoal)' }}>
                        Have the whole invoice?
                    </h2>
                    <p className="mx-auto mb-6 max-w-lg" style={{ color: 'var(--warm-charcoal-soft)' }}>
                        Upload it and we run 16 checks: the GSTIN, tax type against place of supply, reverse
                        charge, HSN and the arithmetic, and show how much input tax credit is at risk.
                    </p>
                    <Link
                        href="/check?utm_source=gst-number-check"
                        className="inline-block rounded-lg px-6 py-3 font-semibold"
                        style={{ background: 'var(--warm-accent)', color: 'var(--warm-cream)' }}
                    >
                        Check the whole invoice — free
                    </Link>
                </div>

                <p className="mt-10 text-xs" style={{ color: 'var(--warm-text-secondary)' }}>
                    General information about Indian GST, not tax advice. Confirm a registration on{' '}
                    <a href="https://www.gst.gov.in/" rel="nofollow noopener" target="_blank" className="underline">
                        gst.gov.in
                    </a>{' '}
                    or with your CA.
                </p>
            </div>
        </div>
    );
}
