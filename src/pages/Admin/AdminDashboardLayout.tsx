import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpenCheck,
  Boxes,
  CalendarDays,
  ExternalLink,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingBag,
  Tags,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { SupabaseStatusNotice } from '@/components/common/SupabaseStatusNotice';
import { cn } from '@/lib/utils';
import { AdminOrderAlerts } from '@/components/admin/AdminOrderAlerts';

const ADMIN_NAV_ITEMS = [
  { to: '/admin', label: '1. Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/products', label: '2. Products', icon: Package, end: false },
  { to: '/admin/categories', label: '3. Categories', icon: FolderTree, end: false },
  { to: '/admin/variants', label: '4. Variants & Pricing', icon: Tags, end: false },
  { to: '/admin/orders', label: '5. Orders', icon: ShoppingBag, end: false },
  { to: '/admin/customers', label: '6. Customers', icon: Users, end: false },
  { to: '/admin/deliveries', label: '7. Delivery Calendar', icon: CalendarDays, end: false },
  { to: '/admin/ledger', label: '8. Customer Ledger', icon: BookOpenCheck, end: false },
  { to: '/admin/inventory', label: '9. Inventory', icon: Boxes, end: false },
  { to: '/admin/reports', label: '10. Sales & Reports', icon: BarChart3, end: false },
  { to: '/admin/settings', label: '11. Business Settings', icon: Settings, end: false },
];

export function AdminDashboardLayout() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await signOut();
    toast.success('Signed out of Administration Console.');
    navigate('/admin/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-ivory flex flex-col">
      <SupabaseStatusNotice />

      {/* Mobile Topbar */}
      <header className="lg:hidden sticky top-0 z-40 flex items-center justify-between border-b border-charcoal/10 bg-forest-deep px-4 py-3 text-ivory">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-forest border border-gold/40 text-xs font-serif font-bold text-gold-light">
            BB
          </div>
          <span className="font-serif text-lg font-medium">Admin Console</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((p) => !p)}
          aria-label="Toggle admin sidebar"
          className="rounded-lg p-2 text-ivory hover:bg-ivory/10 cursor-pointer"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      <div className="flex-1 flex">
        {/* Sidebar */}
        <aside
          className={cn(
            'fixed inset-y-0 left-0 z-50 w-68 bg-forest-deep text-ivory flex flex-col justify-between p-5 transition-transform duration-300 lg:static lg:translate-x-0 shrink-0',
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          )}
        >
          <div>
            <div className="flex items-center justify-between border-b border-ivory/12 pb-5 mb-5">
              <Link to="/admin" className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest border border-gold/40">
                  <span className="font-serif text-lg font-semibold text-gold-light">BB</span>
                </div>
                <div>
                  <span className="block font-serif text-lg font-medium leading-none text-ivory">
                    Bajrang Bali
                  </span>
                  <span className="mt-1 block text-[10px] uppercase tracking-[0.2em] text-gold-light">
                    Admin Console
                  </span>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="lg:hidden rounded-lg p-1 text-ivory/70 hover:text-ivory"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="space-y-1">
              {ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-medium transition-colors',
                        isActive
                          ? 'bg-gold text-forest-deep font-semibold'
                          : 'text-ivory/78 hover:bg-ivory/8 hover:text-ivory'
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-ivory/12 pt-4 space-y-2.5">
            <div className="px-2">
              <p className="text-xs font-semibold text-ivory truncate">
                {profile?.full_name || 'Store Administrator'}
              </p>
              <p className="text-[11px] text-ivory/60 truncate">{profile?.email}</p>
            </div>

            <Link
              to="/"
              className="flex items-center justify-center gap-2 rounded-xl border border-ivory/20 py-2 text-xs font-medium text-ivory hover:bg-ivory/10 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>View Storefront</span>
            </Link>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-rose-950/60 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-900/80 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 p-5 sm:p-8 lg:p-10 overflow-x-hidden">
          <div className="mx-auto max-w-[1280px]">
            <AdminOrderAlerts />
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
