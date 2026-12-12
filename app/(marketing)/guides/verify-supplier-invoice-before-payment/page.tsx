import type { Metadata } from 'next';
import Link from 'next/link';
import GuideArticle, { GuideH2, GuideNote } from '@/components/GuideArticle';
import { getGuide, guideUrl } from '@/lib/guides';
import { OG_IMAGE } from '@/lib/site';

/**
 * For the business buyer holding a supplier's invoice and a payment to
 * release. Written for the visitor /verify-invoice turned out to attract in
 * December 2026: invoices averaging ₹18.3 lakh, every one of whom opened the
 * payment window. Distinct from how-to-check-fake-gst-invoice (is this
 * document real?): this one is about protecting the credit and the timing of
 * payment.
 */
const SLUG = 'verify-supplier-invoice-before-payment';
const guide = getGuide(SLUG)!;

export const metadata: Metadata = {
    title: `${guide.metaTitle} | InvoiceCheck.in`,
    description: guide.description,
    alternates: { canonical: `/guides/${SLUG}` },
    openGraph: {
        type: 'article',
        title: guide.metaTitle,
        description: guide.description,
        url: guideUrl(SLUG),
        images: [OG_IMAGE],
    },
};

const accent = { color: 'var(--warm-accent)' };

export default function Page() {
    return (
        <GuideArticle guide={guide}>
            <p className="text-lg" style={{ color: 'var(--warm-charcoal)' }}>
                <strong>The short answer:</strong> before you pay a supplier&apos;s invoice, check four
                things. The supplier&apos;s GSTIN must be valid and active. The invoice must carry every
                particular Rule 46 requires, with tax that reconciles. If the supplier is large enough
                to need e-invoicing, it must carry a valid IRN and QR code. And it must appear in your
                GSTR-2B. Hold the payment until all four are true. Once the money has gone, your
                leverage to get a corrected invoice goes with it.
            </p>

            <p>
                The reason is input tax credit. The GST you pay a supplier is only recoverable if the
                invoice meets the conditions in Section 16(2) of the CGST Act. Most of those conditions
                depend on what the supplier does, not on you. A defect on their side is still your loss.
            </p>

            <GuideH2 id="what-is-at-stake">What is at stake</GuideH2>
            <p>
                Take a ₹10 lakh purchase at 18%. The invoice is ₹11.8 lakh, and ₹1.8 lakh of it is GST
                you expect to set off against your own output tax. If the invoice fails, that ₹1.8 lakh
                stops being a credit and becomes a cost. If you have already claimed and used the
                credit, it has to be reversed, with interest at 18% a year under Section 50(3).
            </p>
            <p>Section 16(2) makes the credit depend on all of these together:</p>
            <ul className="list-disc pl-6 space-y-2">
                <li>you hold a valid tax invoice (16(2)(a));</li>
                <li>the supplier has reported it in their GSTR-1, so it shows in your GSTR-2B (16(2)(aa));</li>
                <li>you have actually received the goods or services (16(2)(b));</li>
                <li>the supplier has paid the tax to the government (16(2)(c)); and</li>
                <li>you have filed your own return (16(2)(d)).</li>
            </ul>

            <GuideH2 id="check-1">1. Check the GSTIN, then its status</GuideH2>
            <p>
                A GSTIN is 15 characters with a checksum, so a mistyped or invented number usually
                fails on its own. The state code in its first two digits should match the supplier&apos;s
                address. Then look it up on the GST portal&apos;s{' '}
                <a href="https://services.gst.gov.in/services/searchtp" rel="nofollow noopener" target="_blank" className="underline" style={accent}>
                    taxpayer search
                </a>
                . The status must be Active, and the registration date must be before the invoice date.
                If the portal shows the supplier as a composition taxpayer, they are not allowed to
                charge GST at all and should have issued a bill of supply.
            </p>
            <p>
                The{' '}
                <Link href="/guides/how-to-check-gstin-on-invoice" className="underline" style={accent}>
                    GSTIN guide
                </Link>{' '}
                explains what each character means. The{' '}
                <Link href="/verify-invoice" className="underline" style={accent}>
                    invoice verifier
                </Link>{' '}
                decodes one for you in the browser.
            </p>

            <GuideH2 id="check-2">2. Check the invoice itself</GuideH2>
            <p>
                Rule 46 of the CGST Rules lists what a tax invoice must contain: your GSTIN as the
                recipient, the place of supply, HSN or SAC codes, the taxable value, the rate and the
                amount of each tax, and an invoice number of no more than 16 characters. Then check the
                arithmetic. Taxable value times rate must equal the tax charged. CGST and SGST must be
                equal halves. IGST should appear only if the supplier&apos;s state differs from the place
                of supply. The{' '}
                <Link href="/guides/gst-invoice-mandatory-fields" className="underline" style={accent}>
                    Rule 46 checklist
                </Link>{' '}
                has the full list.
            </p>
            <p>
                Two errors are worth singling out because they are common and expensive. One is your own
                GSTIN typed wrongly on their invoice: the credit then lands on someone else&apos;s GSTR-2B,
                or nobody&apos;s. The other is CGST and SGST charged on what is really an inter-state supply.
                Neither is a fraud, but both block your credit until the supplier corrects them.
            </p>

            <GuideH2 id="check-3">3. If the supplier e-invoices, check the IRN</GuideH2>
            <p>
                Businesses above the e-invoicing turnover threshold (₹5 crore at present) must register
                each B2B invoice on the Invoice Registration Portal. It then gets an IRN and a signed QR
                code. An invoice from such a supplier without a valid IRN is not a valid tax invoice, so
                it cannot support a credit. Scan the QR and compare what it decodes to with the printed
                invoice. The government&apos;s verification app confirms the signature; the{' '}
                <Link href="/verify-invoice" className="underline" style={accent}>
                    invoice verifier
                </Link>{' '}
                can read the QR from a photo and show you the IRN, the GSTINs and the value inside it.
            </p>

            <GuideH2 id="check-4">4. Wait for it in your GSTR-2B, then pay</GuideH2>
            <p>
                This is the one check no tool can do from the invoice alone. Your credit is limited to
                what appears in your GSTR-2B, and the invoice only appears there once the supplier files
                their GSTR-1. Many buyers now make this a standing rule. They release payment, or the GST
                portion of it, only once the invoice shows up in GSTR-2B. Suppliers who file late learn
                quickly.
            </p>
            <GuideNote>
                If the invoice fails any of the first three checks, ask for a corrected invoice before you
                pay, not a promise to fix it later. For an error in the tax amount, a credit or debit note
                under Section 34 is the proper fix. For a wrong GSTIN or a missing particular, the
                supplier should cancel and reissue.
            </GuideNote>

            <GuideH2 id="deadlines">The deadlines that reverse credit you already took</GuideH2>
            <p>Checking before you pay is not the end of it. Three rules can claw back credit later:</p>
            <ul className="list-disc pl-6 space-y-2">
                <li>
                    <strong>180 days to pay the supplier.</strong> Under the second proviso to Section
                    16(2), if you do not pay the supplier within 180 days of the invoice date, the credit
                    you claimed must be reversed with interest. It can be re-claimed once you pay.
                </li>
                <li>
                    <strong>The supplier must file GSTR-3B.</strong> Under Rule 37A, if the supplier has
                    not filed GSTR-3B for that period by 30 September of the following year, you must
                    reverse the credit. It comes back once they file.
                </li>
                <li>
                    <strong>A last date to claim.</strong> Under Section 16(4), credit on an invoice can
                    only be claimed up to 30 November of the following financial year, or the date you
                    file your annual return if that is earlier.
                </li>
            </ul>

            <GuideH2 id="checklist">The checklist, before you release payment</GuideH2>
            <ol className="list-decimal pl-6 space-y-2">
                <li>GSTIN passes its checksum, matches the supplier&apos;s state, and is Active on the portal.</li>
                <li>Supplier is a regular taxpayer, not composition, if they charged GST.</li>
                <li>Your own GSTIN on the invoice is correct.</li>
                <li>Every Rule 46 particular is present, and the tax arithmetic reconciles.</li>
                <li>Tax type (IGST or CGST + SGST) matches the place of supply.</li>
                <li>For an e-invoicing supplier, a valid IRN and QR code that match the printed invoice.</li>
                <li>The invoice appears in your GSTR-2B.</li>
            </ol>
            <p>
                Items 1 to 6 can be checked from the invoice in under a minute: run it through the{' '}
                <Link href="/check?utm_source=guide-supplier-invoice" className="underline" style={accent}>
                    invoice checker
                </Link>
                . Item 7 is on the GST portal.
            </p>
        </GuideArticle>
    );
}
