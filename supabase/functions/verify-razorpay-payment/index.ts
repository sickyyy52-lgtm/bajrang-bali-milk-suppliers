// Supabase Edge Function: verify-razorpay-payment
// Server-authoritative Razorpay payment verification.
//
// Security model:
//   1. The caller MUST present a valid Supabase user JWT (owner or admin).
//   2. The Razorpay HMAC-SHA256 signature over "<order_id>|<payment_id>" is verified
//      against the server-side secret — the browser callback is never trusted as-is.
//   3. The payment is then FETCHED from Razorpay's API server-side; status, amount
//      and currency must all match the local order before anything is marked paid.
//      "authorized" (captured = false) NEVER marks the order paid.
//   4. Local bookkeeping happens inside record_razorpay_payment_verified() — a single
//      atomic, service-role-only database routine that re-checks ownership, provider
//      ids, amount and currency, is idempotent for duplicate callbacks and advances
//      pending orders to confirmed exactly once. The orders table is never updated
//      ad-hoc here, so the order state machine cannot be bypassed.
//   5. No secrets are ever returned to the client.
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

async function computeHmacHex(secret: string, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const ba = a.trim().toLowerCase();
  const bb = b.trim().toLowerCase();
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i += 1) {
    diff |= ba.charCodeAt(i) ^ bb.charCodeAt(i);
  }
  return diff === 0;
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
    // 1. Authenticate the caller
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
    let payload: Record<string, unknown>;
    try {
      payload = await req.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body.' }, 400);
    }
    const orderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
    const providerOrderId = typeof payload.razorpay_order_id === 'string' ? payload.razorpay_order_id.trim() : '';
    const providerPaymentId = typeof payload.razorpay_payment_id === 'string' ? payload.razorpay_payment_id.trim() : '';
    const signature = typeof payload.razorpay_signature === 'string' ? payload.razorpay_signature.trim() : '';

    const uuidRe = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
    if (!uuidRe.test(orderId)) {
      return jsonResponse({ error: 'A valid order_id (UUID) is required.' }, 400);
    }
    if (!providerOrderId.startsWith('order_') || !providerPaymentId.startsWith('pay_') || !/^[0-9a-fA-F]{64}$/.test(signature)) {
      return jsonResponse({ error: 'Missing or malformed Razorpay payment parameters.' }, 400);
    }

    if (!razorpayKeySecret) {
      return jsonResponse({ error: 'Payment verification is not configured on the server.' }, 503);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // ------------------------------------------------------------------
    // 3. Load the order and authorise the caller (owner or admin)
    // ------------------------------------------------------------------
    const { data: order, error: orderError } = await adminClient
      .from('orders')
      .select('id, total_inr, status, payment_status, user_id')
      .eq('id', orderId)
      .maybeSingle();

    if (orderError) {
      return jsonResponse({ error: 'Could not load the order. Please retry.' }, 500);
    }
    if (!order) {
      return jsonResponse({ error: 'Order not found.' }, 404);
    }

    if (caller.id !== order.user_id) {
      const { data: callerProfile, error: profileError } = await adminClient
        .from('profiles')
        .select('role, is_active')
        .eq('id', caller.id)
        .maybeSingle();
      if (profileError) {
        return jsonResponse({ error: 'Could not verify permissions. Please retry.' }, 500);
      }
      const isAdmin = callerProfile?.role === 'admin' && callerProfile?.is_active !== false;
      if (!isAdmin) {
        return jsonResponse({ error: 'You are not allowed to verify payment for this order.' }, 403);
      }
    }

    // ------------------------------------------------------------------
    // 4. Verify the HMAC-SHA256 signature (constant-time comparison)
    // ------------------------------------------------------------------
    const expectedSignature = await computeHmacHex(razorpayKeySecret, `${providerOrderId}|${providerPaymentId}`);
    const signatureValid = timingSafeEqualHex(expectedSignature, signature);

    // ------------------------------------------------------------------
    // 5. Fetch the payment from Razorpay server-side (never trust the client)
    // ------------------------------------------------------------------
    let providerPayment: Record<string, unknown> | null = null;
    let providerFetchError: string | null = null;
    if (razorpayKeyId) {
      try {
        const basicAuth = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
        const payRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(providerPaymentId)}`, {
          headers: { Authorization: `Basic ${basicAuth}` },
        });
        if (payRes.ok) {
          providerPayment = (await payRes.json()) as Record<string, unknown>;
        } else {
          providerFetchError = `Razorpay returned HTTP ${payRes.status}.`;
        }
      } catch {
        providerFetchError = 'Could not reach the payment gateway.';
      }
    } else {
      providerFetchError = 'RAZORPAY_KEY_ID is not configured.';
    }

    if (!providerPayment) {
      console.error('Razorpay fetch failed', providerFetchError);
      return jsonResponse({
        error: 'Could not confirm the payment with Razorpay. If you were charged, keep the payment id and contact support — the order will be reconciled.',
      }, 502);
    }

    const providerStatus = String(providerPayment.status ?? '').toLowerCase();
    const providerOrder = String(providerPayment.order_id ?? '');
    const providerAmount = Number(providerPayment.amount ?? NaN); // paise
    const providerCurrency = String(providerPayment.currency ?? '').toUpperCase();
    const expectedAmountPaise = Math.round(Number(order.total_inr) * 100);

    if (!providerOrder || providerOrder !== providerOrderId) {
      return jsonResponse({ error: 'The payment does not belong to the Razorpay order initiated for this order.' }, 400);
    }
    if (providerCurrency !== 'INR') {
      return jsonResponse({ error: 'Unsupported payment currency.' }, 400);
    }
    if (!Number.isFinite(providerAmount) || providerAmount !== expectedAmountPaise) {
      return jsonResponse({
        error: `Amount mismatch: Razorpay reports ${providerAmount} paise but the order totals ${expectedAmountPaise} paise. Payment NOT recorded; contact support.`,
      }, 400);
    }

    // ------------------------------------------------------------------
    // 6. Atomic, guarded local bookkeeping via the service-role-only RPC
    // ------------------------------------------------------------------
    const { data: rpcResult, error: rpcError } = await adminClient.rpc('record_razorpay_payment_verified', {
      p_order_id: orderId,
      p_caller_id: caller.id,
      p_provider_order_id: providerOrderId,
      p_provider_payment_id: providerPaymentId,
      p_signature: signature,
      p_signature_valid: signatureValid,
      p_razorpay_status: providerStatus,
      p_amount_inr: Number((providerAmount / 100).toFixed(2)),
      p_currency: providerCurrency,
      p_raw: providerPayment,
    });

    if (rpcError) {
      console.error('record_razorpay_payment_verified failed', rpcError);
      const message = rpcError.message ?? 'Payment could not be recorded.';
      const isClientFault = /not found|not allowed|mismatch|cancelled|cancelled|delivered|signature|Invalid|Unsupported|currency|already paid/i.test(message);
      return jsonResponse({ error: message }, isClientFault ? 400 : 500);
    }

    const result = (rpcResult ?? {}) as Record<string, unknown>;

    if (result.verified === true) {
      return jsonResponse({
        verified: true,
        status: 'paid',
        duplicate: result.duplicate === true,
        order_status: result.order_status ?? null,
      }, 200);
    }

    if (result.reason === 'authorized_not_captured') {
      return jsonResponse({
        verified: false,
        status: 'authorized',
        error: 'The payment was authorised but not captured. Capture it in the Razorpay dashboard, then retry verification.',
      }, 409);
    }

    return jsonResponse({
      verified: false,
      status: result.reason ?? providerStatus,
      error: result.message ?? 'The payment was not captured.',
    }, 402);
  } catch (err) {
    console.error('verify-razorpay-payment failed', err);
    return jsonResponse({ error: 'Unexpected server error. Please retry.' }, 500);
  }
});
