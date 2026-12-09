import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client';
import type { Profile } from '@/types/database';

interface SignUpResult {
  requiresEmailVerification: boolean;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isConfigured: boolean;
  signUpCustomer: (params: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
  }) => Promise<SignUpResult>;
  signIn: (params: { email: string; password: string }) => Promise<Profile | null>;
  signOut: () => Promise<void>;
  sendPasswordResetEmail: (email: string) => Promise<void>;
  updateUserPassword: (newPassword: string) => Promise<void>;
  updateCustomerProfile: (params: { fullName: string; phone: string }) => Promise<void>;
  refreshProfile: () => Promise<Profile | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase connection is not configured yet. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.'
    );
  }
  return supabase;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);

  const loadOrSyncProfile = useCallback(async (authUser: User): Promise<Profile | null> => {
    if (!supabase) return null;

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (!error && data) {
      const typed = data as Profile;
      setProfile(typed);
      return typed;
    }

    // Fallback upsert if profile trigger hadn't run prior to migration
    const meta = authUser.user_metadata ?? {};
    const fallbackRow = {
      id: authUser.id,
      full_name: String(meta.full_name ?? ''),
      email: authUser.email ?? '',
      phone: String(meta.phone ?? ''),
    };

    const { data: inserted } = await supabase
      .from('profiles')
      .upsert(fallbackRow, { onConflict: 'id' })
      .select('*')
      .maybeSingle();

    const resolved = (inserted as Profile | null) ?? null;
    setProfile(resolved);
    return resolved;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setIsLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const currentSession = data.session;
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      if (currentSession?.user) {
        await loadOrSyncProfile(currentSession.user);
      } else {
        setProfile(null);
      }
      if (mounted) setIsLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        void loadOrSyncProfile(nextSession.user);
      } else {
        setProfile(null);
      }
      setIsLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadOrSyncProfile]);

  const signUpCustomer = async (params: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
  }): Promise<SignUpResult> => {
    const client = ensureConfigured();

    const { data, error } = await client.auth.signUp({
      email: params.email.trim(),
      password: params.password,
      options: {
        emailRedirectTo: `${window.location.origin}/login`,
        data: {
          full_name: params.fullName.trim(),
          phone: params.phone.trim(),
        },
      },
    });

    if (error) {
      throw new Error(error.message);
    }

    if (!data.user) {
      throw new Error('Registration did not complete. Please verify your details and try again.');
    }

    // Supabase returns empty identities array when email is already registered with email confirmation on
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('An account with this email address already exists. Please sign in instead.');
    }

    if (data.session) {
      await loadOrSyncProfile(data.user);
      return { requiresEmailVerification: false };
    }

    return { requiresEmailVerification: true };
  };

  const signIn = async (params: { email: string; password: string }): Promise<Profile | null> => {
    const client = ensureConfigured();

    const { data, error } = await client.auth.signInWithPassword({
      email: params.email.trim(),
      password: params.password,
    });

    if (error) {
      throw new Error(error.message);
    }

    if (!data.user) {
      throw new Error('Unable to establish authenticated session.');
    }

    return await loadOrSyncProfile(data.user);
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    setSession(null);
    setUser(null);
    setProfile(null);
  };

  const sendPasswordResetEmail = async (email: string) => {
    const client = ensureConfigured();
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw new Error(error.message);
  };

  const updateUserPassword = async (newPassword: string) => {
    const client = ensureConfigured();
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
  };

  const updateCustomerProfile = async (params: { fullName: string; phone: string }) => {
    const client = ensureConfigured();
    if (!user) throw new Error('You must be signed in to update your profile.');

    const { data, error } = await client
      .from('profiles')
      .update({
        full_name: params.fullName.trim(),
        phone: params.phone.trim(),
      })
      .eq('id', user.id)
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    setProfile(data as Profile);
  };

  const refreshProfile = async () => {
    if (!user) return null;
    return await loadOrSyncProfile(user);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        isLoading,
        isAuthenticated: Boolean(user && session),
        isAdmin: Boolean(profile?.role === 'admin' && profile?.is_active),
        isConfigured: isSupabaseConfigured,
        signUpCustomer,
        signIn,
        signOut,
        sendPasswordResetEmail,
        updateUserPassword,
        updateCustomerProfile,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
