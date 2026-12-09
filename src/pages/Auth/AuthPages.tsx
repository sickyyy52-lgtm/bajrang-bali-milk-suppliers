import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion } from 'framer-motion';
import { ArrowRight, KeyRound, Lock, MailCheck } from 'lucide-react';
import { toast } from 'sonner';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/forms/Input';
import { EDITORIAL_EASE, PageTransition } from '@/components/animations/MotionPrimitives';
import { useAuth } from '@/features/auth/AuthContext';

function AuthShell({
  eyebrow,
  title,
  subtitle,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="lg" className="pt-12 sm:pt-16">
        <div className="mx-auto max-w-md">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: EDITORIAL_EASE }}
            className="rounded-[2rem] border border-charcoal/12 bg-cream p-7 sm:p-10 shadow-[0_28px_60px_-30px_rgba(23,61,50,0.28)]"
          >
            <div className="text-center">
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-forest">
                {eyebrow}
              </p>
              <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-medium text-charcoal">
                {title}
              </h1>
              <p className="mt-2 text-xs sm:text-sm leading-relaxed text-charcoal-muted">
                {subtitle}
              </p>
            </div>

            <div className="mt-7">{children}</div>

            <div className="mt-7 border-t border-charcoal/10 pt-5 text-center text-xs text-charcoal-muted">
              {footer}
            </div>
          </motion.div>
        </div>
      </SectionContainer>
    </PageTransition>
  );
}

/* 1. Customer Login */
const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Please enter your password'),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect') || '/account';
  const { signIn } = useAuth();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginValues) => {
    try {
      const prof = await signIn(values);
      toast.success('Signed in successfully.');
      if (prof?.role === 'admin' && redirectParam === '/account') {
        navigate('/admin', { replace: true });
      } else {
        navigate(redirectParam.startsWith('/') ? redirectParam : '/account', { replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sign-in failed.');
    }
  };

  return (
    <AuthShell
      eyebrow="Customer Sign In"
      title="Welcome Back"
      subtitle="Sign in to access your Pune delivery addresses, synced cart, and order history."
      footer={
        <p>
          New to Bajrang Bali Milk Suppliers?{' '}
          <Link to="/signup" className="font-semibold text-forest hover:underline">
            Create an account
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input
          label="Email Address"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />

        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-xs font-medium text-forest hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          rightIcon={<ArrowRight className="h-4 w-4" />}
        >
          Sign In
        </Button>
      </form>
    </AuthShell>
  );
}

/* 2. Customer Registration */
const signupSchema = z.object({
  fullName: z.string().min(2, 'Please enter your full name'),
  phone: z
    .string()
    .regex(/^[0-9+\-\s]{10,15}$/, 'Please enter a valid 10-digit mobile number'),
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});
type SignupValues = z.infer<typeof signupSchema>;

export function SignupPage() {
  const navigate = useNavigate();
  const { signUpCustomer } = useAuth();
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
  });

  const onSubmit = async (values: SignupValues) => {
    try {
      const result = await signUpCustomer(values);
      if (result.requiresEmailVerification) {
        setVerificationEmail(values.email.trim());
        toast.success('Verification link sent to your email address.');
      } else {
        toast.success('Account created and signed in!');
        navigate('/account', { replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Account registration failed.');
    }
  };

  if (verificationEmail) {
    return (
      <AuthShell
        eyebrow="Email Verification Pending"
        title="Check Your Inbox"
        subtitle="Please confirm your email address to activate your customer account."
        footer={
          <Link to="/login" className="font-semibold text-forest hover:underline">
            Proceed to Sign In
          </Link>
        }
      >
        <div className="rounded-2xl bg-ivory p-5 text-center space-y-3">
          <MailCheck className="mx-auto h-9 w-9 text-forest" />
          <p className="text-sm text-charcoal">
            We sent a verification link to <strong>{verificationEmail}</strong>.
          </p>
          <p className="text-xs text-charcoal-muted">
            Click the confirmation link in your email, then return here to sign in.
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow="Customer Registration"
      title="Create Account"
      subtitle="Register for seamless cart sync, saved Pune addresses, and order tracking."
      footer={
        <p>
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-forest hover:underline">
            Sign in instead
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input
          label="Full Name"
          autoComplete="name"
          error={errors.fullName?.message}
          {...register('fullName')}
        />
        <Input
          label="Mobile Number"
          type="tel"
          autoComplete="tel"
          error={errors.phone?.message}
          {...register('phone')}
        />
        <Input
          label="Email Address"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          helperText="At least 8 characters"
          error={errors.password?.message}
          {...register('password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          rightIcon={<ArrowRight className="h-4 w-4" />}
        >
          Create Account
        </Button>
      </form>
    </AuthShell>
  );
}

/* 3. Forgot Password */
const resetSchema = z.object({
  email: z.string().email('Please enter your registered email address'),
});
type ResetValues = z.infer<typeof resetSchema>;

export function ForgotPasswordPage() {
  const { sendPasswordResetEmail } = useAuth();
  const [sentTo, setSentTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
  });

  const onSubmit = async (values: ResetValues) => {
    try {
      await sendPasswordResetEmail(values.email);
      setSentTo(values.email.trim());
      toast.success('Password reset instructions sent.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to send reset link.');
    }
  };

  return (
    <AuthShell
      eyebrow="Account Recovery"
      title="Forgot Password"
      subtitle="Enter your registered email to receive a password recovery link."
      footer={
        <Link to="/login" className="font-semibold text-forest hover:underline">
          Return to Sign In
        </Link>
      }
    >
      {sentTo ? (
        <div className="rounded-2xl bg-ivory p-5 text-center space-y-2 text-sm text-charcoal">
          <MailCheck className="mx-auto h-8 w-8 text-forest" />
          <p>
            If an account exists for <strong>{sentTo}</strong>, a password recovery link has been
            dispatched.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Input
            label="Registered Email Address"
            type="email"
            autoComplete="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            isLoading={isSubmitting}
            leftIcon={<KeyRound className="h-4 w-4" />}
          >
            Send Recovery Link
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

/* 4. Password Reset Completion (/reset-password) */
const newPassSchema = z
  .object({
    password: z.string().min(8, 'New password must be at least 8 characters'),
    confirmPassword: z.string().min(8, 'Please confirm your new password'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });
type NewPassValues = z.infer<typeof newPassSchema>;

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const { updateUserPassword } = useAuth();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<NewPassValues>({
    resolver: zodResolver(newPassSchema),
  });

  const onSubmit = async (values: NewPassValues) => {
    try {
      await updateUserPassword(values.password);
      toast.success('Your password has been updated.');
      navigate('/account', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update password.');
    }
  };

  return (
    <AuthShell
      eyebrow="Security Update"
      title="Set New Password"
      subtitle="Choose a strong new password for your Bajrang Bali Milk Suppliers account."
      footer={
        <Link to="/login" className="font-semibold text-forest hover:underline">
          Return to Sign In
        </Link>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input
          label="New Password"
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Input
          label="Confirm New Password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        <Button type="submit" variant="primary" size="lg" fullWidth isLoading={isSubmitting}>
          Update Password
        </Button>
      </form>
    </AuthShell>
  );
}

/* 5. Separate Secure Administrator Login (/admin/login) */
export function AdminLoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect') || '/admin';
  const { signIn, signOut } = useAuth();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginValues) => {
    try {
      const prof = await signIn(values);
      if (!prof || prof.role !== 'admin' || !prof.is_active) {
        await signOut();
        toast.error('Access denied: this account does not have verified administrator privileges.');
        return;
      }
      toast.success('Welcome to the Administration Console.');
      navigate(redirectParam.startsWith('/admin') ? redirectParam : '/admin', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Administrator sign-in failed.');
    }
  };

  return (
    <AuthShell
      eyebrow="Restricted Access · Store Operations"
      title="Administrator Sign In"
      subtitle="Authorized personnel only. Admin permissions are verified server-side via Supabase RLS."
      footer={
        <Link to="/" className="font-semibold text-forest hover:underline">
          Return to Public Storefront
        </Link>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input
          label="Admin Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          leftIcon={<Lock className="h-4 w-4" />}
        >
          Authenticate Administrator
        </Button>
      </form>
    </AuthShell>
  );
}
