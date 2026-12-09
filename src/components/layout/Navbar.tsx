import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  ChevronDown,
  LayoutDashboard,
  Menu,
  PackageSearch,
  ShoppingBag,
  User,
  X,
} from 'lucide-react';
import { useScrolled } from '@/hooks/useScrolled';
import { useStoreCategories } from '@/hooks/useCatalog';
import { useAuth } from '@/features/auth/AuthContext';
import { useCart } from '@/features/cart/CartContext';
import { cn } from '@/lib/utils';
import { EDITORIAL_EASE } from '@/components/animations/MotionPrimitives';

const NAV_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Shop Dairy', to: '/products', hasDropdown: true },
  { label: 'Track Order', to: '/track-order' },
  { label: 'Our Story', to: '/about' },
  { label: 'Contact', to: '/contact' },
];

export function Navbar() {
  const isScrolled = useScrolled(24);
  const location = useLocation();
  const { data: categories = [] } = useStoreCategories(false);
  const { isAuthenticated, isAdmin, profile } = useAuth();
  const { totalItemsCount, openDrawer } = useCart();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
    setDropdownOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const openDropdown = () => {
    if (dropdownTimeoutRef.current) window.clearTimeout(dropdownTimeoutRef.current);
    setDropdownOpen(true);
  };

  const closeDropdownWithDelay = () => {
    dropdownTimeoutRef.current = window.setTimeout(() => setDropdownOpen(false), 130);
  };

  const isActiveRoute = (to: string) => {
    if (to === '/') return location.pathname === '/';
    return location.pathname.startsWith(to);
  };

  return (
    <>
      <header
        className={cn(
          'sticky top-0 left-0 right-0 z-50 transition-all duration-400',
          isScrolled
            ? 'bg-ivory/95 backdrop-blur-xl border-b border-charcoal/10 py-3 shadow-[0_10px_34px_-22px_rgba(23,61,50,0.35)]'
            : 'bg-ivory/80 backdrop-blur-md border-b border-charcoal/6 py-4'
        )}
      >
        <div className="mx-auto flex max-w-[1380px] items-center justify-between px-5 sm:px-8 lg:px-12">
          {/* Brand Identity */}
          <Link
            to="/"
            className="group flex items-center gap-3 focus:outline-none"
            aria-label="Bajrang Bali Milk Suppliers — Home"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest text-ivory border border-gold/35 transition-transform duration-300 group-hover:scale-[1.03]">
              <span className="font-serif text-lg font-semibold tracking-tight text-gold-light">
                BB
              </span>
            </div>
            <div className="leading-none">
              <span className="block font-serif text-lg sm:text-[1.3rem] font-semibold tracking-tight text-charcoal">
                Bajrang Bali
              </span>
              <span className="mt-0.5 block text-[9px] sm:text-[10px] font-medium uppercase tracking-[0.22em] text-forest">
                Milk Suppliers · Pune
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1" aria-label="Primary Navigation">
            {NAV_LINKS.map((item) => {
              const active = isActiveRoute(item.to);

              if (item.hasDropdown) {
                return (
                  <div
                    key={item.to}
                    className="relative"
                    onMouseEnter={openDropdown}
                    onMouseLeave={closeDropdownWithDelay}
                  >
                    <Link
                      to={item.to}
                      onFocus={openDropdown}
                      aria-expanded={dropdownOpen}
                      className={cn(
                        'relative inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium uppercase tracking-[0.15em] transition-colors',
                        active ? 'text-forest' : 'text-charcoal/80 hover:text-forest'
                      )}
                    >
                      <span>{item.label}</span>
                      <ChevronDown
                        className={cn(
                          'h-3.5 w-3.5 transition-transform duration-300',
                          dropdownOpen && 'rotate-180 text-gold-deep'
                        )}
                        aria-hidden="true"
                      />
                      {active && (
                        <motion.span
                          layoutId="navbar-active-indicator"
                          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          className="absolute bottom-0.5 left-4 right-4 h-[1.5px] bg-forest"
                        />
                      )}
                    </Link>

                    <AnimatePresence>
                      {dropdownOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 8, scale: 0.98 }}
                          transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                          className="absolute left-1/2 top-full mt-2.5 w-[520px] -translate-x-1/2 rounded-3xl border border-charcoal/12 bg-cream p-5 shadow-[0_28px_60px_-24px_rgba(23,61,50,0.3)]"
                        >
                          <div className="mb-3 flex items-center justify-between border-b border-charcoal/10 pb-3 px-1">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-charcoal-subtle">
                              Shop by Dairy Category
                            </span>
                            <Link
                              to="/products"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-forest hover:text-gold-deep transition-colors"
                            >
                              <span>View All Products</span>
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            {categories.map((category, idx) => (
                              <Link
                                key={category.id}
                                to={`/products?category=${category.slug}`}
                                className="group/cat rounded-2xl border border-transparent bg-ivory/70 p-3.5 transition-all hover:border-forest/20 hover:bg-ivory"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-semibold tracking-[0.2em] text-gold-deep">
                                    0{idx + 1}
                                  </span>
                                  <ArrowUpRight className="h-3.5 w-3.5 text-charcoal-subtle transition-transform duration-300 group-hover/cat:translate-x-0.5 group-hover/cat:-translate-y-0.5 group-hover/cat:text-forest" />
                                </div>
                                <p className="mt-1 font-serif text-lg font-medium text-charcoal group-hover/cat:text-forest">
                                  {category.name}
                                </p>
                                {category.subtitle && (
                                  <p className="mt-0.5 text-xs text-charcoal-muted line-clamp-1">
                                    {category.subtitle}
                                  </p>
                                )}
                              </Link>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              }

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={cn(
                    'relative px-4 py-2 text-xs font-medium uppercase tracking-[0.15em] transition-colors',
                    active ? 'text-forest' : 'text-charcoal/80 hover:text-forest'
                  )}
                >
                  <span>{item.label}</span>
                  {active && (
                    <motion.span
                      layoutId="navbar-active-indicator"
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                      className="absolute bottom-0.5 left-4 right-4 h-[1.5px] bg-forest"
                    />
                  )}
                </NavLink>
              );
            })}
          </nav>

          {/* Right E-Commerce Actions */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            {isAdmin && (
              <Link
                to="/admin"
                className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-gold/60 bg-gold/15 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-forest-deep hover:bg-gold transition-colors"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                <span>Admin</span>
              </Link>
            )}

            <Link
              to={isAuthenticated ? '/account' : '/login'}
              aria-label={isAuthenticated ? 'My Customer Dashboard' : 'Customer Sign In'}
              className={cn(
                'inline-flex h-10 items-center gap-2 rounded-full border px-3 sm:px-3.5 text-xs font-medium transition-colors',
                location.pathname.startsWith('/account') || location.pathname === '/login'
                  ? 'border-forest bg-forest text-ivory'
                  : 'border-charcoal/15 bg-cream/90 text-charcoal hover:border-forest hover:text-forest'
              )}
            >
              <User className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline max-w-[100px] truncate">
                {isAuthenticated
                  ? profile?.full_name?.split(' ')[0] || 'Account'
                  : 'Sign In'}
              </span>
            </Link>

            <button
              type="button"
              onClick={openDrawer}
              aria-label={`Open shopping cart (${totalItemsCount} items)`}
              className="relative inline-flex h-10 items-center gap-2 rounded-full bg-forest px-3.5 sm:px-4 text-xs font-semibold uppercase tracking-[0.12em] text-ivory hover:bg-forest-soft transition-colors cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Cart</span>
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-bold text-forest-deep">
                {totalItemsCount}
              </span>
            </button>

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex lg:hidden h-10 w-10 items-center justify-center rounded-full border border-charcoal/15 bg-cream text-charcoal hover:border-forest transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 z-40 bg-charcoal/45 backdrop-blur-xs lg:hidden"
              aria-hidden="true"
            />

            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: '0%' }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.38, ease: EDITORIAL_EASE }}
              aria-label="Mobile Navigation Drawer"
              className="fixed top-0 right-0 bottom-0 z-50 flex w-full max-w-sm flex-col justify-between bg-ivory px-6 pt-20 pb-8 shadow-2xl lg:hidden overflow-y-auto"
            >
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-charcoal/10">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.24em] text-charcoal-subtle">
                    Storefront Menu
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-full p-1.5 text-charcoal hover:bg-cream"
                    aria-label="Close menu"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <nav className="mt-2 flex flex-col divide-y divide-charcoal/10">
                  {NAV_LINKS.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={cn(
                        'flex items-center justify-between py-3.5 font-serif text-2xl font-medium transition-colors',
                        isActiveRoute(item.to) ? 'text-forest' : 'text-charcoal hover:text-forest'
                      )}
                    >
                      <span>{item.label}</span>
                      <ArrowUpRight className="h-4 w-4 text-gold-deep" />
                    </Link>
                  ))}
                </nav>

                {categories.length > 0 && (
                  <div className="mt-7">
                    <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.24em] text-charcoal-subtle">
                      Categories
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {categories.map((category) => (
                        <Link
                          key={category.id}
                          to={`/products?category=${category.slug}`}
                          className="flex items-center justify-between rounded-2xl border border-charcoal/10 bg-cream px-4 py-3 text-xs font-medium text-charcoal hover:border-forest"
                        >
                          <span>{category.name}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-forest" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-8 space-y-2.5 border-t border-charcoal/10 pt-6">
                {isAuthenticated ? (
                  <div className="grid grid-cols-1 gap-2">
                    <Link
                      to="/account"
                      className="rounded-full bg-forest py-3 text-center text-xs font-semibold uppercase tracking-[0.14em] text-ivory"
                    >
                      My Account Dashboard
                    </Link>
                    {isAdmin && (
                      <Link
                        to="/admin"
                        className="rounded-full bg-gold py-3 text-center text-xs font-semibold uppercase tracking-[0.14em] text-forest-deep"
                      >
                        Open Admin Console
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <Link
                      to="/login"
                      className="flex-1 rounded-full border border-charcoal/20 py-3 text-center text-xs font-medium uppercase tracking-[0.14em] text-charcoal hover:border-forest"
                    >
                      Sign In
                    </Link>
                    <Link
                      to="/signup"
                      className="flex-1 rounded-full bg-forest py-3 text-center text-xs font-medium uppercase tracking-[0.14em] text-ivory"
                    >
                      Register
                    </Link>
                  </div>
                )}

                <Link
                  to="/cart"
                  className="flex items-center justify-center gap-2 rounded-full border border-forest/25 bg-cream py-3 text-xs font-semibold uppercase tracking-[0.14em] text-forest"
                >
                  <PackageSearch className="h-4 w-4" />
                  <span>View Full Cart ({totalItemsCount})</span>
                </Link>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
