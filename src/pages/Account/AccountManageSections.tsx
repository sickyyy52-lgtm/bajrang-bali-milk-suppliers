import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Edit3,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  RotateCcw,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { useCart } from '@/features/cart/CartContext';
import { useStoreProducts } from '@/hooks/useCatalog';
import {
  deleteCustomerAddress,
  fetchCustomerAddresses,
  fetchCustomerOrders,
  upsertCustomerAddress,
} from '@/services/orderService';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/forms/Input';
import { formatInr } from '@/lib/formatters';
import type { CustomerAddress, StoreProduct, StoreVariant } from '@/types/database';

/* A. My Profile (/account/profile) */
const profileSchema = z.object({
  fullName: z.string().min(2, 'Please enter your full name'),
  phone: z.string().regex(/^[0-9+\-\s]{10,15}$/, 'Please enter a valid 10-digit mobile number'),
});
type ProfileValues = z.infer<typeof profileSchema>;

export function AccountProfilePage() {
  const { profile, user, updateCustomerProfile } = useAuth();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    values: {
      fullName: profile?.full_name ?? '',
      phone: profile?.phone ?? '',
    },
  });

  const onSubmit = async (values: ProfileValues) => {
    try {
      await updateCustomerProfile(values);
      toast.success('Profile updated successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update profile.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">My Profile</h1>
        <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
          Manage your personal contact information synchronized with your customer account.
        </p>
      </div>

      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8 max-w-2xl">
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
          <Input
            label="Full Name"
            error={errors.fullName?.message}
            {...register('fullName')}
          />
          <Input
            label="Email Address (Verified Account Identity)"
            value={profile?.email ?? user?.email ?? ''}
            disabled
            helperText="Account email is linked to your authentication credentials."
          />
          <Input
            label="Mobile Number"
            type="tel"
            error={errors.phone?.message}
            {...register('phone')}
          />
          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              leftIcon={<Check className="h-4 w-4" />}
            >
              Save Profile Changes
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* D. Saved Addresses (/account/addresses) */
const addressSchema = z.object({
  label: z.string().min(1, 'Label required (e.g. Home, Office)'),
  recipient_name: z.string().min(2, 'Recipient name required'),
  phone: z.string().regex(/^[0-9+\-\s]{10,15}$/, 'Valid 10-digit phone required'),
  address_line1: z.string().min(5, 'Street / building address required'),
  address_line2: z.string().optional(),
  landmark: z.string().optional(),
  city: z.string().min(2),
  state: z.string().min(2),
  pincode: z.string().regex(/^[1-9][0-9]{5}$/, 'Valid 6-digit pincode required'),
  is_default: z.boolean(),
});
type AddressFormValues = z.infer<typeof addressSchema>;

export function AccountAddressesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [editingAddress, setEditingAddress] = useState<CustomerAddress | null>(null);
  const [showForm, setShowForm] = useState(false);

  const { data: addresses = [] } = useQuery({
    queryKey: ['customer-addresses', user?.id],
    queryFn: () => fetchCustomerAddresses(user!.id),
    enabled: Boolean(user?.id),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AddressFormValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      label: 'Home',
      recipient_name: '',
      phone: '',
      address_line1: '',
      address_line2: '',
      landmark: '',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '',
      is_default: false,
    },
  });

  const openNew = () => {
    setEditingAddress(null);
    reset({
      label: 'Home',
      recipient_name: '',
      phone: '',
      address_line1: '',
      address_line2: '',
      landmark: '',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '',
      is_default: addresses.length === 0,
    });
    setShowForm(true);
  };

  const openEdit = (addr: CustomerAddress) => {
    setEditingAddress(addr);
    reset({
      label: addr.label,
      recipient_name: addr.recipient_name,
      phone: addr.phone,
      address_line1: addr.address_line1,
      address_line2: addr.address_line2 ?? '',
      landmark: addr.landmark ?? '',
      city: addr.city,
      state: addr.state,
      pincode: addr.pincode,
      is_default: addr.is_default,
    });
    setShowForm(true);
  };

  const onSubmit = async (values: AddressFormValues) => {
    if (!user) return;
    try {
      await upsertCustomerAddress(user.id, {
        id: editingAddress?.id,
        ...values,
      });
      await queryClient.invalidateQueries({ queryKey: ['customer-addresses', user.id] });
      toast.success(editingAddress ? 'Address updated.' : 'Address added.');
      setShowForm(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save address.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    try {
      await deleteCustomerAddress(user.id, id);
      await queryClient.invalidateQueries({ queryKey: ['customer-addresses', user.id] });
      toast.success('Address removed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete address.');
    }
  };

  const handleSetDefault = async (addr: CustomerAddress) => {
    if (!user) return;
    try {
      await upsertCustomerAddress(user.id, {
        ...addr,
        is_default: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['customer-addresses', user.id] });
      toast.success(`${addr.label} set as default delivery address.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update default address.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Saved Addresses
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Manage Pune delivery addresses for rapid checkout.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={openNew}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
        >
          Add Address
        </Button>
      </div>

      {showForm && (
        <div className="rounded-3xl border border-forest/25 bg-cream p-6 sm:p-8">
          <h2 className="font-serif text-2xl font-medium text-charcoal mb-5">
            {editingAddress ? 'Edit Address' : 'New Delivery Address'}
          </h2>
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="Label (Home, Office)" error={errors.label?.message} {...register('label')} />
              <Input
                label="Recipient Name"
                error={errors.recipient_name?.message}
                {...register('recipient_name')}
              />
              <Input label="Phone Number" error={errors.phone?.message} {...register('phone')} />
            </div>

            <Input
              label="Flat / House No., Building, Street"
              error={errors.address_line1?.message}
              {...register('address_line1')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Area / Locality (Optional)" {...register('address_line2')} />
              <Input label="Landmark (Optional)" {...register('landmark')} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="City" error={errors.city?.message} {...register('city')} />
              <Input label="State" error={errors.state?.message} {...register('state')} />
              <Input
                label="Pincode"
                maxLength={6}
                error={errors.pincode?.message}
                {...register('pincode')}
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-charcoal cursor-pointer">
              <input type="checkbox" className="h-4 w-4 accent-forest" {...register('is_default')} />
              <span>Set as default delivery address</span>
            </label>

            <div className="flex gap-3 pt-2">
              <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting}>
                Save Address
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowForm(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      {addresses.length === 0 ? (
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-10 text-center">
          <MapPin className="mx-auto h-8 w-8 text-charcoal-subtle" />
          <p className="mt-3 font-serif text-2xl text-charcoal">No saved addresses yet</p>
          <p className="mt-1 text-xs text-charcoal-muted">
            Add your Pune home or kitchen address to speed up future checkouts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              className="rounded-3xl border border-charcoal/10 bg-cream p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif text-xl font-medium text-charcoal">{addr.label}</span>
                  {addr.is_default ? (
                    <span className="rounded-full bg-forest px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ivory">
                      Default
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSetDefault(addr)}
                      className="text-xs font-semibold text-forest hover:underline cursor-pointer"
                    >
                      Make Default
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs font-semibold text-charcoal">
                  {addr.recipient_name} · {addr.phone}
                </p>
                <p className="mt-1 text-xs text-charcoal-muted leading-relaxed">
                  {addr.address_line1}
                  {addr.address_line2 ? `, ${addr.address_line2}` : ''}
                  {addr.landmark ? ` (Landmark: ${addr.landmark})` : ''}
                  <br />
                  {addr.city}, {addr.state} - {addr.pincode}
                </p>
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-charcoal/8 text-xs">
                <button
                  type="button"
                  onClick={() => openEdit(addr)}
                  className="inline-flex items-center gap-1 font-semibold text-forest hover:underline cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(addr.id)}
                  className="inline-flex items-center gap-1 font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* E. Reorder (/account/reorder) — Verifies live price & stock before adding to cart */
export function AccountReorderPage() {
  const { user } = useAuth();
  const { data: orders = [] } = useQuery({
    queryKey: ['customer-orders', user?.id],
    queryFn: () => fetchCustomerOrders(user!.id),
    enabled: Boolean(user?.id),
  });
  const { data: products = [] } = useStoreProducts(false);
  const { addToCart } = useCart();

  const previouslyPurchased = useMemo(() => {
    const variantLookup = new Map<string, { product: StoreProduct; variant: StoreVariant }>();
    for (const p of products) {
      for (const v of p.variants) {
        variantLookup.set(v.id, { product: p, variant: v });
      }
    }

    const seen = new Map<
      string,
      {
        variantId: string;
        productName: string;
        variantLabel: string;
        lastOrderedPrice: number;
        liveProduct: StoreProduct | null;
        liveVariant: StoreVariant | null;
      }
    >();

    for (const order of orders) {
      for (const item of order.items) {
        if (!item.variant_id || seen.has(item.variant_id)) continue;
        const live = variantLookup.get(item.variant_id);
        seen.set(item.variant_id, {
          variantId: item.variant_id,
          productName: item.product_name,
          variantLabel: item.variant_label,
          lastOrderedPrice: item.unit_price_inr,
          liveProduct: live?.product ?? null,
          liveVariant: live?.variant ?? null,
        });
      }
    }

    return Array.from(seen.values());
  }, [orders, products]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
          Quick Reorder
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
          Add previously purchased dairy items back to your cart with automatic live price and stock
          verification.
        </p>
      </div>

      {previouslyPurchased.length === 0 ? (
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-10 text-center">
          <RotateCcw className="mx-auto h-8 w-8 text-charcoal-subtle" />
          <p className="mt-3 font-serif text-2xl text-charcoal">No past items to reorder yet</p>
          <div className="mt-5">
            <Button to="/products" variant="primary" size="sm">
              Explore Products
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {previouslyPurchased.map((entry) => {
            const liveVar = entry.liveVariant;
            const liveProd = entry.liveProduct;
            const available =
              Boolean(liveProd?.is_active) &&
              Boolean(liveVar?.is_active) &&
              liveVar?.price_inr !== null &&
              (liveVar?.stock_quantity ?? 0) > 0;

            const priceChanged =
              liveVar?.price_inr !== null &&
              liveVar?.price_inr !== undefined &&
              liveVar.price_inr !== entry.lastOrderedPrice;

            return (
              <div
                key={entry.variantId}
                className="rounded-3xl border border-charcoal/10 bg-cream p-5 flex items-center justify-between gap-4"
              >
                <div>
                  <h3 className="font-serif text-xl font-medium text-charcoal">
                    {entry.productName}
                  </h3>
                  <p className="text-xs text-charcoal-muted">{entry.variantLabel}</p>
                  <div className="mt-2 text-xs">
                    {liveVar ? (
                      <>
                        <span className="font-semibold text-forest">
                          Current: {formatInr(liveVar.price_inr)}
                        </span>
                        {priceChanged && (
                          <span className="ml-2 text-charcoal-subtle">
                            (Last paid: {formatInr(entry.lastOrderedPrice)})
                          </span>
                        )}
                        <span className="block text-[11px] text-charcoal-subtle mt-0.5">
                          {liveVar.stock_quantity > 0
                            ? `${liveVar.stock_quantity} in stock`
                            : 'Currently out of stock'}
                        </span>
                      </>
                    ) : (
                      <span className="text-rose-700">No longer in catalogue</span>
                    )}
                  </div>
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  disabled={!available}
                  leftIcon={<ShoppingBag className="h-3.5 w-3.5" />}
                  onClick={() => {
                    if (liveProd && liveVar) {
                      void addToCart(liveProd, liveVar, 1);
                    }
                  }}
                >
                  {available ? 'Reorder' : 'Unavailable'}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* F. Account Settings (/account/settings) */
const passwordChangeSchema = z
  .object({
    newPassword: z.string().min(8, 'New password must be at least 8 characters'),
    confirmPassword: z.string().min(8, 'Please confirm your password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });
type PasswordChangeValues = z.infer<typeof passwordChangeSchema>;

export function AccountSettingsPage() {
  const navigate = useNavigate();
  const { updateUserPassword, signOut } = useAuth();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PasswordChangeValues>({
    resolver: zodResolver(passwordChangeSchema),
  });

  const onUpdatePassword = async (values: PasswordChangeValues) => {
    try {
      await updateUserPassword(values.newPassword);
      toast.success('Password updated successfully.');
      reset();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update password.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
          Account Settings
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
          Manage your password security and active session.
        </p>
      </div>

      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8 max-w-xl space-y-5">
        <h2 className="font-serif text-2xl font-medium text-charcoal">Change Password</h2>
        <form onSubmit={handleSubmit(onUpdatePassword)} noValidate className="space-y-4">
          <Input
            label="New Password"
            type="password"
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />
          <Input
            label="Confirm New Password"
            type="password"
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            leftIcon={<KeyRound className="h-3.5 w-3.5" />}
          >
            Update Password
          </Button>
        </form>
      </div>

      <div className="rounded-3xl border border-rose-200/80 bg-cream p-6 sm:p-8 max-w-xl flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-serif text-xl font-medium text-charcoal">Sign Out of Session</h3>
          <p className="text-xs text-charcoal-muted">
            Safely end your session on this browser. Your cart items remain saved to your account.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<LogOut className="h-3.5 w-3.5" />}
          onClick={async () => {
            await signOut();
            toast.success('Signed out.');
            navigate('/', { replace: true });
          }}
        >
          Sign Out
        </Button>
      </div>
    </div>
  );
}
