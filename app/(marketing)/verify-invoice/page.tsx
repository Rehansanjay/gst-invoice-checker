import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldAlert, Search, FileWarning, CheckCircle2 } from 'lucide-react';
import { SITE_URL, OG_IMAGE } from '@/lib/site';
import InvoiceVerifier from '@/components/InvoiceVerifier';

/**
 * Landing page for the RECEIVER of an invoice, not the filer.
 *
 * Search Console shows the verification cluster ("invoice number check",
 * "check invoice number online india", "verify invoice online") outweighs the
 * GST-compliance term roughly 9:1 — people arrive via the domain name asking
 * "is this invoice real?" and were being shown a filing-compliance tool.
 *
 * Same engine, receiver framing. Deliberately distinct from
 * /vendor-invoice-check, which addresses AP teams protecting ITC at volume;
 * this addresses a single suspicious invoice and the question of authenticity.
 */

/*
 * Title leads with "Verify GST Invoice Online": the verification cluster
 * ("verify invoice online", "check invoice number online india", "invoice
 * check online") is this page's search demand. "Real or fake" stays as the
 * hook. The homepage owns "Invoice Check Online", so the two don't compete.
 *
 * Why this page matters more than its traffic suggests: in December 2026 its
 * visitors checked invoices averaging ₹18.3 lakh, and every one of them who
 * ran a check opened the payment window. The homepage's averaged ₹1.3 lakh.
 */
export const metadata: Metadata = {
    title: 'Verify GST Invoice Online — Is This Bill Real or Fake?',
    description:
        'Verify a GST invoice online before you pay it: decode the seller\'s GSTIN and e-invoice QR, then check tax arithmetic, HSN and Rule 46 format. Free.',
    alternates: { canonical: '/verify-invoice' },
    openGraph: {
        type: 'website',
        title: 'Verify GST Invoice Online — Is This Bill Real or Fake?',
        description:
            'Decode the seller\'s GSTIN into state, PAN and entity type, then check tax arithmetic, HSN and invoice format — before you pay a bill you\'re unsure about.',
        url: `${SITE_URL}/verify-invoice`,
        images: [OG_IMAGE],
    },
};

const CHECKS = [
    {
        icon: Search,
        title: 'Seller GSTIN, PAN & entity type forensics',
        body: 'A GSTIN is 15 characters with a checksum derived from the preceding fourteen, and it encodes the seller\'s state, their PAN, and whether they are a company, proprietorship or other entity type. An invented number almost never satisfies the checksum, and a mismatched PAN or entity type is a second, independent tell.',
        automated: true,
    },
    {
        icon: FileWarning,
        title: 'Mandatory particulars under Rule 46',
        body: 'Place of supply, HSN or SAC, reverse charge status, invoice number and date. Fabricated documents usually omit something.',
        automated: true,
    },
    {
        icon: CheckCircle2,
        title: 'Tax rate against the notified slabs',
        body: 'An arbitrary rate, or one worked backwards from a round total, is not something a compliant billing system produces.',
        automated: true,
    },
    {
        icon: CheckCircle2,
        title: 'Tax arithmetic, line by line',
        body: 'Taxable value × rate must equal the tax charged, and CGST and SGST must be equal halves. Fakes often fail here.',
        automated: true,
    },
    {
        icon: CheckCircle2,
        title: 'Invoice number and date',
        body: 'Maximum 16 characters, permitted characters only, and a date that is neither in the future nor before the supplier was registered.',
        automated: true,
    },
    {
        icon: ShieldAlert,
        title: 'Whether the supplier actually filed',
        body: 'This one needs the GST portal — check whether the invoice appears in your GSTR-2B. No tool reading only the invoice can tell you.',
        automated: false,
    },
];

const FAQS: { q: string; a: string }[] = [
    {
        q: 'How do I verify a GST invoice online?',
        a: 'Verify six things: that the supplier\'s GSTIN is structurally valid and still active, that the invoice carries every particular Rule 46 requires, that the tax rate is a notified slab, that the HSN or SAC code fits the goods or service, that the invoice number and date are within the permitted format and window, and that the supplier has reported the invoice in their return. The first five can be checked from the invoice itself; the sixth requires the GST portal.',
    },
    {
        q: 'What does a fake GST invoice usually get wrong?',
        a: 'Most commonly: a GSTIN that fails its checksum or belongs to a cancelled registration, tax that does not reconcile against the taxable value and rate, CGST and SGST that are not equal halves, a missing place of supply, or an invoice number longer than the 16 characters Rule 46(b) permits.',
    },
    {
        q: 'What can a seller\'s GSTIN tell me without calling them?',
        a: 'A GSTIN is structured, not arbitrary. The first two digits are the seller\'s state code and the next ten characters are their PAN, whose fourth letter says what kind of holder they are: C for a company, P for an individual or proprietor, F for a firm or LLP, and so on. The 13th character counts registrations under that PAN in that state, and the last is a checksum computed from the first fourteen. Decoding it tells you whether the number is internally consistent, without contacting the seller. Whether the registration is still active is on the GST portal.',
    },
    {
        q: 'Can I lose input tax credit because of a supplier\'s invoice error?',
        a: 'Yes. Under Section 16(2) of the CGST Act, credit needs a valid tax invoice, the invoice must appear in your GSTR-2B, and the supplier must actually pay the tax. A defect in the supplier\'s document, or a supplier who never files, puts your credit at risk even though the mistake was not yours.',
    },
    {
        q: 'Should I check a supplier\'s invoice before paying it?',
        a: 'For any invoice large enough that losing the credit would hurt, yes. Once you have paid, your leverage to get a corrected invoice is gone. Checking first, and holding payment until the invoice appears in your GSTR-2B, is the simplest protection a buyer has.',
    },
];

const RELATED = [
    { href: '/gst-number-check', title: 'GST number check: is this supplier active and filing?' },
    { href: '/guides/verify-supplier-invoice-before-payment', title: 'How to verify a supplier\'s invoice before you pay it' },
    { href: '/guides/how-to-check-gstin-on-invoice', title: 'How to check the GSTIN on an invoice' },
    { href: '/guides/how-to-check-fake-gst-invoice', title: 'How to check whether a GST invoice is genuine' },
    { href: '/guides/gst-invoice-mandatory-fields', title: 'What a GST invoice must contain, under Rule 46' },
];

export default function VerifyInvoicePage() {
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
                        <ShieldAlert className="h-3 w-3" />
                        Verify an invoice online, before you pay it
                    </span>
                    <h1
                        className="mt-4 text-4xl font-bold leading-tight font-heading sm:text-5xl"
                        style={{ color: 'var(--warm-charcoal)' }}
                    >
                        Is this GST bill real or fake?
                    </h1>
                    <p className="mx-auto mt-4 max-w-2xl text-lg" style={{ color: 'var(--warm-charcoal-soft)' }}>
                        Received a shop bill or invoice you are not sure about? Decode the seller&apos;s
                        GSTIN into state, PAN and entity type, then check the tax arithmetic, HSN
                        code and invoice format. A fabricated GST invoice usually fails at least one
                        of these.
                    </p>

                    {/* The one-field answer first; the full check is the next step. */}
                    <div className="mt-8 mx-auto max-w-xl">
                        <InvoiceVerifier />
                    </div>

                    <div className="mt-6 flex flex-wrap justify-center gap-3">
                        <Link
                            href="/check?utm_source=verify-invoice"
                            className="inline-block rounded-lg px-6 py-3 font-semibold"
                            style={{ background: 'var(--warm-accent)', color: 'var(--warm-cream)' }}
                        >
                            Check the whole invoice — free
                        </Link>
                        <Link
                            href="/guides/how-to-check-fake-gst-invoice"
                            className="inline-block rounded-lg px-6 py-3 font-semibold"
                            style={{ border: '1px solid var(--warm-border)', color: 'var(--warm-charcoal)' }}
                        >
                            Read the full method
                        </Link>
                    </div>
                </div>

                <h2 className="mb-4 text-2xl font-bold font-heading" style={{ color: 'var(--warm-charcoal)' }}>
                    What gets checked
                </h2>
                <p className="mb-6" style={{ color: 'var(--warm-charcoal-soft)' }}>
                    Most guides tell you to do this by hand across the GST portal, the CBIC rate
                    chart and an HSN lookup. Five of the six are mechanical, and we do those from
                    the invoice itself.
                </p>

                <div className="space-y-3">
                    {CHECKS.map((c) => (
                        <div
                            key={c.title}
                            className="rounded-xl p-5"
                            style={{
                                background: c.automated ? 'var(--warm-cream)' : 'var(--warm-bg-alt)',
                                border: '1px solid var(--warm-border)',
                            }}
                        >
                            <div className="mb-1 flex flex-wrap items-center gap-2">
                                <c.icon
                                    className="h-4 w-4"
                                    style={{ color: c.automated ? 'var(--warm-success)' : 'var(--warm-text-secondary)' }}
                                />
                                <span className="font-semibold" style={{ color: 'var(--warm-charcoal)' }}>
                                    {c.title}
                                </span>
                                <span
                                    className="ml-auto rounded-full px-2.5 py-0.5 text-xs font-medium"
                                    style={{
                                        background: c.automated ? '#E8F5EE' : 'var(--warm-border-light)',
                                        color: c.automated ? 'var(--warm-success)' : 'var(--warm-text-secondary)',
                                    }}
                                >
                                    {c.automated ? 'Checked automatically' : 'Needs the GST portal'}
                                </span>
                            </div>
                            <p className="text-sm" style={{ color: 'var(--warm-charcoal-soft)' }}>{c.body}</p>
                        </div>
                    ))}
                </div>

                {/* Stating the limit plainly is what makes the other five credible. */}
                <div
                    className="mt-8 rounded-xl p-5"
                    style={{ background: 'var(--warm-cream-dark)', borderLeft: '3px solid var(--warm-accent)' }}
                >
                    <p style={{ color: 'var(--warm-charcoal-soft)' }}>
                        <strong style={{ color: 'var(--warm-charcoal)' }}>What we cannot tell you:</strong>{' '}
                        whether the supplier has actually paid the tax and reported the invoice. That
                        lives on the GST portal, and it is what your input tax credit ultimately
                        depends on under Section 16(2)(c). Check your GSTR-2B for that — anyone
                        claiming to verify it from the invoice alone is overstating what is possible.
                    </p>
                </div>

                <h2 className="mb-4 mt-14 text-2xl font-bold font-heading" style={{ color: 'var(--warm-charcoal)' }}>
                    Checking a supplier&apos;s invoice before you pay it?
                </h2>
                <div className="space-y-4" style={{ color: 'var(--warm-charcoal-soft)' }}>
                    <p>
                        If you are a business, the question is not only whether the invoice is real.
                        It is whether you can claim the GST on it as input tax credit. Under Section
                        16(2) of the CGST Act that depends on three things the supplier controls: a
                        valid tax invoice, the invoice appearing in your GSTR-2B, and the supplier
                        actually paying the tax.
                    </p>
                    <p>
                        A mistake on their side is still your loss. Pay a ₹10 lakh invoice carrying
                        ₹1.8 lakh of GST, and a wrong GSTIN, a tax figure that does not reconcile, or
                        a supplier who never files can put that ₹1.8 lakh of credit at risk. Before
                        you pay, you can ask for a corrected invoice. Afterwards, you are chasing them.
                    </p>
                    <p>
                        So check the invoice first, and hold payment until it shows up in your
                        GSTR-2B. The{' '}
                        <Link href="/guides/verify-supplier-invoice-before-payment" className="underline" style={{ color: 'var(--warm-accent)' }}>
                            step-by-step guide
                        </Link>{' '}
                        covers what to check, what to ask the supplier for, and the deadlines that
                        reverse your credit if you get it wrong.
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
                    Related guides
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
                        Checking one invoice, or a supplier&apos;s whole file?
                    </h2>
                    <p className="mx-auto mb-6 max-w-lg" style={{ color: 'var(--warm-charcoal-soft)' }}>
                        One invoice takes about a minute. If you are reviewing a batch of supplier
                        invoices before releasing payment or claiming credit, upload the lot at once.
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                        <Link
                            href="/check?utm_source=verify-invoice"
                            className="inline-block rounded-lg px-6 py-3 font-semibold"
                            style={{ background: 'var(--warm-accent)', color: 'var(--warm-cream)' }}
                        >
                            Check one invoice
                        </Link>
                        <Link
                            href="/vendor-invoice-check"
                            className="inline-block rounded-lg px-6 py-3 font-semibold"
                            style={{ border: '1px solid var(--warm-border)', color: 'var(--warm-charcoal)' }}
                        >
                            Check a batch
                        </Link>
                    </div>
                </div>

                <p className="mt-10 text-xs" style={{ color: 'var(--warm-text-secondary)' }}>
                    General information about Indian GST, not tax advice. If you believe an invoice
                    has been deliberately fabricated, it can be reported to the GST authorities
                    through the grievance facility on{' '}
                    <a href="https://www.gst.gov.in/" rel="nofollow noopener" target="_blank" className="underline">
                        gst.gov.in
                    </a>
                    .
                </p>
            </div>
        </div>
    );
}
