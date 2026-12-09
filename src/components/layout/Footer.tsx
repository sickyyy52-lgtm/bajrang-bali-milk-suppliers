import { Link } from 'react-router-dom';
import { MapPin, MessageCircle, ShieldCheck, Store, Truck } from 'lucide-react';
import { useBusinessSettings, useStoreProducts } from '@/hooks/useCatalog';
import { buildWhatsAppUrl } from '@/lib/utils';

export function Footer() {
  const currentYear = new Date().getFullYear();
  const { data: products = [] } = useStoreProducts(false);
  const { data: settings } = useBusinessSettings();

  return (
    <footer className="bg-forest-deep text-ivory border-t border-ivory/10">
      <div className="mx-auto max-w-[1380px] px-5 sm:px-8 lg:px-12 pt-16 sm:pt-20 pb-10">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 pb-14 border-b border-ivory/12">
          {/* Brand Column */}
          <div className="lg:col-span-4 space-y-6">
            <Link to="/" className="inline-flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-forest border border-gold/40">
                <span className="font-serif text-xl font-semibold text-gold-light">BB</span>
              </div>
              <div>
                <span className="block font-serif text-2xl font-medium text-ivory leading-none">
                  Bajrang Bali
                </span>
                <span className="mt-1 block text-[10px] uppercase tracking-[0.24em] text-gold-light">
                  Milk Suppliers · Pune
                </span>
              </div>
            </Link>

            <p className="max-w-sm text-sm leading-relaxed text-ivory/72">
              Order fresh Gir Cow and Buffalo milks, clarified ghees, cultured curd, buttermilk,
              malai paneer, and khoya directly online for Pune home delivery or shop pickup.
            </p>

            <div className="space-y-2.5 pt-1 text-xs text-ivory/80">
              <div className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4 text-gold shrink-0" aria-hidden="true" />
                <span>{settings?.store_address || 'Pune, Maharashtra, India'}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Truck className="h-4 w-4 text-gold shrink-0" aria-hidden="true" />
                <span>Scheduled Pune Home Delivery & Shop Pickup</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Store className="h-4 w-4 text-gold shrink-0" aria-hidden="true" />
                <span>Direct Online Checkout, Order Tracking & Account History</span>
              </div>
            </div>
          </div>

          {/* Dairy Collection Links */}
          <div className="sm:col-span-6 lg:col-span-4">
            <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
              Shop Dairy Products
            </h3>
            <ul className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-4">
              {products.slice(0, 8).map((product) => (
                <li key={product.id}>
                  <Link
                    to={`/products/${product.slug}`}
                    className="text-sm text-ivory/75 hover:text-gold-light transition-colors"
                  >
                    {product.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Customer Account & Support */}
          <div className="sm:col-span-6 lg:col-span-4 grid grid-cols-1 sm:grid-cols-2 gap-8">
            <div>
              <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
                Customer Portal
              </h3>
              <ul className="mt-5 space-y-3 text-sm text-ivory/75">
                <li>
                  <Link to="/products" className="hover:text-gold-light transition-colors">
                    Full Catalogue
                  </Link>
                </li>
                <li>
                  <Link to="/cart" className="hover:text-gold-light transition-colors">
                    Shopping Cart
                  </Link>
                </li>
                <li>
                  <Link to="/checkout" className="hover:text-gold-light transition-colors">
                    Checkout
                  </Link>
                </li>
                <li>
                  <Link to="/track-order" className="hover:text-gold-light transition-colors">
                    Track Order
                  </Link>
                </li>
                <li>
                  <Link to="/account" className="hover:text-gold-light transition-colors">
                    My Account
                  </Link>
                </li>
                <li>
                  <Link to="/admin/login" className="inline-flex items-center gap-1.5 text-ivory/55 hover:text-gold-light transition-colors">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Admin Console</span>
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
                Support & Enquiries
              </h3>
              <p className="mt-5 text-xs leading-relaxed text-ivory/70">
                Need help with bulk B2B supply, recurring household schedules, or existing orders?
                Visit our contact desk or reach support.
              </p>
              <div className="mt-5 flex flex-col gap-2.5">
                <Link
                  to="/contact"
                  className="inline-flex items-center justify-center rounded-full bg-ivory/10 px-4 py-2.5 text-xs font-medium text-ivory hover:bg-ivory/20 transition-colors"
                >
                  Contact Support Desk
                </Link>
                <a
                  href={buildWhatsAppUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-ivory/18 px-4 py-2 text-[11px] text-ivory/75 hover:border-gold/50 hover:text-gold-light transition-colors"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Enquiry: {settings?.support_phone || '+91 95953 87878'}</span>
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-ivory/50">
          <p>
            © {currentYear} {settings?.business_name || 'Bajrang Bali Milk Suppliers'}, Pune,
            Maharashtra. All rights reserved.
          </p>
          <p>Online Ordering · Home Delivery · Shop Pickup</p>
        </div>
      </div>
    </footer>
  );
}
