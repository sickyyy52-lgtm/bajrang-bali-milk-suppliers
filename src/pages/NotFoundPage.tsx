import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { PageTransition } from '@/components/animations/MotionPrimitives';

export function NotFoundPage() {
  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="lg" className="pt-36">
        <div className="mx-auto max-w-lg text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-gold-deep">
            404 · Page Not Found
          </p>
          <h1 className="mt-3 font-serif text-4xl sm:text-5xl font-medium text-charcoal">
            This Route Does Not Exist
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-charcoal-muted">
            Return to Bajrang Bali Milk Suppliers homepage or browse our Pune dairy collection.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3.5">
            <Button to="/" variant="primary">
              Back to Homepage
            </Button>
            <Button to="/products" variant="outline">
              Browse Products
            </Button>
          </div>
        </div>
      </SectionContainer>
    </PageTransition>
  );
}
