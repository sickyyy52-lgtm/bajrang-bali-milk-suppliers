import { CinematicIntro } from '@/components/animations/CinematicIntro';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { HeroSection } from './sections/HeroSection';
import { FeaturedProductsSection } from './sections/FeaturedProductsSection';
import { CategoriesShowcaseSection } from './sections/CategoriesShowcaseSection';
import { BrandIntroSection } from './sections/BrandIntroSection';
import { WhyChooseUsSection } from './sections/WhyChooseUsSection';
import { FulfillmentInfoSection } from './sections/FulfillmentInfoSection';
import { ContactCtaSection } from './sections/ContactCtaSection';

export function HomePage() {
  return (
    <>
      <CinematicIntro />
      <PageTransition>
        <HeroSection />
        <FeaturedProductsSection />
        <CategoriesShowcaseSection />
        <BrandIntroSection />
        <WhyChooseUsSection />
        <FulfillmentInfoSection />
        <ContactCtaSection />
      </PageTransition>
    </>
  );
}
