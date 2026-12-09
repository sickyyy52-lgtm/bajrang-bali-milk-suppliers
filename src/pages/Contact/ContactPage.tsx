import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MapPin, MessageCircle, Send, Store, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { useAuth } from '@/features/auth/AuthContext';
import { useBusinessSettings } from '@/hooks/useCatalog';
import { submitContactMessage } from '@/services/catalogService';
import { buildWhatsAppUrl } from '@/lib/utils';

const contactSchema = z.object({
  fullName: z.string().min(2, 'Please enter your name'),
  email: z.string().email('Enter a valid email').or(z.literal('')),
  phone: z.string().min(10, 'Please enter a valid 10-digit phone number'),
  subject: z.string().min(2, 'Please specify a subject'),
  message: z.string().min(10, 'Please share a brief message (at least 10 characters)'),
});

type ContactFormValues = z.infer<typeof contactSchema>;

export function ContactPage() {
  const { user, profile, isConfigured } = useAuth();
  const { data: settings } = useBusinessSettings();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContactFormValues>({
    resolver: zodResolver(contactSchema),
    defaultValues: {
      fullName: profile?.full_name ?? '',
      email: profile?.email ?? user?.email ?? '',
      phone: profile?.phone ?? '',
      subject: 'Bulk Supply / Order Enquiry',
      message: '',
    },
  });

  const onSubmit = async (values: ContactFormValues) => {
    try {
      await submitContactMessage({
        full_name: values.fullName.trim(),
        email: values.email.trim() || undefined,
        phone: values.phone.trim(),
        subject: values.subject.trim(),
        message: values.message.trim(),
        user_id: user?.id ?? null,
      });
      toast.success('Your enquiry has been recorded. Our Pune desk will get back to you shortly.');
      reset();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to submit enquiry.');
    }
  };

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="lg" className="pt-12 sm:pt-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5 space-y-8">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
                Support & B2B Desk
              </p>
              <h1 className="mt-3 font-serif text-4xl sm:text-5xl font-medium leading-[1.06] text-charcoal">
                Contact <em className="font-normal italic text-forest">Our Pune Team</em>
              </h1>
              <p className="mt-4 text-sm sm:text-base leading-relaxed text-charcoal-muted">
                Place standard orders directly through our{' '}
                <a href="/products" className="font-semibold text-forest underline">
                  online catalogue
                </a>
                , or reach out below for restaurant/B2B supply schedules, festive bulk bookings, and
                customer support.
              </p>
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl border border-charcoal/10 bg-cream p-5 flex items-start gap-4">
                <MapPin className="h-5 w-5 text-forest mt-0.5 shrink-0" />
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-charcoal-subtle">
                    Store & Pickup Location
                  </p>
                  <p className="mt-1 font-serif text-2xl font-medium text-charcoal">
                    {settings?.store_address || 'Pune, Maharashtra, India'}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-charcoal-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5 text-forest" /> Home Delivery
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Store className="h-3.5 w-3.5 text-forest" /> Shop Pickup
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-charcoal/10 bg-cream p-5 flex items-start gap-4">
                <MessageCircle className="h-5 w-5 text-forest mt-0.5 shrink-0" />
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-charcoal-subtle">
                    Optional Support & Enquiry Line
                  </p>
                  <a
                    href={buildWhatsAppUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-block font-serif text-2xl font-medium text-forest hover:underline"
                  >
                    {settings?.support_phone || '+91 95953 87878'}
                  </a>
                  <p className="mt-1 text-xs text-charcoal-muted">
                    Available for general questions and order support via phone or WhatsApp.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-10 shadow-[0_22px_50px_-30px_rgba(23,61,50,0.25)]">
              <h2 className="font-serif text-2xl sm:text-3xl font-medium text-charcoal">
                Send a Support Message
              </h2>
              <p className="mt-2 text-xs sm:text-sm text-charcoal-muted">
                Submit your question or bulk requirement directly to our Pune support inbox.
              </p>

              <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-7 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <Input
                    label="Full Name"
                    error={errors.fullName?.message}
                    {...register('fullName')}
                  />
                  <Input
                    label="Phone Number"
                    type="tel"
                    error={errors.phone?.message}
                    {...register('phone')}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <Input
                    label="Email Address (Optional)"
                    type="email"
                    error={errors.email?.message}
                    {...register('email')}
                  />
                  <Input
                    label="Subject"
                    error={errors.subject?.message}
                    {...register('subject')}
                  />
                </div>

                <Textarea
                  label="How can we help?"
                  rows={4}
                  error={errors.message?.message}
                  {...register('message')}
                />

                <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-xs text-charcoal-subtle">
                    Bajrang Bali Milk Suppliers · Pune
                  </span>
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    isLoading={isSubmitting}
                    disabled={!isConfigured}
                    rightIcon={<Send className="h-3.5 w-3.5" />}
                  >
                    {isConfigured ? 'Submit Message' : 'Connect Supabase to Submit'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </SectionContainer>
    </PageTransition>
  );
}
