import { Outlet } from 'react-router-dom';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { ScrollToTop } from './ScrollToTop';
import { CartDrawer } from '@/features/cart/CartDrawer';
import { SupabaseStatusNotice } from '@/components/common/SupabaseStatusNotice';

export function MainLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-ivory text-charcoal">
      <ScrollToTop />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[110] focus:rounded-full focus:bg-forest focus:px-5 focus:py-2.5 focus:text-xs focus:font-semibold focus:uppercase focus:tracking-wider focus:text-ivory"
      >
        Skip to main content
      </a>
      <SupabaseStatusNotice />
      <Navbar />
      <CartDrawer />
      <main id="main-content" className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
