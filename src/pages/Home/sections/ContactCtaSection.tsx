import { ArrowRight, ShoppingBag } from 'lucide-react';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { FadeIn } from '@/components/animations/MotionPrimitives';

export function ContactCtaSection() {
  return (
    <SectionContainer id="contact-cta" tone="ivory" spacing="md" className="pb-24 sm:pb-28">
      <FadeIn>
        <div className="relative overflow-hidden rounded-[2.25rem] bg-forest px-6 py-14 sm:px-12 sm:py-20 lg:px-20 text-ivory shadow-[0_32px_70px_-30px_rgba(23,61,50,0.55)]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-gold/20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full border border-ivory/10"
          />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:items-center">
            <div className="lg:col-span-8">
              <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-gold-light">
                Pune · Retail & Kitchen Supply
              </p>
              <h2 className="mt-4 font-serif text-3xl sm:text-5xl lg:text-[3.5rem] font-medium leading-[1.06] text-ivory">
                Order Pure Dairy <em className="font-normal italic text-gold-light">Directly Online</em>
              </h2>
              <p className="mt-5 max-w-xl text-sm sm:text-base leading-relaxed text-ivory/78">
                Browse Gir Cow and Buffalo milks, clarified ghees, fresh malai paneer, khoya, curd,
                and buttermilk—select your pack sizes and complete checkout in moments.
              </p>
            </div>

            <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col gap-3.5 lg:items-end">
              <Button
                to="/products"
                variant="gold"
                size="lg"
                leftIcon={<ShoppingBag className="h-4 w-4" />}
                className="w-full sm:w-auto lg:w-full"
              >
                Shop Full Catalogue
              </Button>
              <Button
                to="/contact"
                variant="outlineLight"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                className="w-full sm:w-auto lg:w-full"
              >
                Support & Bulk Enquiries
              </Button>
            </div>
          </div>
        </div>
      </FadeIn>
    </SectionContainer>
  );
}
