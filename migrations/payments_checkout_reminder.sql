-- ─────────────────────────────────────────────────────────────────────
-- payments.checkout_reminder_sent_at: one reminder per abandoned checkout.
--
-- Adds a nullable column. Touches no RLS policy, no constraint, no data.
--
-- /api/cron/checkout-reminder sets it after emailing someone who opened the
-- ₹49 checkout and left without paying, so nobody is ever reminded twice.
-- The cron also sets it before sending, as a claim, so two overlapping runs
-- cannot both send.
--
-- Applied to production on 12 Dec 2026.
-- ─────────────────────────────────────────────────────────────────────

alter table public.payments
    add column if not exists checkout_reminder_sent_at timestamptz;
