import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { SectionContainer } from '@/components/common/SectionContainer';
import { cn } from '@/lib/utils';

const ACCOUNT_NAV = [
  { to: '/account', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/account/orders', label: 'My Orders', icon: Package, end: false },
  { to: '/account/statement', label: 'My Statement', icon: Receipt, end: false },
  { to: '/account/reorder', label: 'Quick Reorder', icon: RotateCcw, end: false },
  { to: '/account/addresses', label: 'Saved Addresses', icon: MapPin, end: false },
  { to: '/account/profile', label: 'My Profile', icon: User, end: false },
  { to: '/account/settings', label: 'Account Settings', icon: Settings, end: false },
];

export function CustomerDashboardLayout() {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await signOut();
      toast.success('Signed out of your account.');
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  };

  return (
    <SectionContainer tone="ivory" spacing="md" className="pt-8 sm:pt-12 pb-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Application Sidebar */}
        <aside className="lg:col-span-3 lg:sticky lg:top-24 rounded-3xl border border-charcoal/10 bg-cream p-5 shadow-2xs">
          <div className="border-b border-charcoal/10 pb-4 mb-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-deep">
              Customer Portal
            </p>
            <h2 className="mt-1 font-serif text-2xl font-medium text-charcoal truncate">
              {profile?.full_name || 'Customer Account'}
            </h2>
            <p className="text-xs text-charcoal-muted truncate">
              {profile?.email || user?.email}
            </p>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0 no-scrollbar">
            {ACCOUNT_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'flex shrink-0 items-center gap-3 rounded-2xl px-3.5 py-2.5 text-xs font-semibold transition-colors',
                      isActive
                        ? 'bg-forest text-ivory'
                        : 'text-charcoal-muted hover:bg-ivory hover:text-charcoal'
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="mt-5 pt-4 border-t border-charcoal/10 flex flex-col gap-2">
            <NavLink
              to="/products"
              className="flex items-center justify-center gap-2 rounded-2xl border border-forest/20 bg-ivory py-2.5 text-xs font-semibold text-forest hover:bg-forest hover:text-ivory transition-colors"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Shop Dairy</span>
            </NavLink>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex items-center justify-center gap-2 rounded-2xl py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Content Panel */}
        <div className="lg:col-span-9 min-w-0">
          <Outlet />
        </div>
      </div>
    </SectionContainer>
  );
}
