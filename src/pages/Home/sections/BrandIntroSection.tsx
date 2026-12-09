import { ArrowRight } from 'lucide-react';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { PlaceholderAssetBadge } from '@/components/common/PlaceholderAssetBadge';
import { FadeIn, ImageReveal } from '@/components/animations/MotionPrimitives';
import { ParallaxVisual } from '@/components/animations/ParallaxVisual';
import { artisanPaneerKhoya, goldenGheeCraft } from '@/features/products/imageFallbacks';
import { BUSINESS_INFO } from '@/lib/constants/business';

export function BrandIntroSection() {
  return (
    <SectionContainer id="brand-story" tone="cream" spacing="lg" className="border-y border-charcoal/8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
        {/* Left Asymmetric Diptych Imagery */}
        <div className="lg:col-span-6 relative">
          <div className="w-full sm:w-[84%]">
            <ParallaxVisual
              src={goldenGheeCraft}
              alt="Temporary studio visual of pure clarified golden ghee"
              speed={7}
              className="aspect-[4/4.6] w-full shadow-[0_26px_55px_-28px_rgba(23,61,50,0.35)]"
            >
              <div className="absolute top-4 left-4">
                <PlaceholderAssetBadge label="Temporary Visual" tone="dark" />
              </div>
            </ParallaxVisual>
          </div>

          <div className="mt-6 sm:mt-0 sm:w-[54%] sm:ml-auto sm:-mt-36 relative z-10 rounded-3xl border-4 border-cream bg-cream shadow-[0_24px_50px_-24px_rgba(23,61,50,0.32)]">
            <ImageReveal
              src={artisanPaneerKhoya}
              alt="Temporary studio visual of fresh malai paneer and khoya milk solids"
              className="aspect-[4/3.4] rounded-2xl"
            />
          </div>
        </div>

        {/* Right Editorial Narrative */}
        <div className="lg:col-span-6 lg:pl-4">
          <FadeIn>
            <div className="mb-4 flex items-center gap-3">
              <span className="h-px w-8 bg-gold-deep" aria-hidden="true" />
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
                03 · House Introduction
              </p>
            </div>

            <h2 className="font-serif text-3xl sm:text-4xl lg:text-[3.25rem] font-medium leading-[1.08] text-charcoal">
              Rooted in Daily Discipline &{' '}
              <em className="font-normal italic text-forest">Honest Dairy Supply</em>
            </h2>

            <div className="mt-6 space-y-5 text-sm sm:text-[15.5px] leading-relaxed text-charcoal-muted">
              <p>
                In Indian households, milk is never an occasional purchase—it is the quiet anchor of
                every morning beverage, afternoon meal, and festive sweet. At{' '}
                <strong className="font-semibold text-charcoal">{BUSINESS_INFO.name}</strong> in{' '}
                {BUSINESS_INFO.city}, our focus is straightforward: supplying clean, dependable
                dairy essentials prepared for daily family use.
              </p>
              <p>
                Rather than blending everything into a generic commodity, we maintain distinct Gir
                Cow and Buffalo lines across both fresh milk and clarified ghee, alongside freshly
                prepared Malai Paneer, Khoya (Mawa), thick Buffalo Curd, and churned Buttermilk.
              </p>
              <p>
                Select your preferred pack sizes, review live stock in your cart, and check out
                directly for doorstep home delivery or Pune shop pickup—with instant order
                confirmation and status tracking.
              </p>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-4 pt-2">
              <Button
                to="/about"
                variant="primary"
                size="md"
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                Read About Our House
              </Button>
              <Button to="/contact" variant="ghost" size="md">
                Pune Location & Desk
              </Button>
            </div>
          </FadeIn>
        </div>
      </div>
    </SectionContainer>
  );
}
