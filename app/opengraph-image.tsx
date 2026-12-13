import { ImageResponse } from 'next/og';

/**
 * Default social preview for every route that does not define its own.
 *
 * Replaces a hardcoded /og-image.png reference that 404'd — so link previews
 * were blank on the homepage, and the pages added later (/bulk, the guides,
 * the error codes) carried no og:image at all. That matters more here than on
 * most sites: this gets forwarded in CA and seller WhatsApp groups, where the
 * preview card is the whole first impression.
 *
 * Generated rather than a static file so it stays in step with the brand and
 * needs no binary asset in the repo. Matches the site's warm palette.
 *
 * Dec 2026: rewritten for the person who RECEIVED an invoice, to match the
 * homepage hero ("Check an invoice before you pay it"); this card is also what
 * a supplier sees when a customer shares a check on WhatsApp. "Built for CA
 * firms" went: that channel is dead and the claim was unbacked. The logo tick
 * is an SVG now: as a text glyph, next/og tried to download a font for it,
 * got a 400, and drew an empty box.
 */

export const runtime = 'edge';
export const alt = 'InvoiceCheck.in — check a GST invoice before you pay it';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OgImage() {
    return new ImageResponse(
        (
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    background: '#281E15',
                    padding: '72px',
                    fontFamily: 'sans-serif',
                }}
            >
                {/* Wordmark */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <div
                        style={{
                            width: '44px',
                            height: '44px',
                            borderRadius: '12px',
                            background: '#9E542F',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#FAF8F6',
                            fontSize: '26px',
                            fontWeight: 700,
                        }}
                    >
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FAF8F6" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                    </div>
                    <div style={{ color: '#FAF8F6', fontSize: '30px', fontWeight: 700 }}>
                        InvoiceCheck.in
                    </div>
                </div>

                {/* Headline */}
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <div
                        style={{
                            color: '#FAF8F6',
                            fontSize: '68px',
                            fontWeight: 800,
                            lineHeight: 1.1,
                            letterSpacing: '-1.5px',
                        }}
                    >
                        Check an invoice
                    </div>
                    <div
                        style={{
                            color: '#D4A056',
                            fontSize: '68px',
                            fontWeight: 800,
                            lineHeight: 1.1,
                            letterSpacing: '-1.5px',
                        }}
                    >
                        before you pay it
                    </div>
                    <div style={{ color: '#B8A895', fontSize: '28px', marginTop: '24px' }}>
                        16 checks · GSTIN, tax type, reverse charge, HSN, arithmetic
                    </div>
                </div>

                {/* Footer strip */}
                <div style={{ display: 'flex', gap: '14px' }}>
                    {['Free, no sign-up', 'Flags input tax credit at risk', 'Every flag cites its section'].map((t) => (
                        <div
                            key={t}
                            style={{
                                display: 'flex',
                                background: 'rgba(250,248,246,0.08)',
                                border: '1px solid rgba(250,248,246,0.15)',
                                borderRadius: '999px',
                                padding: '10px 22px',
                                color: '#E8E0D8',
                                fontSize: '22px',
                            }}
                        >
                            {t}
                        </div>
                    ))}
                </div>
            </div>
        ),
        size
    );
}
