import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SectionContainer, SectionHeader } from '@/components/common/SectionContainer';

gsap.registerPlugin(ScrollTrigger);

const PILLARS = [
  {
    number: '01',
    title: 'Distinct Gir Cow & Buffalo Lines',
    summary:
      'Choose specifically between light Gir Cow Milk and full-bodied Buffalo Milk—as well as separate Gir Cow Ghee and Buffalo Ghee—suited to your family’s taste and cooking habits.',
  },
  {
    number: '02',
    title: 'Complete Everyday & Festive Staples',
    summary:
      'Source morning milk, clarified ghees, thick Buffalo Curd, refreshing Buttermilk, soft Malai Paneer, and rich Khoya (Mawa) under one roof in Pune.',
  },
  {
    number: '03',
    title: 'Direct Cart Checkout, Delivery & Pickup',
    summary:
      'Select pack sizes, add items to your cart, and check out online for doorstep home delivery or Pune shop pickup—complete with instant order confirmation and live tracking.',
  },
  {
    number: '04',
    title: 'Live Admin-Controlled Variants & Stock',
    summary:
      'Product pricing, pack sizes, and inventory availability are managed directly by our administration desk—ensuring accurate, transparent ordering without stale static price lists.',
  },
];

export function WhyChooseUsSection() {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;

    const mm = gsap.matchMedia();

    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const rows = container.querySelectorAll('[data-pillar-row]');
      gsap.fromTo(
        rows,
        { opacity: 0, y: 28 },
        {
          opacity: 1,
          y: 0,
          duration: 0.75,
          stagger: 0.12,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: container,
            start: 'top 82%',
            once: true,
          },
        }
      );
    });

    return () => {
      mm.revert();
    };
  }, []);

  return (
    <SectionContainer id="why-choose-us" tone="forest" spacing="lg">
      <SectionHeader
        eyebrow="04 · Why Households Choose Us"
        light
        title={
          <>
            Built Around <em className="font-normal italic text-gold-light">Clarity, Freshness</em>{' '}
            & Dependable Service
          </>
        }
        description="No exaggerated claims—just attentive handling, clear dairy provenance, and responsive fulfillment across Pune."
      />

      <div ref={listRef} className="border-t border-ivory/15">
        {PILLARS.map((pillar) => (
          <div
            key={pillar.number}
            data-pillar-row
            className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8 py-8 sm:py-10 border-b border-ivory/15 items-baseline transition-colors hover:bg-ivory/[0.02] px-2 sm:px-4"
          >
            <div className="lg:col-span-2">
              <span className="font-serif text-2xl sm:text-3xl text-gold">{pillar.number}</span>
            </div>
            <div className="lg:col-span-4">
              <h3 className="font-serif text-2xl sm:text-[1.85rem] font-medium text-ivory leading-snug">
                {pillar.title}
              </h3>
            </div>
            <div className="lg:col-span-6">
              <p className="text-sm sm:text-[15px] leading-relaxed text-ivory/75 max-w-xl">
                {pillar.summary}
              </p>
            </div>
          </div>
        ))}
      </div>
    </SectionContainer>
  );
}
