import React from 'react';
import { cn } from '@/lib/utils';

interface SectionContainerProps {
  id?: string;
  as?: 'section' | 'div' | 'article';
  tone?: 'ivory' | 'warm' | 'cream' | 'forest';
  spacing?: 'none' | 'sm' | 'md' | 'lg';
  className?: string;
  containerClassName?: string;
  children: React.ReactNode;
}

const toneClasses = {
  ivory: 'bg-ivory text-charcoal',
  warm: 'bg-ivory-warm text-charcoal',
  cream: 'bg-cream text-charcoal',
  forest: 'bg-forest text-ivory',
};

const spacingClasses = {
  none: '',
  sm: 'py-14 sm:py-16 lg:py-20',
  md: 'py-20 sm:py-24 lg:py-28',
  lg: 'py-24 sm:py-28 lg:py-36',
};

export function SectionContainer({
  id,
  as: Component = 'section',
  tone = 'ivory',
  spacing = 'md',
  className,
  containerClassName,
  children,
}: SectionContainerProps) {
  return (
    <Component id={id} className={cn('relative', toneClasses[tone], spacingClasses[spacing], className)}>
      <div className={cn('mx-auto w-full max-w-[1380px] px-5 sm:px-8 lg:px-12', containerClassName)}>
        {children}
      </div>
    </Component>
  );
}

interface SectionHeaderProps {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  align?: 'left' | 'split' | 'center';
  light?: boolean;
  action?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  align = 'split',
  light = false,
  action,
  className,
}: SectionHeaderProps) {
  if (align === 'center') {
    return (
      <div className={cn('mx-auto max-w-2xl text-center mb-12 sm:mb-16', className)}>
        {eyebrow && (
          <p
            className={cn(
              'mb-4 text-[11px] font-semibold uppercase tracking-[0.24em]',
              light ? 'text-gold-light' : 'text-forest'
            )}
          >
            {eyebrow}
          </p>
        )}
        <h2
          className={cn(
            'font-serif text-3xl sm:text-4xl lg:text-[3.15rem] font-medium leading-[1.08]',
            light ? 'text-ivory' : 'text-charcoal'
          )}
        >
          {title}
        </h2>
        {description && (
          <p
            className={cn(
              'mt-5 text-sm sm:text-base leading-relaxed',
              light ? 'text-ivory/75' : 'text-charcoal-muted'
            )}
          >
            {description}
          </p>
        )}
        {action && <div className="mt-7 flex justify-center">{action}</div>}
      </div>
    );
  }

  if (align === 'left') {
    return (
      <div className={cn('max-w-2xl mb-12 sm:mb-16', className)}>
        {eyebrow && (
          <div className="mb-4 flex items-center gap-3">
            <span className={cn('h-px w-8', light ? 'bg-gold' : 'bg-gold-deep')} aria-hidden="true" />
            <p
              className={cn(
                'text-[11px] font-semibold uppercase tracking-[0.24em]',
                light ? 'text-gold-light' : 'text-forest'
              )}
            >
              {eyebrow}
            </p>
          </div>
        )}
        <h2
          className={cn(
            'font-serif text-3xl sm:text-4xl lg:text-[3.2rem] font-medium leading-[1.08]',
            light ? 'text-ivory' : 'text-charcoal'
          )}
        >
          {title}
        </h2>
        {description && (
          <p
            className={cn(
              'mt-5 text-sm sm:text-base leading-relaxed',
              light ? 'text-ivory/75' : 'text-charcoal-muted'
            )}
          >
            {description}
          </p>
        )}
        {action && <div className="mt-7">{action}</div>}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'mb-12 sm:mb-16 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 lg:items-end',
        className
      )}
    >
      <div className="lg:col-span-7">
        {eyebrow && (
          <div className="mb-4 flex items-center gap-3">
            <span className={cn('h-px w-8', light ? 'bg-gold' : 'bg-gold-deep')} aria-hidden="true" />
            <p
              className={cn(
                'text-[11px] font-semibold uppercase tracking-[0.24em]',
                light ? 'text-gold-light' : 'text-forest'
              )}
            >
              {eyebrow}
            </p>
          </div>
        )}
        <h2
          className={cn(
            'font-serif text-3xl sm:text-4xl lg:text-[3.35rem] font-medium leading-[1.06]',
            light ? 'text-ivory' : 'text-charcoal'
          )}
        >
          {title}
        </h2>
      </div>
      {(description || action) && (
        <div className="lg:col-span-5 lg:pl-4 flex flex-col items-start lg:justify-end gap-5">
          {description && (
            <p
              className={cn(
                'text-sm sm:text-[15px] leading-relaxed',
                light ? 'text-ivory/75' : 'text-charcoal-muted'
              )}
            >
              {description}
            </p>
          )}
          {action && <div>{action}</div>}
        </div>
      )}
    </div>
  );
}
