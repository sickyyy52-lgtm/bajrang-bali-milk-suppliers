import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'sonner';
import { ErrorBoundary } from '@/components/common/ErrorStates';
import { PageLoader } from '@/components/common/LoadingStates';
import { AuthProvider } from '@/features/auth/AuthContext';
import { RequireAdminAuth, RequireCustomerAuth } from '@/features/auth/ProtectedRoutes';
import { CartProvider } from '@/features/cart/CartContext';

const MainLayout = lazy(() =>
  import('@/components/layout/MainLayout').then((m) => ({ default: m.MainLayout }))
);
const HomePage = lazy(() => import('@/pages/Home/HomePage').then((m) => ({ default: m.HomePage })));
const ProductsPage = lazy(() =>
  import('@/pages/Products/ProductsPage').then((m) => ({ default: m.ProductsPage }))
);
const ProductDetailPage = lazy(() =>
  import('@/pages/Products/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
);
const CartPage = lazy(() => import('@/pages/Cart/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() =>
  import('@/pages/Checkout/CheckoutPage').then((m) => ({ default: m.CheckoutPage }))
);
const OrderConfirmationPage = lazy(() =>
  import('@/pages/Checkout/OrderConfirmationPage').then((m) => ({
    default: m.OrderConfirmationPage,
  }))
);
const TrackOrderPage = lazy(() =>
  import('@/pages/Checkout/TrackOrderPage').then((m) => ({ default: m.TrackOrderPage }))
);
const AboutPage = lazy(() => import('@/pages/About/AboutPage').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() =>
  import('@/pages/Contact/ContactPage').then((m) => ({ default: m.ContactPage }))
);
const LoginPage = lazy(() => import('@/pages/Auth/AuthPages').then((m) => ({ default: m.LoginPage })));
const SignupPage = lazy(() => import('@/pages/Auth/AuthPages').then((m) => ({ default: m.SignupPage })));
const ForgotPasswordPage = lazy(() =>
  import('@/pages/Auth/AuthPages').then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import('@/pages/Auth/AuthPages').then((m) => ({ default: m.ResetPasswordPage }))
);
const AdminLoginPage = lazy(() =>
  import('@/pages/Auth/AuthPages').then((m) => ({ default: m.AdminLoginPage }))
);
const NotFoundPage = lazy(() =>
  import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

// Lazy-loaded Customer & Admin Dashboards for fast storefront initial load
const CustomerDashboardLayout = lazy(() =>
  import('@/pages/Account/CustomerDashboardLayout').then((m) => ({
    default: m.CustomerDashboardLayout,
  }))
);
const AccountStatementPage = lazy(() =>
  import('@/pages/Account/AccountStatementSection').then((m) => ({
    default: m.AccountStatementPage,
  }))
);
const AccountOverviewPage = lazy(() =>
  import('@/pages/Account/AccountOverviewSection').then((m) => ({
    default: m.AccountOverviewPage,
  }))
);
const AccountOrdersListPage = lazy(() =>
  import('@/pages/Account/AccountOverviewSection').then((m) => ({
    default: m.AccountOrdersListPage,
  }))
);
const AccountOrderDetailPage = lazy(() =>
  import('@/pages/Account/AccountOverviewSection').then((m) => ({
    default: m.AccountOrderDetailPage,
  }))
);
const AccountReorderPage = lazy(() =>
  import('@/pages/Account/AccountManageSections').then((m) => ({
    default: m.AccountReorderPage,
  }))
);
const AccountAddressesPage = lazy(() =>
  import('@/pages/Account/AccountManageSections').then((m) => ({
    default: m.AccountAddressesPage,
  }))
);
const AccountProfilePage = lazy(() =>
  import('@/pages/Account/AccountManageSections').then((m) => ({
    default: m.AccountProfilePage,
  }))
);
const AccountSettingsPage = lazy(() =>
  import('@/pages/Account/AccountManageSections').then((m) => ({
    default: m.AccountSettingsPage,
  }))
);

const AdminDashboardLayout = lazy(() =>
  import('@/pages/Admin/AdminDashboardLayout').then((m) => ({
    default: m.AdminDashboardLayout,
  }))
);
const AdminOverviewPage = lazy(() =>
  import('@/pages/Admin/AdminOverviewAndReports').then((m) => ({
    default: m.AdminOverviewPage,
  }))
);
const AdminReportsPage = lazy(() =>
  import('@/pages/Admin/AdminOverviewAndReports').then((m) => ({
    default: m.AdminReportsPage,
  }))
);
const AdminProductsPage = lazy(() =>
  import('@/pages/Admin/AdminCatalogPages').then((m) => ({
    default: m.AdminProductsPage,
  }))
);
const AdminCategoriesPage = lazy(() =>
  import('@/pages/Admin/AdminCatalogPages').then((m) => ({
    default: m.AdminCategoriesPage,
  }))
);
const AdminVariantsPricingPage = lazy(() =>
  import('@/pages/Admin/AdminCatalogPages').then((m) => ({
    default: m.AdminVariantsPricingPage,
  }))
);
const AdminOrdersPage = lazy(() =>
  import('@/pages/Admin/AdminOrdersAndCustomers').then((m) => ({
    default: m.AdminOrdersPage,
  }))
);
const AdminCustomersPage = lazy(() =>
  import('@/pages/Admin/AdminOrdersAndCustomers').then((m) => ({
    default: m.AdminCustomersPage,
  }))
);
const AdminDeliveriesPage = lazy(() =>
  import('@/pages/Admin/AdminDeliveriesPage').then((m) => ({
    default: m.AdminDeliveriesPage,
  }))
);
const AdminLedgerPage = lazy(() =>
  import('@/pages/Admin/AdminLedgerPage').then((m) => ({
    default: m.AdminLedgerPage,
  }))
);
const AdminInventoryPage = lazy(() =>
  import('@/pages/Admin/AdminInventoryAndSettings').then((m) => ({
    default: m.AdminInventoryPage,
  }))
);
const AdminSettingsPage = lazy(() =>
  import('@/pages/Admin/AdminInventoryAndSettings').then((m) => ({
    default: m.AdminSettingsPage,
  }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,
      gcTime: 1000 * 60 * 10,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <CartProvider>
            <MotionConfig reducedMotion="user">
              <BrowserRouter>
                <Suspense fallback={<PageLoader message="Loading workspace..." />}>
                  <Routes>
                    {/* Dedicated Protected Admin Application */}
                    <Route
                      path="/admin"
                      element={
                        <RequireAdminAuth>
                          <AdminDashboardLayout />
                        </RequireAdminAuth>
                      }
                    >
                      <Route index element={<AdminOverviewPage />} />
                      <Route path="products" element={<AdminProductsPage />} />
                      <Route path="categories" element={<AdminCategoriesPage />} />
                      <Route path="variants" element={<AdminVariantsPricingPage />} />
                      <Route path="orders" element={<AdminOrdersPage />} />
                      <Route path="customers" element={<AdminCustomersPage />} />
                      <Route path="deliveries" element={<AdminDeliveriesPage />} />
                      <Route path="ledger" element={<AdminLedgerPage />} />
                      <Route path="inventory" element={<AdminInventoryPage />} />
                      <Route path="reports" element={<AdminReportsPage />} />
                      <Route path="settings" element={<AdminSettingsPage />} />
                    </Route>

                    {/* Public Storefront & Customer Dashboard Layout */}
                    <Route element={<MainLayout />}>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/products" element={<ProductsPage />} />
                      <Route path="/products/:slug" element={<ProductDetailPage />} />
                      <Route path="/cart" element={<CartPage />} />
                      <Route path="/checkout" element={<CheckoutPage />} />
                      <Route
                        path="/order-confirmation/:orderNumber"
                        element={<OrderConfirmationPage />}
                      />
                      <Route path="/track-order" element={<TrackOrderPage />} />
                      <Route path="/about" element={<AboutPage />} />
                      <Route path="/contact" element={<ContactPage />} />

                      {/* Authentication Routes */}
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/signup" element={<SignupPage />} />
                      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                      <Route path="/reset-password" element={<ResetPasswordPage />} />
                      <Route path="/admin/login" element={<AdminLoginPage />} />

                      {/* Protected Customer Dashboard */}
                      <Route
                        path="/account"
                        element={
                          <RequireCustomerAuth>
                            <CustomerDashboardLayout />
                          </RequireCustomerAuth>
                        }
                      >
                        <Route index element={<AccountOverviewPage />} />
                        <Route path="statement" element={<AccountStatementPage />} />
                        <Route path="orders" element={<AccountOrdersListPage />} />
                        <Route path="orders/:orderNumber" element={<AccountOrderDetailPage />} />
                        <Route path="reorder" element={<AccountReorderPage />} />
                        <Route path="addresses" element={<AccountAddressesPage />} />
                        <Route path="profile" element={<AccountProfilePage />} />
                        <Route path="settings" element={<AccountSettingsPage />} />
                      </Route>

                      <Route path="*" element={<NotFoundPage />} />
                    </Route>
                  </Routes>
                </Suspense>
              </BrowserRouter>

              <Toaster
                position="bottom-right"
                toastOptions={{
                  style: {
                    background: '#FFFFFF',
                    color: '#242923',
                    border: '1px solid rgba(36, 41, 35, 0.12)',
                    borderRadius: '1rem',
                  },
                }}
              />
            </MotionConfig>
          </CartProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
