import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';
import { GUIDES } from '@/lib/guides';
import { GST_ERROR_CODES } from '@/lib/gstErrorCodes';

/**
 * Dates are fixed constants rather than `new Date()`. Stamping every entry with
 * the build time tells crawlers the whole site changed on every deploy, which
 * makes lastmod worthless as a signal — bump these when the page actually changes.
 */
const CORE_UPDATED = new Date('2026-08-13');
const LEGAL_UPDATED = new Date('2026-02-22');

export default function sitemap(): MetadataRoute.Sitemap {
    const guidePages: MetadataRoute.Sitemap = GUIDES.map((guide) => ({
        url: `${SITE_URL}/guides/${guide.slug}`,
        lastModified: new Date(guide.updated),
        changeFrequency: 'monthly',
        priority: 0.7,
    }));

    const errorCodePages: MetadataRoute.Sitemap = GST_ERROR_CODES.map((e) => ({
        url: `${SITE_URL}/gst-error-codes/${e.code.toLowerCase()}`,
        lastModified: new Date(e.lastReviewed),
        changeFrequency: 'monthly',
        priority: 0.6,
    }));

    return [
        // Core
        {
            url: SITE_URL,
            lastModified: CORE_UPDATED,
            changeFrequency: 'weekly',
            priority: 1.0,
        },
        {
            url: `${SITE_URL}/check`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'weekly',
            priority: 0.9,
        },
        {
            url: `${SITE_URL}/pricing`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'weekly',
            priority: 0.8,
        },

        // SEO / Free tools (high-value pages for March GST deadline traffic)
        {
            url: `${SITE_URL}/bulk`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'weekly',
            priority: 0.9,
        },
        {
            url: `${SITE_URL}/gst-number-check`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.9,
        },
        {
            url: `${SITE_URL}/verify-invoice`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.9,
        },
        {
            url: `${SITE_URL}/vendor-invoice-check`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.8,
        },
        {
            url: `${SITE_URL}/vendor-gst-watch`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.7,
        },
        {
            url: `${SITE_URL}/gstr-2b-reconciliation`,
            lastModified: new Date('2026-09-27'),
            changeFrequency: 'monthly',
            priority: 0.7,
        },
        {
            url: `${SITE_URL}/gst-notice-help`,
            lastModified: new Date('2026-09-27'),
            changeFrequency: 'monthly',
            priority: 0.7,
        },
        {
            // Ships alone, without the guide cluster that would normally
            // surround it. Thirteen pages here are already stuck at
            // "Discovered — currently not indexed", so the constraint is crawl
            // budget, not page count: adding more thin pages to a domain in
            // that state makes it worse. One tool page, then links to it.
            // Built against measured demand rather than a guess: roughly 160
            // impressions a month across "invoice number check" and its
            // variants, with no page targeting any of them until now.
            url: `${SITE_URL}/invoice-number-check`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.9,
        },
        {
            url: `${SITE_URL}/unpaid-invoice`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.9,
        },
        {
            url: `${SITE_URL}/gst-penalty-calculator`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.9,
        },
        // /ca-case-studies is deliberately absent. It carries
        // `robots: { index: false }` until there is a real case study on it,
        // and listing a noindexed URL in the sitemap sends Google two
        // contradictory instructions about the same page. Add it back in the
        // same change that lifts the noindex.

        // Guides
        {
            url: `${SITE_URL}/guides`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'weekly',
            priority: 0.8,
        },
        ...guidePages,
        {
            url: `${SITE_URL}/gst-error-codes`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.8,
        },
        ...errorCodePages,

        // Marketing
        {
            url: `${SITE_URL}/about`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.5,
        },
        {
            url: `${SITE_URL}/faq`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.6,
        },
        {
            url: `${SITE_URL}/contact`,
            lastModified: CORE_UPDATED,
            changeFrequency: 'monthly',
            priority: 0.4,
        },

        // Legal
        {
            url: `${SITE_URL}/privacy`,
            lastModified: LEGAL_UPDATED,
            changeFrequency: 'yearly',
            priority: 0.3,
        },
        {
            url: `${SITE_URL}/terms`,
            lastModified: LEGAL_UPDATED,
            changeFrequency: 'yearly',
            priority: 0.3,
        },
        {
            url: `${SITE_URL}/refund`,
            lastModified: LEGAL_UPDATED,
            changeFrequency: 'yearly',
            priority: 0.3,
        },
    ];
}
