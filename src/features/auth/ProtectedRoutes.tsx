import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from './AuthContext';
import { PageLoader } from '@/components/common/LoadingStates';
import { Button } from '@/components/common/Button';
import { SectionContainer } from '@/components/common/SectionContainer';

export function RequireCustomerAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <PageLoader message="Verifying customer session" />;
  }

  if (!isAuthenticated) {
    const redirectTarget = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirectTarget}`} replace />;
  }

  return <>{children}</>;
}

export function RequireAdminAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isAdmin, isLoading, isConfigured } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <PageLoader message="Verifying administrator credentials" />;
  }

  if (!isAuthenticated) {
    const redirectTarget = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/admin/login?redirect=${redirectTarget}`} replace />;
  }

  if (!isAdmin) {
    return (
      <SectionContainer tone="ivory" spacing="lg" className="pt-32">
        <div className="mx-auto max-w-lg rounded-3xl border border-rose-200 bg-cream p-8 sm:p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-700">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-700">
            403 · Access Restricted
          </p>
          <h1 className="mt-2 font-serif text-3xl text-charcoal">
            Administrator Privileges Required
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-charcoal-muted">
            {isConfigured
              ? 'Your signed-in account does not hold the verified admin role in Supabase profiles. Admin permissions are strictly enforced by database Row Level Security.'
              : 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY and run supabase/bootstrap_admin.sql to grant administrator access.'}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Button to="/account" variant="primary" size="sm">
              Go to Customer Account
            </Button>
            <Button to="/" variant="outline" size="sm">
              Return to Storefront
            </Button>
          </div>
        </div>
      </SectionContainer>
    );
  }

  return <>{children}</>;
}
