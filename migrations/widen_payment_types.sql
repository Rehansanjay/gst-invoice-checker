-- payments.payment_type only allowed 'quick_check' and 'package_purchase', and
-- payments.status had no 'completed'. So the rows written by
-- /api/bulk-quick-check ('bulk_check') and /api/unpaid-invoice/order
-- ('msme_computation') have always failed to insert (the routes treat that as
-- non-fatal and log it), and the certificate's one-payment-one-delivery guard,
-- which sets status 'completed', never had a row to mark.
-- Adds those, plus 'supplier_report' for the supplier filing report.
-- Widening only: every existing row still satisfies the new checks.

alter table public.payments drop constraint if exists payments_payment_type_check;
alter table public.payments add constraint payments_payment_type_check
    check (payment_type = any (array['quick_check', 'package_purchase', 'bulk_check', 'msme_computation', 'supplier_report']));

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check
    check (status = any (array['created', 'authorized', 'captured', 'completed', 'failed', 'refunded']));
