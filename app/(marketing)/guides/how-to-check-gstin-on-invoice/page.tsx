import type { Metadata } from 'next';
import Link from 'next/link';
import GuideArticle, { GuideH2, GuideNote } from '@/components/GuideArticle';
import { getGuide, guideUrl } from '@/lib/guides';
import { OG_IMAGE } from '@/lib/site';

/**
 * The GSTIN on its own: what each character means and what it can and cannot
 * prove. The fake-invoice guide covers the GSTIN as one of six checks; this
 * is the deep version people searching "check GSTIN on invoice" want, and it
 * sends them to the in-browser decoder on /verify-invoice.
 *
 * Holder-type letters match HOLDER_TYPES in lib/gstin.ts, which the decoder
 * uses, so the guide and the tool cannot disagree.
 */
const SLUG = 'how-to-check-gstin-on-invoice';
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

const PARTS = [
    { pos: '1–2', what: 'State code', detail: 'Where the business is registered: 27 Maharashtra, 29 Karnataka, 33 Tamil Nadu, 07 Delhi, 24 Gujarat, and so on.' },
    { pos: '3–12', what: 'PAN', detail: 'The holder\'s 10-character Permanent Account Number. Its 4th letter says what kind of holder it is.' },
    { pos: '13', what: 'Registration number', detail: 'How many registrations this PAN has in this state: 1 for the first, then 2 to 9, then A to Z.' },
    { pos: '14', what: 'Z', detail: 'Fixed as Z for ordinary registrations.' },
    { pos: '15', what: 'Check character', detail: 'Computed from the first 14. A single mistyped or swapped character almost always breaks it.' },
];

const HOLDERS = [
    ['C', 'Company'],
    ['P', 'Individual or proprietor'],
    ['F', 'Firm or LLP'],
    ['H', 'Hindu Undivided Family'],
    ['A', 'Association of Persons'],
    ['T', 'Trust'],
    ['B', 'Body of Individuals'],
    ['L', 'Local authority'],
    ['J', 'Artificial juridical person'],
    ['G', 'Government'],
];

export default function Page() {
    return (
        <GuideArticle guide={guide}>
            <p className="text-lg" style={{ color: 'var(--warm-charcoal)' }}>
                <strong>The short answer:</strong> check the GSTIN on an invoice in two steps. First,
                its structure. A GSTIN is 15 characters: a state code, the holder&apos;s PAN, a
                registration number, the letter Z and a check character. A mistyped or invented number
                usually fails that check, and a state code or PAN that doesn&apos;t fit the supplier is a
                second warning sign. Second, its status. Look it up on the GST portal and confirm it is
                Active, was registered before the invoice date, and belongs to a regular taxpayer.
            </p>

            <GuideH2 id="structure">What each character means</GuideH2>
            <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                    <thead>
                        <tr style={{ borderBottom: '1px solid var(--warm-border)' }}>
                            <th className="py-2 pr-3 text-left">Position</th>
                            <th className="py-2 pr-3 text-left">What it is</th>
                            <th className="py-2 text-left">What it tells you</th>
                        </tr>
                    </thead>
                    <tbody>
                        {PARTS.map((p) => (
                            <tr key={p.pos} style={{ borderBottom: '1px solid var(--warm-border-light)' }}>
                                <td className="py-2 pr-3 align-top font-mono">{p.pos}</td>
                                <td className="py-2 pr-3 align-top font-semibold" style={{ color: 'var(--warm-charcoal)' }}>{p.what}</td>
                                <td className="py-2 align-top">{p.detail}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p>
                Take <span className="font-mono">27AAPFU0939F1ZV</span> as an example. 27 is
                Maharashtra. <span className="font-mono">AAPFU0939F</span> is the PAN, and its 4th
                letter, F, means a firm. 1 means this is the firm&apos;s first registration in
                Maharashtra, then Z, then the check character V.
            </p>

            <GuideH2 id="checks">Five things to check from the number alone</GuideH2>
            <ol className="list-decimal pl-6 space-y-3">
                <li>
                    <strong>It is exactly 15 characters</strong>, digits and capital letters only. A space
                    or an O where a 0 should be is the most common typo.
                </li>
                <li>
                    <strong>The check character is right.</strong> GSTN computes the 15th character from the
                    first 14. You can&apos;t do it in your head, but any GSTIN checker can. A failure means a
                    typo or a made-up number. Either way, the invoice cannot support a credit as written.
                </li>
                <li>
                    <strong>The state code matches the address.</strong> A supplier with a Chennai address
                    and a GSTIN starting 27 (Maharashtra) is either billing from another registration or
                    not who they say they are. Ask which.
                </li>
                <li>
                    <strong>The holder type fits the business.</strong> The 4th letter of the PAN inside the
                    GSTIN says what kind of holder it is. A supplier calling itself &quot;Private Limited&quot;
                    should have a C. A proprietor&apos;s GSTIN carries a P.
                </li>
                <li>
                    <strong>The name fits the PAN.</strong> For a company or firm, the 5th letter of the PAN
                    is normally the first letter of its name. Treat a mismatch as a reason to look closer,
                    not as proof.
                </li>
            </ol>

            <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                    <thead>
                        <tr style={{ borderBottom: '1px solid var(--warm-border)' }}>
                            <th className="py-2 pr-3 text-left">4th letter of the PAN</th>
                            <th className="py-2 text-left">Holder type</th>
                        </tr>
                    </thead>
                    <tbody>
                        {HOLDERS.map(([letter, type]) => (
                            <tr key={letter} style={{ borderBottom: '1px solid var(--warm-border-light)' }}>
                                <td className="py-1.5 pr-3 font-mono">{letter}</td>
                                <td className="py-1.5">{type}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <GuideNote>
                The{' '}
                <Link href="/verify-invoice" className="underline" style={accent}>
                    invoice verifier
                </Link>{' '}
                runs all five structural checks as you type. It decodes the state, PAN and holder type and
                validates the check character, all in your browser. Nothing is sent anywhere.
            </GuideNote>

            <GuideH2 id="status">What the number cannot tell you: status</GuideH2>
            <p>
                A perfectly formed GSTIN can still belong to a registration that has been cancelled or
                suspended. That lives only on the GST portal. Search the number on the portal&apos;s{' '}
                <a href="https://services.gst.gov.in/services/searchtp" rel="nofollow noopener" target="_blank" className="underline" style={accent}>
                    taxpayer search
                </a>{' '}
                and read four fields:
            </p>
            <ul className="list-disc pl-6 space-y-2">
                <li><strong>Status:</strong> it must be Active. A cancelled or suspended registration cannot issue a valid tax invoice.</li>
                <li><strong>Effective date of registration:</strong> it must be before the invoice date.</li>
                <li><strong>Taxpayer type:</strong> a composition taxpayer may not charge GST. They issue a bill of supply, so GST on their invoice is a red flag.</li>
                <li><strong>Legal and trade name:</strong> these should match the name on the invoice.</li>
            </ul>

            <GuideH2 id="if-it-fails">If the GSTIN fails</GuideH2>
            <p>
                Most failures are honest typos, so start by asking the supplier to confirm the number from
                their registration certificate. If it was wrong, ask for a reissued invoice before you
                pay. A credit claimed against a wrong GSTIN will not match their return, and it will not
                appear in your GSTR-2B. If the number belongs to a cancelled registration, or the details
                simply don&apos;t add up, treat the invoice as unsafe to pay or claim against. The{' '}
                <Link href="/guides/verify-supplier-invoice-before-payment" className="underline" style={accent}>
                    supplier invoice guide
                </Link>{' '}
                covers what else to check before releasing payment.
            </p>
        </GuideArticle>
    );
}
