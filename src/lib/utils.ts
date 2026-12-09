import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { BUSINESS_INFO } from '@/lib/constants/business';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function buildWhatsAppUrl(customMessage?: string): string {
  const defaultMessage =
    'Hello Bajrang Bali Milk Suppliers, I would like to inquire about current availability and pricing for your dairy products in Pune.';
  const text = encodeURIComponent(customMessage || defaultMessage);
  return `https://wa.me/${BUSINESS_INFO.whatsappDigits}?text=${text}`;
}
