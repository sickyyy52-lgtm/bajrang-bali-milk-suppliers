import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

const SESSION_KEY = 'bbms_cinematic_intro_v1';

/**
 * One-time per session cinematic curtain reveal on the homepage.
 * Respects prefers-reduced-motion and removes itself cleanly from the DOM once complete.
 */
export function CinematicIntro() {
  const prefersReducedMotion = useReducedMotion();
  const [isVisible, setIsVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return sessionStorage.getItem(SESSION_KEY) !== 'done';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (prefersReducedMotion) {
      setIsVisible(false);
      return;
    }

    if (!isVisible) return;

    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(SESSION_KEY, 'done');
      } catch {
        // Ignore storage restrictions
      }
      setIsVisible(false);
    }, 1350);

    return () => window.clearTimeout(timer);
  }, [isVisible, prefersReducedMotion]);

  const dismissNow = () => {
    try {
      sessionStorage.setItem(SESSION_KEY, 'done');
    } catch {
      // Ignore storage restrictions
    }
    setIsVisible(false);
  };

  if (prefersReducedMotion) return null;

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="cinematic-intro"
          initial={{ y: '0%' }}
          exit={{
            y: '-100%',
            transition: { duration: 0.85, ease: [0.76, 0, 0.24, 1] },
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-between bg-forest px-6 py-10 text-ivory select-none"
          aria-label="Welcome to Bajrang Bali Milk Suppliers"
        >
          <div className="w-full max-w-[1380px] flex items-center justify-between text-[10px] uppercase tracking-[0.26em] text-ivory/60">
            <span>Pune · Maharashtra</span>
            <button
              type="button"
              onClick={dismissNow}
              className="rounded-full border border-ivory/20 px-3 py-1 text-[10px] tracking-[0.2em] text-ivory/80 hover:border-gold hover:text-gold transition-colors cursor-pointer"
            >
              Skip Intro
            </button>
          </div>

          <div className="text-center max-w-xl">
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="mb-4 text-[11px] font-medium uppercase tracking-[0.3em] text-gold"
            >
              Pure Dairy House
            </motion.p>

            <div className="overflow-hidden py-1">
              <motion.p
                initial={{ y: '105%' }}
                animate={{ y: '0%' }}
                transition={{ duration: 0.72, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                className="font-serif text-3xl sm:text-5xl font-medium tracking-tight text-ivory"
              >
                Bajrang Bali Milk Suppliers
              </motion.p>
            </div>

            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.9, delay: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="mx-auto mt-6 h-px w-44 origin-left bg-gradient-to-r from-transparent via-gold to-transparent"
            />
          </div>

          <div className="text-[10px] uppercase tracking-[0.24em] text-ivory/50">
            Fresh Milk · Clarified Ghee · Cultured Staples
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
