import React from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'gold' | 'outline' | 'outlineLight' | 'ivory' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface BaseButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
  className?: string;
  children: React.ReactNode;
}

type ActionButtonProps = BaseButtonProps &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, keyof BaseButtonProps> & {
    to?: undefined;
    href?: undefined;
  };

type RouterLinkButtonProps = BaseButtonProps & {
  to: string;
  href?: undefined;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  ariaLabel?: string;
};

type ExternalLinkButtonProps = BaseButtonProps & {
  href: string;
  to?: undefined;
  target?: string;
  rel?: string;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  ariaLabel?: string;
};

export type ButtonProps = ActionButtonProps | RouterLinkButtonProps | ExternalLinkButtonProps;

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-forest text-ivory hover:bg-forest-soft active:bg-forest-deep border border-forest shadow-[0_6px_24px_-8px_rgba(23,61,50,0.45)]',
  gold:
    'bg-gold text-forest-deep hover:bg-gold-light active:bg-gold-deep border border-gold font-semibold',
  outline:
    'bg-transparent text-charcoal border border-charcoal/25 hover:border-forest hover:bg-forest hover:text-ivory',
  outlineLight:
    'bg-transparent text-ivory border border-ivory/30 hover:border-gold hover:bg-gold/15 hover:text-ivory',
  ivory:
    'bg-ivory text-forest-deep hover:bg-cream border border-ivory font-semibold shadow-sm',
  ghost:
    'bg-transparent text-charcoal hover:bg-charcoal/5 border border-transparent',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'h-9 px-4 text-xs tracking-wider uppercase',
  md: 'h-12 px-6 text-xs tracking-[0.14em] uppercase',
  lg: 'h-14 px-8 text-xs sm:text-[13px] tracking-[0.16em] uppercase',
};

export function Button(props: ButtonProps) {
  const {
    variant = 'primary',
    size = 'md',
    isLoading = false,
    leftIcon,
    rightIcon,
    fullWidth = false,
    className,
    children,
  } = props;

  const composedClassName = cn(
    'group relative inline-flex items-center justify-center gap-2.5 rounded-full font-medium transition-all duration-300 ease-out select-none cursor-pointer disabled:opacity-55 disabled:pointer-events-none',
    variantStyles[variant],
    sizeStyles[size],
    fullWidth && 'w-full',
    className
  );

  const innerContent = (
    <>
      {isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon && <span className="shrink-0 transition-transform duration-300 group-hover:-translate-x-0.5">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!isLoading && rightIcon && (
        <span className="shrink-0 transition-transform duration-300 group-hover:translate-x-0.5">
          {rightIcon}
        </span>
      )}
    </>
  );

  if ('to' in props && props.to !== undefined) {
    return (
      <Link
        to={props.to}
        onClick={props.onClick}
        aria-label={props.ariaLabel}
        className={composedClassName}
      >
        {innerContent}
      </Link>
    );
  }

  if ('href' in props && props.href !== undefined) {
    return (
      <a
        href={props.href}
        target={props.target}
        rel={props.rel ?? (props.target === '_blank' ? 'noopener noreferrer' : undefined)}
        onClick={props.onClick}
        aria-label={props.ariaLabel}
        className={composedClassName}
      >
        {innerContent}
      </a>
    );
  }

  const {
    variant: _v,
    size: _s,
    isLoading: _l,
    leftIcon: _li,
    rightIcon: _ri,
    fullWidth: _fw,
    className: _cn,
    children: _ch,
    type = 'button',
    ...buttonRest
  } = props;

  return (
    <button
      type={type}
      disabled={isLoading || buttonRest.disabled}
      className={composedClassName}
      {...buttonRest}
    >
      {innerContent}
    </button>
  );
}
