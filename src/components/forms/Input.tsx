import React, { useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  helperText?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, type = 'text', className, value, defaultValue, onFocus, onBlur, onChange, ...props }, ref) => {
    const generatedId = useId();
    const inputId = props.id ?? generatedId;
    const isPassword = type === 'password';

    const [showPassword, setShowPassword] = useState(false);
    const [isFocused, setIsFocused] = useState(false);
    const [hasInternalValue, setHasInternalValue] = useState(() =>
      Boolean(value !== undefined ? String(value).length > 0 : defaultValue ? String(defaultValue).length > 0 : false)
    );

    const isControlledFilled = value !== undefined && String(value).length > 0;
    const isFloating = isFocused || isControlledFilled || hasInternalValue;

    const resolvedType = isPassword ? (showPassword ? 'text' : 'password') : type;

    return (
      <div className={cn('w-full', className)}>
        <div
          className={cn(
            'relative rounded-2xl border bg-cream transition-colors duration-300',
            error
              ? 'border-red-600/60'
              : isFocused
                ? 'border-forest shadow-[0_4px_20px_-10px_rgba(23,61,50,0.28)]'
                : 'border-charcoal/15 hover:border-charcoal/30'
          )}
        >
          <label
            htmlFor={inputId}
            className={cn(
              'pointer-events-none absolute left-4 transition-all duration-200 ease-out origin-left select-none',
              isFloating
                ? 'top-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-forest'
                : 'top-1/2 -translate-y-1/2 text-sm text-charcoal-subtle'
            )}
          >
            {label}
          </label>

          <input
            ref={ref}
            id={inputId}
            type={resolvedType}
            value={value}
            defaultValue={defaultValue}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined}
            onFocus={(e) => {
              setIsFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              setHasInternalValue(e.target.value.length > 0);
              onBlur?.(e);
            }}
            onChange={(e) => {
              setHasInternalValue(e.target.value.length > 0);
              onChange?.(e);
            }}
            className={cn(
              'w-full bg-transparent px-4 pt-6 pb-2.5 text-sm text-charcoal outline-none placeholder:text-transparent',
              isPassword && 'pr-12'
            )}
            {...props}
          />

          {isPassword && (
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-charcoal-muted hover:bg-ivory hover:text-forest transition-colors cursor-pointer"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={showPassword ? 'visible' : 'hidden'}
                  initial={{ opacity: 0, scale: 0.8, rotate: -10 }}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.8, rotate: 10 }}
                  transition={{ duration: 0.16 }}
                  className="block"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </motion.span>
              </AnimatePresence>
            </button>
          )}
        </div>

        <AnimatePresence mode="wait">
          {error ? (
            <motion.p
              key="error"
              id={`${inputId}-error`}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="mt-1.5 pl-1 text-xs text-red-700"
            >
              {error}
            </motion.p>
          ) : helperText ? (
            <p id={`${inputId}-helper`} className="mt-1.5 pl-1 text-xs text-charcoal-subtle">
              {helperText}
            </p>
          ) : null}
        </AnimatePresence>
      </div>
    );
  }
);

Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  error?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, className, value, defaultValue, onFocus, onBlur, onChange, rows = 4, ...props }, ref) => {
    const generatedId = useId();
    const textareaId = props.id ?? generatedId;

    const [isFocused, setIsFocused] = useState(false);
    const [hasInternalValue, setHasInternalValue] = useState(() =>
      Boolean(value !== undefined ? String(value).length > 0 : defaultValue ? String(defaultValue).length > 0 : false)
    );

    const isControlledFilled = value !== undefined && String(value).length > 0;
    const isFloating = isFocused || isControlledFilled || hasInternalValue;

    return (
      <div className={cn('w-full', className)}>
        <div
          className={cn(
            'relative rounded-2xl border bg-cream transition-colors duration-300',
            error
              ? 'border-red-600/60'
              : isFocused
                ? 'border-forest shadow-[0_4px_20px_-10px_rgba(23,61,50,0.28)]'
                : 'border-charcoal/15 hover:border-charcoal/30'
          )}
        >
          <label
            htmlFor={textareaId}
            className={cn(
              'pointer-events-none absolute left-4 transition-all duration-200 ease-out origin-left select-none',
              isFloating
                ? 'top-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-forest'
                : 'top-4 text-sm text-charcoal-subtle'
            )}
          >
            {label}
          </label>
          <textarea
            ref={ref}
            id={textareaId}
            rows={rows}
            value={value}
            defaultValue={defaultValue}
            onFocus={(e) => {
              setIsFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              setHasInternalValue(e.target.value.length > 0);
              onBlur?.(e);
            }}
            onChange={(e) => {
              setHasInternalValue(e.target.value.length > 0);
              onChange?.(e);
            }}
            className="w-full resize-y bg-transparent px-4 pt-7 pb-3 text-sm text-charcoal outline-none"
            {...props}
          />
        </div>
        {error && <p className="mt-1.5 pl-1 text-xs text-red-700">{error}</p>}
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';
