import { supabaseAdmin } from '@/lib/supabase-admin';
import { validateInvoice } from '@/lib/services/validationService';
import { sendEmailReport } from '@/lib/emailService';
import { getGstinStatus } from '@/lib/services/gstinStatusService';
import type { ParsedInvoice } from '@/types';

export async function processInvoiceCheck(
    checkId: string,
    paymentId?: string,
    razorpayPaymentId?: string,
    razorpaySignature?: string
) {
    console.log(`[ProcessingService] Starting processing for check: ${checkId}`);

    // 1. Get Check Data
    const { data: check, error: checkError } = await supabaseAdmin
        .from('checks')
        .select('*')
        .eq('id', checkId)
        .single();

    if (checkError || !check) {
        throw new Error('Check not found');
    }

    if (check.status === 'completed') {
        console.log(`[ProcessingService] Check ${checkId} already completed.`);
        return {
            success: true,
            alreadyProcessed: true,
            result: check.validation_result,
        };
    }

    // 2. Mark Payment as Captured (if payment details provided)
    if (paymentId) {
        const updateData: Record<string, string> = {
            status: 'captured',
            captured_at: new Date().toISOString(), // was: completed_at (wrong column)
        };

        if (razorpayPaymentId) updateData.razorpay_payment_id = razorpayPaymentId;
        if (razorpaySignature) updateData.razorpay_signature = razorpaySignature;

        await supabaseAdmin
            .from('payments')
            .update(updateData)
            .eq('id', paymentId);
    }

    // Update check status to processing
    await supabaseAdmin
        .from('checks')
        .update({
            status: 'processing',
            payment_status: 'success',
            // A quick check is inserted with a 7-day expiry, which nothing
            // cleared on payment. The nightly cleanup deleted paid reports while
            // the email promised the link would open them at any time.
            auto_delete_at: null,
            ...(razorpayPaymentId ? { razorpay_payment_id: razorpayPaymentId } : {}),
        })
        .eq('id', checkId);

    // 3. Deduct Credit (if applicable)
    if (check.user_id) {
        await deductCredit(check.user_id, checkId);
    }

    // 4. Build Invoice Data
    //
    // parsed_data is the only complete copy of the invoice: there are no
    // columns for invoiceType, placeOfSupply or reverseCharge, so rebuilding
    // from columns drops all three. reverseChargeRule is
    // `if (invoice.reverseCharge === true)` — without the flag the paid report
    // cannot raise the reverse-charge finding the free preview just showed.
    // Rows saved before parsed_data was written fall back to the columns;
    // their compliance fields are gone and nothing can recover them.
    const invoiceData = (check.parsed_data as ParsedInvoice | null) ?? {
        invoiceNumber: check.invoice_number,
        invoiceDate: check.invoice_date,
        supplierGSTIN: check.supplier_gstin,
        buyerGSTIN: check.buyer_gstin,
        lineItems: check.line_items,
        taxableTotalAmount: check.taxable_total_amount,
        totalTaxAmount: check.total_tax_amount,
        invoiceTotalAmount: check.invoice_total_amount,
    };

    // 5. Run Validation
    const startTime = Date.now();
    const validationResult = await validateInvoice(invoiceData);
    const processingTime = Date.now() - startTime;

    // 5b. Live GSTIN status for the supplier — paid report only, never the
    // free preview. Best-effort: getGstinStatus never throws, and a missing
    // result here must never stop the report from being saved and sent.
    if (invoiceData.supplierGSTIN) {
        try {
            validationResult.supplierGstinStatus = await getGstinStatus(invoiceData.supplierGSTIN);
        } catch (err) {
            console.error('[ProcessingService] GSTIN status lookup failed (non-blocking):', err);
        }
    }

    // 6. Save Results
    await supabaseAdmin
        .from('checks')
        .update({
            status: 'completed',
            health_score: validationResult.healthScore,
            risk_level: validationResult.riskLevel,
            issues_found: validationResult.issuesFound,
            checks_passed: validationResult.checksPassed,
            validation_result: validationResult,
            processing_time_ms: processingTime,
            // status said 'completed' while completed_at stayed null on every
            // row, so there was no record of when the paid step finished.
            completed_at: new Date().toISOString(),
        })
        .eq('id', checkId);

    console.log(`[ProcessingService] Check ${checkId} completed successfully.`);

    // 7. Send Email Report (Non-blocking)
    let reportEmail = check.guest_email;

    if (!reportEmail && check.user_id) {
        const { data: userData } = await supabaseAdmin
            .from('users')
            .select('email')
            .eq('id', check.user_id)
            .single();
        reportEmail = userData?.email;
    }

    // Fire-and-forget so a Resend outage can never cost someone the report on
    // screen — but the outcome is recorded, or report_email_sent stays false
    // on every row and a failed send looks the same as an address never asked
    // for. Until now both were true of every check: email_logs held zero rows.
    if (reportEmail) {
        sendEmailReport(reportEmail, validationResult, checkId, invoiceData.invoiceNumber)
            .then(() => supabaseAdmin
                .from('checks')
                .update({
                    report_email: reportEmail,
                    report_email_sent: true,
                    report_email_sent_at: new Date().toISOString(),
                })
                .eq('id', checkId))
            .catch((err) => {
                console.error('[ProcessingService] Email failed (non-blocking):', err);
                return supabaseAdmin
                    .from('checks')
                    .update({ report_email: reportEmail, report_email_sent: false })
                    .eq('id', checkId);
            });
    }

    return {
        success: true,
        result: validationResult,
    };
}

async function deductCredit(userId: string, checkId: string) {
    // Use atomic RPC to prevent race conditions (same pattern as /api/validate)
    const { error: rpcError } = await supabaseAdmin
        .rpc('decrement_credits', { user_id_param: userId, amount: 1 });

    if (rpcError) {
        console.error('Credit deduction RPC error:', rpcError);
        throw new Error('Credit deduction failed');
    }

    // Get updated balance for the transaction log
    const { data: user } = await supabaseAdmin
        .from('users')
        .select('credits_remaining')
        .eq('id', userId)
        .single();

    await supabaseAdmin
        .from('credit_transactions')
        .insert({
            user_id: userId,
            transaction_type: 'usage',
            credits_used: 1,
            credits_added: 0,
            credits_balance: user?.credits_remaining ?? 0,
            check_id: checkId,
            description: 'Invoice validation check',
        });
}
