// Supabase Edge Function: create-razorpay-order
// Creates (or reuses) a Razorpay order for an existing Supabase order.
//
// Security model:
//   1. The caller MUST present a valid Supabase user JWT (Authorization: Bearer ...).
//   2. The order must exist, be payable (not cancelled, not already paid) and either
//      belong to the caller or the caller must be an admin.
//   3. Idempotent: if payments.provider_order_id already holds a Razorpay order id
//      for this order, it is returned as-is instead of creating a duplicate.
//   4. Razorpay credentials stay server-side; the browser only ever receives the
//      publishable key id, the Razorpay order id and the amount.
//
// Required Edge Function Secrets (never exposed to the browser):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID') ?? '';
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET') ?? '';

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: 'Server is not configured correctly.' }, 500);
    }

    // ------------------------------------------------------------------
    // 1. Authenticate the caller from the Authorization bearer token
    // ------------------------------------------------------------------
    const authHeader = req.headers.get('Authorization') ?? req.headers.get('authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return jsonResponse({ error: 'Authentication required. Please sign in and retry.' }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    const caller = userData?.user;
    if (userError || !caller) {
      return jsonResponse({ error: 'Your session has expired. Please sign in again.' }, 401);
    }

    // ------------------------------------------------------------------
    // 2. Parse and validate the payload
    // ------------------------------------------------------------------
    let payload: { order_id?: unknown };
    try {
      payload = await req.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body.' }, 400);
    }
    const orderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
    if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(orderId)) {
      return jsonResponse({ error: 'A valid order_id (UUID) is required.' }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // ------------------------------------------------------------------
    // 3. Load the order and authorise the caller (owner or admin)
    // ------------------------------------------------------------------
    const { data: order, error: orderError } = await adminClient
      .from('orders')
      .select('id, order_number, total_inr, status, payment_status, payment_method, user_id')
      .eq('id', orderId)
      .maybeSingle();

    if (orderError) {
      return jsonResponse({ error: 'Could not load the order. Please retry.' }, 500);
    }
    if (!order) {
      return jsonResponse({ error: 'Order not found.' }, 404);
    }

    let isAdmin = false;
    if (caller.id !== order.user_id) {
      const { data: callerProfile, error: profileError } = await adminClient
        .from('profiles')
        .select('role, is_active')
        .eq('id', caller.id)
        .maybeSingle();
      if (profileError) {
        return jsonResponse({ error: 'Could not verify permissions. Please retry.' }, 500);
      }
      isAdmin = callerProfile?.role === 'admin' && callerProfile?.is_active !== false;
      if (!isAdmin) {
        return jsonResponse({ error: 'You are not allowed to initiate payment for this order.' }, 403);
      }
    }

    // ------------------------------------------------------------------
    // 4. Eligibility checks
    // ------------------------------------------------------------------
    if (String(order.status) === 'cancelled') {
      return jsonResponse({ error: 'This order has been cancelled and cannot be paid.' }, 400);
    }
    if (String(order.payment_status) === 'paid') {
      return jsonResponse({ error: 'This order is already paid.' }, 400);
    }
    if (String(order.payment_method) !== 'razorpay') {
      return jsonResponse({ error: 'Online payment is not enabled for this order.' }, 400);
    }

    if (!razorpayKeyId || !razorpayKeySecret) {
      return jsonResponse(
        { error: 'Online payments are not configured on the server yet. Please pay on delivery/pickup.' },
        503
      );
    }

    const amountPaise = Math.round(Number(order.total_inr) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      return jsonResponse({ error: 'Order amount is invalid; cannot initiate payment.' }, 400);
    }

    // ------------------------------------------------------------------
    // 5. Idempotency: reuse an existing provider order id if present
    // ------------------------------------------------------------------
    const { data: existingPayment, error: paymentLookupError } = await adminClient
      .from('payments')
      .select('id, provider_order_id, status')
      .eq('order_id', order.id)
      .maybeSingle();

    if (paymentLookupError) {
      return jsonResponse({ error: 'Could not load the payment record. Please retry.' }, 500);
    }
    if (!existingPayment) {
      return jsonResponse({ error: 'No payment record exists for this order.' }, 409);
    }
    if (String(existingPayment.status) === 'paid') {
      return jsonResponse({ error: 'This order is already paid.' }, 400);
    }
    if (existingPayment.provider_order_id) {
      return jsonResponse({
        razorpay_order_id: existingPayment.provider_order_id,
        razorpay_key_id: razorpayKeyId,
        amount_paise: amountPaise,
        currency: 'INR',
        order_number: order.order_number,
        reused: true,
      }, 200);
    }

    // ------------------------------------------------------------------
    // 6. Create the Razorpay order server-side
    // ------------------------------------------------------------------
    const basicAuth = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
    let rzpOrder: Record<string, unknown> | null = null;
    try {
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: String(order.order_number ?? order.id).slice(0, 40),
          notes: { supabase_order_id: order.id },
        }),
      });
      rzpOrder = (await rzpRes.json()) as Record<string, unknown>;
      if (!rzpRes.ok || typeof rzpOrder?.id !== 'string' || !rzpOrder.id) {
        const description =
          (rzpOrder?.error as { description?: string } | undefined)?.description ??
          'Failed to create the Razorpay order.';
        return jsonResponse({ error: `Gateway error: ${description}` }, 502);
      }
    } catch {
      return jsonResponse({ error: 'Could not reach the payment gateway. Please retry shortly.' }, 502);
    }

    // Guard against concurrent creators: only claim the link if the row is
    // still pending AND has no provider order id yet. If another request won
    // the race, adopt ITS provider order id instead of returning ours.
    const { data: claimed, error: updateError } = await adminClient
      .from('payments')
      .update({
        provider: 'razorpay',
        provider_order_id: rzpOrder.id,
        status: 'pending',
        amount_inr: order.total_inr,
        currency: 'INR',
        raw_response: rzpOrder,
      })
      .eq('id', existingPayment.id)
      .eq('status', 'pending')
      .is('provider_order_id', null)
      .select('provider_order_id')
      .maybeSingle();

    if (updateError) {
      return jsonResponse({
        error: 'The gateway order was created but could not be linked to your order locally. Please contact support with your order number before paying.',
      }, 500);
    }

    if (!claimed) {
      // Lost the race — read the winner's provider order id and return it.
      const { data: winner } = await adminClient
        .from('payments')
        .select('provider_order_id')
        .eq('id', existingPayment.id)
        .maybeSingle();
      if (winner?.provider_order_id) {
        return jsonResponse({
          razorpay_order_id: winner.provider_order_id,
          razorpay_key_id: razorpayKeyId,
          amount_paise: amountPaise,
          currency: 'INR',
          order_number: order.order_number,
          reused: true,
        }, 200);
      }
      return jsonResponse({ error: 'The order was already finalised. Please refresh and retry.' }, 409);
    }

    return jsonResponse({
      razorpay_order_id: rzpOrder.id,
      razorpay_key_id: razorpayKeyId,
      amount_paise: amountPaise,
      currency: 'INR',
      order_number: order.order_number,
      reused: false,
    }, 200);
  } catch (err) {
    console.error('create-razorpay-order failed', err);
    return jsonResponse({ error: 'Unexpected server error. Please retry.' }, 500);
  }
});
