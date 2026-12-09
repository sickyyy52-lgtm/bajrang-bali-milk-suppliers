import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { cn } from '@/lib/utils';

gsap.registerPlugin(ScrollTrigger);

interface ParallaxVisualProps {
  src: string;
  alt: string;
  speed?: number;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
  children?: React.ReactNode;
}

/**
 * GSAP ScrollTrigger scrubbed parallax frame with strict prefers-reduced-motion media guard.
 * Uses GPU-friendly yPercent translation inside an overflow-clipped container.
 */
export function ParallaxVisual({
  src,
  alt,
  speed = 10,
  priority = false,
  className,
  imgClassName,
  children,
}: ParallaxVisualProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const image = imageRef.current;
    if (!container || !image) return;

    const mm = gsap.matchMedia();

    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.fromTo(
        image,
        { yPercent: -speed, scale: 1 + Math.abs(speed) * 0.015 },
        {
          yPercent: speed,
          ease: 'none',
          scrollTrigger: {
            trigger: container,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.6,
          },
        }
      );
    });

    return () => {
      mm.revert();
    };
  }, [speed]);

  return (
    <div ref={containerRef} className={cn('relative overflow-hidden rounded-3xl bg-ivory-deep', className)}>
      <img
        ref={imageRef}
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        className={cn('h-full w-full object-cover will-change-transform', imgClassName)}
      />
      {children}
    </div>
  );
}
