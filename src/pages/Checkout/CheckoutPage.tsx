import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { useAuth } from '@/features/auth/AuthContext';
import { useCart } from '@/features/cart/CartContext';
import { useBusinessSettings } from '@/hooks/useCatalog';
import {
  fetchCustomerAddresses,
  placeOrderTransaction,
  processVerifiedRazorpayPayment,
  upsertCustomerAddress,
} from '@/services/orderService';
import { formatInr } from '@/lib/formatters';
import {
  isOperatingDate,
  nextOperatingDate,
  todayIsoDate,
} from '@/lib/deliverySchedule';
import type { FulfillmentMethod, PaymentMethod } from '@/types/database';
import { cn } from '@/lib/utils';

const checkoutSchema = z
  .object({
    fulfillmentMethod: z.enum(['home_delivery', 'shop_pickup']),
    customerName: z.string().min(2, 'Please enter your full name'),
    customerPhone: z
      .string()
      .regex(/^[0-9+\-\s]{10,15}$/, 'Please enter a valid 10-digit phone number'),
    customerEmail: z.string().email('Enter a valid email').or(z.literal('')),
    addressLine1: z.string().optional(),
    addressLine2: z.string().optional(),
    landmark: z.string().optional(),
    city: z.string(),
    state: z.string(),
    pincode: z.string().optional(),
    orderNotes: z.string().optional(),
    paymentMethod: z.enum(['cod', 'pay_at_pickup', 'razorpay']),
    saveAddress: z.boolean(),
  })
  .superRefine((vals, ctx) => {
    if (vals.fulfillmentMethod === 'home_delivery') {
      if (!vals.addressLine1 || vals.addressLine1.trim().length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['addressLine1'],
          message: 'Please enter your complete delivery street / flat address',
        });
      }
      if (!vals.pincode || !/^[1-9][0-9]{5}$/.test(vals.pincode.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['pincode'],
          message: 'Please enter a valid 6-digit pincode',
        });
      }
    }
  });

type CheckoutFormValues = z.infer<typeof checkoutSchema>;

export function CheckoutPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user, profile, isAuthenticated, isConfigured } = useAuth();
  const {
    items,
    subtotalInr,
    taxPercent,
    taxInr,
    hasInvalidItems,
    getDeliveryCharge,
    getGrandTotal,
    clearCart,
  } = useCart();
  const { data: settings } = useBusinessSettings();

  const initialMode =
    searchParams.get('mode') === 'shop_pickup' ? 'shop_pickup' : 'home_delivery';

  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);

  const { data: savedAddresses = [] } = useQuery({
    queryKey: ['customer-addresses', user?.id],
    queryFn: () => fetchCustomerAddresses(user!.id),
    enabled: Boolean(user?.id && isConfigured),
  });

  const [deliveryDate, setDeliveryDate] = useState<string>('');
  const [deliverySlot, setDeliverySlot] = useState<string>('');

  const operatingDays = settings?.operating_days_of_week ?? [1, 2, 3, 4, 5, 6, 7];
  const deliverySlots = settings?.delivery_slots ?? [];

  // Keep a valid delivery date/slot selected for home delivery orders
  useEffect(() => {
    setDeliveryDate((prev) =>
      prev && isOperatingDate(prev, operatingDays)
        ? prev
        : nextOperatingDate(todayIsoDate(), operatingDays)
    );
    setDeliverySlot((prev) => (prev && deliverySlots.includes(prev) ? prev : deliverySlots[0] ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.operating_days_of_week, settings?.delivery_slots]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      fulfillmentMethod: initialMode,
      customerName: profile?.full_name ?? '',
      customerPhone: profile?.phone ?? '',
      customerEmail: profile?.email ?? user?.email ?? '',
      addressLine1: '',
      addressLine2: '',
      landmark: '',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '',
      orderNotes: '',
      paymentMethod: initialMode === 'shop_pickup' ? 'pay_at_pickup' : 'cod',
      saveAddress: false,
    },
  });

  const fulfillmentMethod = watch('fulfillmentMethod');
  const paymentMethod = watch('paymentMethod');

  // Populate profile fields when loaded
  useEffect(() => {
    if (profile) {
      if (profile.full_name) setValue('customerName', profile.full_name);
      if (profile.phone) setValue('customerPhone', profile.phone);
      if (profile.email) setValue('customerEmail', profile.email);
    }
  }, [profile, setValue]);

  // Populate default saved address when available
  useEffect(() => {
    if (savedAddresses.length > 0 && !selectedAddressId) {
      const def = savedAddresses.find((a) => a.is_default) ?? savedAddresses[0];
      setSelectedAddressId(def.id);
      setValue('customerName', def.recipient_name);
      setValue('customerPhone', def.phone);
      setValue('addressLine1', def.address_line1);
      setValue('addressLine2', def.address_line2 ?? '');
      setValue('landmark', def.landmark ?? '');
      setValue('city', def.city);
      setValue('state', def.state);
      setValue('pincode', def.pincode);
    }
  }, [savedAddresses, selectedAddressId, setValue]);

  // Adjust payment method automatically if incompatible with fulfillment
  useEffect(() => {
    if (fulfillmentMethod === 'shop_pickup' && paymentMethod === 'cod') {
      setValue('paymentMethod', 'pay_at_pickup');
    } else if (fulfillmentMethod === 'home_delivery' && paymentMethod === 'pay_at_pickup') {
      setValue('paymentMethod', 'cod');
    }
  }, [fulfillmentMethod, paymentMethod, setValue]);

  if (items.length === 0) {
    return (
      <PageTransition>
        <SectionContainer tone="ivory" spacing="lg" className="pt-16">
          <div className="mx-auto max-w-xl rounded-[2rem] border border-charcoal/10 bg-cream p-10 text-center">
            <ShoppingBag className="mx-auto h-10 w-10 text-forest" />
            <h1 className="mt-4 font-serif text-3xl text-charcoal">No Items to Checkout</h1>
            <p className="mt-2 text-sm text-charcoal-muted">
              Add dairy products to your cart before proceeding to checkout.
            </p>
            <div className="mt-7">
              <Button to="/products" variant="primary">
                Shop Dairy Catalogue
              </Button>
            </div>
          </div>
        </SectionContainer>
      </PageTransition>
    );
  }

  const deliveryFee = getDeliveryCharge(fulfillmentMethod);
  const grandTotal = getGrandTotal(fulfillmentMethod);

  const onSubmit = async (values: CheckoutFormValues) => {
    try {
      if (hasInvalidItems) {
        toast.error('Please remove unavailable items from your cart before placing the order.');
        return;
      }

      if (values.fulfillmentMethod === 'home_delivery') {
        if (!deliveryDate) {
          toast.error('Please choose a delivery date.');
          return;
        }
        if (!isOperatingDate(deliveryDate, operatingDays)) {
          toast.error('The store does not deliver on that day. Pick an operating day.');
          return;
        }
        if (deliverySlots.length > 0 && !deliverySlot) {
          toast.error('Please choose a delivery slot.');
          return;
        }
      }

      const minimumOrder = settings?.minimum_order_amount_inr ?? 0;
      if (minimumOrder > 0 && subtotalInr < minimumOrder) {
        toast.error(
          `Minimum order amount is ${formatInr(minimumOrder)}. Please add more items before placing the order.`
        );
        return;
      }

      // Optionally save new address for logged-in customer
      if (
        isAuthenticated &&
        user &&
        values.fulfillmentMethod === 'home_delivery' &&
        values.saveAddress &&
        values.addressLine1 &&
        values.pincode
      ) {
        await upsertCustomerAddress(user.id, {
          label: 'Home',
          recipient_name: values.customerName.trim(),
          phone: values.customerPhone.trim(),
          address_line1: values.addressLine1.trim(),
          address_line2: values.addressLine2?.trim() || null,
          landmark: values.landmark?.trim() || null,
          city: values.city.trim() || 'Pune',
          state: values.state.trim() || 'Maharashtra',
          pincode: values.pincode.trim(),
          is_default: savedAddresses.length === 0,
        });
      }

      const deliveryAddressSnapshot =
        values.fulfillmentMethod === 'home_delivery'
          ? {
              recipient_name: values.customerName.trim(),
              phone: values.customerPhone.trim(),
              address_line1: values.addressLine1!.trim(),
              address_line2: values.addressLine2?.trim() || undefined,
              landmark: values.landmark?.trim() || undefined,
              city: values.city.trim() || 'Pune',
              state: values.state.trim() || 'Maharashtra',
              pincode: values.pincode!.trim(),
            }
          : null;

      // Execute atomic server-side order creation & inventory reservation
      const orderResult = await placeOrderTransaction({
        customerName: values.customerName,
        customerPhone: values.customerPhone,
        customerEmail: values.customerEmail || undefined,
        fulfillmentMethod: values.fulfillmentMethod as FulfillmentMethod,
        deliveryAddress: deliveryAddressSnapshot,
        orderNotes: values.orderNotes,
        paymentMethod: values.paymentMethod as PaymentMethod,
        items: items.map((i) => ({
          variant_id: i.variantId,
          quantity: i.quantity,
        })),
        preferredDeliveryDate: values.fulfillmentMethod === 'home_delivery' ? deliveryDate : null,
        deliverySlot: values.fulfillmentMethod === 'home_delivery' ? deliverySlot || null : null,
      });

      await clearCart();
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      await queryClient.invalidateQueries({ queryKey: ['customer-orders'] });

      // If Razorpay online payment was selected, run verified payment flow before marking paid
      if (values.paymentMethod === 'razorpay') {
        try {
          await processVerifiedRazorpayPayment({
            orderId: orderResult.order_id,
            customerName: values.customerName,
            customerEmail: values.customerEmail || undefined,
            customerPhone: values.customerPhone,
          });
          toast.success('Payment verified and order confirmed!');
        } catch (payErr) {
          toast.warning(
            payErr instanceof Error
              ? payErr.message
              : 'Order saved, but online payment remains pending verification.'
          );
        }
      } else {
        toast.success(`Order ${orderResult.order_number} placed successfully!`);
      }

      navigate(
        `/order-confirmation/${encodeURIComponent(orderResult.order_number)}?phone=${encodeURIComponent(
          values.customerPhone.trim()
        )}`,
        { replace: true }
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not complete order.');
    }
  };

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="md" className="pt-10 sm:pt-14">
        <div className="border-b border-charcoal/12 pb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
              Secure Checkout
            </p>
            <h1 className="mt-1 font-serif text-3xl sm:text-5xl font-medium text-charcoal">
              Complete Your Order
            </h1>
          </div>

        </div>

        {!isAuthenticated && (
          <div className="mt-8 rounded-3xl border border-forest/25 bg-cream p-8 sm:p-10 text-center">
            <ShoppingBag className="mx-auto h-10 w-10 text-forest" />
            <h2 className="mt-4 font-serif text-2xl sm:text-3xl font-medium text-charcoal">
              Please sign in to place your order
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-charcoal-muted">
              Orders are always linked to your account so we can deliver them, track them and
              keep your running statement accurate. Your cart will be waiting for you.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/login?redirect=/checkout"
                className="inline-flex items-center rounded-2xl bg-forest px-6 py-3 text-sm font-semibold text-ivory hover:bg-forest-deep"
              >
                Sign in
              </Link>
              <Link
                to="/signup?redirect=/checkout"
                className="inline-flex items-center rounded-2xl border border-charcoal/15 bg-ivory px-6 py-3 text-sm font-semibold text-charcoal hover:border-forest"
              >
                Create an account
              </Link>
            </div>
          </div>
        )}

        {isAuthenticated && (
        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          {/* Left Form Steps */}
          <div className="lg:col-span-7 space-y-6">
            {/* Step 1: Fulfillment Method */}
            <div className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8">
              <h2 className="font-serif text-2xl font-medium text-charcoal">
                1. Fulfillment Method
              </h2>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  disabled={settings?.is_delivery_enabled === false}
                  onClick={() => setValue('fulfillmentMethod', 'home_delivery')}
                  className={cn(
                    'flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer disabled:opacity-45',
                    fulfillmentMethod === 'home_delivery'
                      ? 'border-forest bg-forest/6 ring-1 ring-forest'
                      : 'border-charcoal/15 bg-ivory hover:border-forest/40'
                  )}
                >
                  <Truck className="h-5 w-5 text-forest shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-sm font-semibold text-charcoal">
                      Home Delivery
                    </span>
                    <span className="mt-0.5 block text-xs text-charcoal-muted">
                      Doorstep delivery in Pune
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={settings?.is_pickup_enabled === false}
                  onClick={() => setValue('fulfillmentMethod', 'shop_pickup')}
                  className={cn(
                    'flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer disabled:opacity-45',
                    fulfillmentMethod === 'shop_pickup'
                      ? 'border-forest bg-forest/6 ring-1 ring-forest'
                      : 'border-charcoal/15 bg-ivory hover:border-forest/40'
                  )}
                >
                  <Store className="h-5 w-5 text-forest shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-sm font-semibold text-charcoal">Shop Pickup</span>
                    <span className="mt-0.5 block text-xs text-charcoal-muted">
                      Collect from Pune counter (Free)
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* Step 2: Delivery Date & Slot (home delivery) */}
            {fulfillmentMethod === 'home_delivery' && (
              <div className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8 space-y-4">
                <h2 className="font-serif text-2xl font-medium text-charcoal flex items-center gap-2">
                  <CalendarDays className="h-5 w-5 text-forest" /> 2. Delivery Date & Slot
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle mb-1.5">
                      Delivery Date *
                    </label>
                    <input
                      type="date"
                      min={todayIsoDate()}
                      value={deliveryDate}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (isOperatingDate(next, operatingDays)) {
                          setDeliveryDate(next);
                        } else {
                          toast.error('The store is closed on that day. Please pick an operating day.');
                        }
                      }}
                      className="h-12 w-full rounded-2xl border border-charcoal/15 bg-ivory px-4 text-sm text-charcoal focus:border-forest focus:outline-none"
                    />
                    <p className="mt-1.5 text-[10px] text-charcoal-muted">
                      Operating days:{' '}
                      {operatingDays.length === 7
                        ? 'Every day'
                        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter((_, i) =>
                            operatingDays.includes(i + 1)
                          ).join(', ')}
                    </p>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle mb-1.5">
                      Delivery Slot {deliverySlots.length > 0 ? '*' : ''}
                    </label>
                    {deliverySlots.length > 0 ? (
                      <select
                        value={deliverySlot}
                        onChange={(e) => setDeliverySlot(e.target.value)}
                        className="h-12 w-full rounded-2xl border border-charcoal/15 bg-ivory px-4 text-sm text-charcoal focus:border-forest focus:outline-none"
                      >
                        {deliverySlots.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={deliverySlot}
                        onChange={(e) => setDeliverySlot(e.target.value)}
                        placeholder="Any preferred time (optional)"
                        className="h-12 w-full rounded-2xl border border-charcoal/15 bg-ivory px-4 text-sm text-charcoal focus:border-forest focus:outline-none"
                      />
                    )}
                    <p className="mt-1.5 text-[10px] text-charcoal-muted">
                      Your order will appear on the store's delivery route for this slot.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Customer & Address Details */}
            <div className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8 space-y-5">
              <h2 className="font-serif text-2xl font-medium text-charcoal">
                3. {fulfillmentMethod === 'home_delivery' ? 'Delivery & Contact Details' : 'Pickup Contact Details'}
              </h2>

              {/* Saved Addresses Quick Selector */}
              {fulfillmentMethod === 'home_delivery' && savedAddresses.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.15em] text-charcoal-subtle mb-2.5">
                    Saved Pune Addresses
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {savedAddresses.map((addr) => {
                      const active = selectedAddressId === addr.id;
                      return (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => {
                            setSelectedAddressId(addr.id);
                            setValue('customerName', addr.recipient_name);
                            setValue('customerPhone', addr.phone);
                            setValue('addressLine1', addr.address_line1);
                            setValue('addressLine2', addr.address_line2 ?? '');
                            setValue('landmark', addr.landmark ?? '');
                            setValue('city', addr.city);
                            setValue('state', addr.state);
                            setValue('pincode', addr.pincode);
                          }}
                          className={cn(
                            'rounded-2xl border p-3.5 text-left text-xs transition-all cursor-pointer',
                            active
                              ? 'border-forest bg-forest/6 ring-1 ring-forest'
                              : 'border-charcoal/15 bg-ivory hover:border-forest/40'
                          )}
                        >
                          <div className="flex items-center justify-between font-semibold text-charcoal">
                            <span>{addr.label}</span>
                            {addr.is_default && (
                              <span className="text-[10px] text-forest uppercase">Default</span>
                            )}
                          </div>
                          <p className="mt-1 text-charcoal-muted line-clamp-2">
                            {addr.address_line1}, {addr.city} - {addr.pincode}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Full Name"
                  error={errors.customerName?.message}
                  {...register('customerName')}
                />
                <Input
                  label="Phone Number"
                  type="tel"
                  error={errors.customerPhone?.message}
                  {...register('customerPhone')}
                />
              </div>

              <Input
                label="Email Address (Optional for order updates)"
                type="email"
                error={errors.customerEmail?.message}
                {...register('customerEmail')}
              />

              {fulfillmentMethod === 'home_delivery' ? (
                <>
                  <Input
                    label="Flat / House No., Building, Street Address"
                    error={errors.addressLine1?.message}
                    {...register('addressLine1')}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label="Area / Colony (Optional)"
                      error={errors.addressLine2?.message}
                      {...register('addressLine2')}
                    />
                    <Input
                      label="Nearby Landmark"
                      error={errors.landmark?.message}
                      {...register('landmark')}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Input label="City" {...register('city')} />
                    <Input label="State" {...register('state')} />
                    <Input
                      label="Pincode"
                      maxLength={6}
                      error={errors.pincode?.message}
                      {...register('pincode')}
                    />
                  </div>
                  {settings && settings.serviceable_pincodes.length > 0 && (
                    <p className="text-[11px] text-charcoal-muted">
                      We deliver to: {settings.serviceable_pincodes.join(', ')}. Shop pickup is
                      available for every pincode.
                    </p>
                  )}

                  {isAuthenticated && (
                    <label className="inline-flex items-center gap-2 text-xs text-charcoal cursor-pointer">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded accent-forest"
                        {...register('saveAddress')}
                      />
                      <span>Save this address to my account for future orders</span>
                    </label>
                  )}
                </>
              ) : (
                <div className="rounded-2xl border border-forest/20 bg-ivory p-4 flex items-start gap-3 text-xs text-charcoal">
                  <MapPin className="h-4 w-4 text-forest shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Pickup Location</p>
                    <p className="mt-0.5 text-charcoal-muted">
                      {settings?.business_name ?? 'Bajrang Bali Milk Suppliers'} —{' '}
                      {settings?.store_address ?? 'Pune, Maharashtra, India'}
                    </p>
                  </div>
                </div>
              )}

              <Textarea
                label="Order Notes / Delivery Instructions (Optional)"
                rows={3}
                {...register('orderNotes')}
              />
            </div>

            {/* Step 3: Payment Method */}
            <div className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8 space-y-4">
              <h2 className="font-serif text-2xl font-medium text-charcoal">4. Payment Method</h2>

              <div className="space-y-3">
                {fulfillmentMethod === 'home_delivery' && (
                  <label
                    className={cn(
                      'flex items-start gap-3.5 rounded-2xl border p-4 cursor-pointer transition-all',
                      paymentMethod === 'cod'
                        ? 'border-forest bg-forest/6 ring-1 ring-forest'
                        : 'border-charcoal/15 bg-ivory'
                    )}
                  >
                    <input
                      type="radio"
                      value="cod"
                      disabled={settings?.is_cod_enabled === false}
                      className="mt-1 accent-forest"
                      {...register('paymentMethod')}
                    />
                    <Banknote className="h-5 w-5 text-forest shrink-0 mt-0.5" />
                    <div>
                      <span className="block text-sm font-semibold text-charcoal">
                        Cash on Delivery (COD)
                      </span>
                      <span className="text-xs text-charcoal-muted">
                        Pay in cash or UPI upon doorstep delivery in Pune.
                      </span>
                    </div>
                  </label>
                )}

                {fulfillmentMethod === 'shop_pickup' && (
                  <label
                    className={cn(
                      'flex items-start gap-3.5 rounded-2xl border p-4 cursor-pointer transition-all',
                      paymentMethod === 'pay_at_pickup'
                        ? 'border-forest bg-forest/6 ring-1 ring-forest'
                        : 'border-charcoal/15 bg-ivory'
                    )}
                  >
                    <input
                      type="radio"
                      value="pay_at_pickup"
                      disabled={settings?.is_pay_at_pickup_enabled === false}
                      className="mt-1 accent-forest"
                      {...register('paymentMethod')}
                    />
                    <Store className="h-5 w-5 text-forest shrink-0 mt-0.5" />
                    <div>
                      <span className="block text-sm font-semibold text-charcoal">
                        Pay at Pickup Counter
                      </span>
                      <span className="text-xs text-charcoal-muted">
                        Pay directly at our Pune shop when collecting your reserved items.
                      </span>
                    </div>
                  </label>
                )}

                {/* Razorpay Online Gateway Option */}
                <label
                  className={cn(
                    'flex items-start gap-3.5 rounded-2xl border p-4 transition-all',
                    settings?.is_razorpay_enabled
                      ? 'cursor-pointer'
                      : 'opacity-60 cursor-not-allowed',
                    paymentMethod === 'razorpay'
                      ? 'border-forest bg-forest/6 ring-1 ring-forest'
                      : 'border-charcoal/15 bg-ivory'
                  )}
                >
                  <input
                    type="radio"
                    value="razorpay"
                    disabled={!settings?.is_razorpay_enabled}
                    className="mt-1 accent-forest"
                    {...register('paymentMethod')}
                  />
                  <CreditCard className="h-5 w-5 text-forest shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-charcoal">
                        Online Payment (Razorpay — UPI, Cards, Netbanking)
                      </span>
                      {!settings?.is_razorpay_enabled && (
                        <span className="rounded-full bg-stone-200 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-stone-700">
                          Awaiting Gateway Keys
                        </span>
                      )}
                    </div>
                    <span className="mt-0.5 block text-xs text-charcoal-muted">
                      {settings?.is_razorpay_enabled
                        ? 'Instant online payment verified server-side via Razorpay.'
                        : 'Activates once Razorpay credentials & verification Edge Functions are enabled in Admin Settings.'}
                    </span>
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* Right Order Summary */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 rounded-3xl border border-charcoal/12 bg-cream p-6 sm:p-8 shadow-2xs">
            <h2 className="font-serif text-2xl font-medium text-charcoal">Order Summary</h2>

            <div className="mt-5 max-h-80 overflow-y-auto divide-y divide-charcoal/8 pr-1">
              {items.map((item) => (
                <div key={item.variantId} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-charcoal truncate">
                      {item.product.name}
                    </p>
                    <p className="text-xs text-charcoal-muted">
                      {item.variant.label} × {item.quantity} ({formatInr(item.unitPriceInr)} each)
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-charcoal shrink-0">
                    {formatInr(item.lineTotalInr)}
                  </span>
                </div>
              ))}
            </div>

            <dl className="mt-5 border-t border-charcoal/10 pt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-charcoal-muted">Subtotal</dt>
                <dd className="font-semibold text-charcoal">{formatInr(subtotalInr)}</dd>
              </div>
              {taxPercent > 0 && (
                <div className="flex justify-between">
                  <dt className="text-charcoal-muted">Tax ({taxPercent}%)</dt>
                  <dd className="font-semibold text-charcoal">{formatInr(taxInr)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-charcoal-muted">
                  {fulfillmentMethod === 'home_delivery' ? 'Delivery Charge' : 'Shop Pickup'}
                </dt>
                <dd className="font-semibold text-charcoal">
                  {deliveryFee === 0 ? 'Free' : formatInr(deliveryFee)}
                </dd>
              </div>
            </dl>

            {(settings?.minimum_order_amount_inr ?? 0) > 0 &&
              subtotalInr < (settings?.minimum_order_amount_inr ?? 0) && (
                <div className="mt-4 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-[11px] font-semibold text-amber-900">
                  Minimum order is {formatInr(settings!.minimum_order_amount_inr)}. Add{' '}
                  {formatInr(settings!.minimum_order_amount_inr - subtotalInr)} more to place this order.
                </div>
              )}

            <div className="mt-4 border-t border-charcoal/12 pt-4 flex items-baseline justify-between">
              <span className="text-sm font-semibold text-charcoal">Final Total</span>
              <span className="font-serif text-3xl font-semibold text-forest">
                {formatInr(grandTotal)}
              </span>
            </div>

            <div className="mt-5 rounded-2xl bg-ivory p-3.5 flex items-start gap-2.5 text-[11px] text-charcoal-muted">
              <ShieldCheck className="h-4 w-4 text-forest shrink-0 mt-0.5" />
              <span>
                Prices, stock availability, and totals are verified atomically on the server when
                you place your order.
              </span>
            </div>

            <div className="mt-6">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                isLoading={isSubmitting}
                disabled={
                  hasInvalidItems ||
                  !isConfigured ||
                  ((settings?.minimum_order_amount_inr ?? 0) > 0 &&
                    subtotalInr < (settings?.minimum_order_amount_inr ?? 0))
                }
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
              >
                {isConfigured ? `Place Order · ${formatInr(grandTotal)}` : 'Connect Supabase to Place Order'}
              </Button>
            </div>
          </div>
        </form>
        )}
      </SectionContainer>
    </PageTransition>
  );
}
