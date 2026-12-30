import { createClient } from '@supabase/supabase-js';

function normalizeSupabaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+(rest|auth|storage|realtime)\/v1.*$/i, '').replace(/\/+$/, '');
  }
}

const rawSupabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  (import.meta.env.NEXT_PUBLIC_SUPABASE_URL as string | undefined) ||
  '';

export const supabaseUrl = normalizeSupabaseUrl(rawSupabaseUrl);
const supabaseAnonKey = (
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  (import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  (import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string | undefined) ||
  ''
).trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl.startsWith('http') && supabaseAnonKey.length > 20,
);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);

export const SUPER_ADMIN_EMAIL = 'opiasadeejay399@gmail.com';

export const signInWithGoogle = async (): Promise<{ url?: string; inIframe?: boolean }> => {
  if (isSupabaseConfigured) {
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
        headers: { apikey: supabaseAnonKey },
        cache: 'no-store',
      });
      if (res.ok) {
        const settings = (await res.json()) as { external?: { google?: boolean } };
        if (settings?.external?.google === false) {
          throw new Error(
            `Google OAuth provider is disabled in Supabase. Turn it ON under Supabase Dashboard > Authentication > Sign In / Providers > Google (Callback URL: ${supabaseUrl}/auth/v1/callback), or sign in using Email & Password below.`,
          );
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Google OAuth provider is disabled')) {
        throw err;
      }
    }
  }

  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : undefined;
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: inIframe,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) throw error;
  return { url: data?.url, inIframe };
};

export const registerWithEmail = async (email: string, password: string, displayName: string) => {
  const emailRedirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : undefined;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: displayName },
      emailRedirectTo,
    },
  });
  if (error) throw error;
  return data;
};

export const loginWithEmail = async (email: string, password: string) => {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw error;
  return data;
};

export const triggerPasswordReset = async (email: string) => {
  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
};

export const triggerEmailVerification = async (email: string) => {
  const emailRedirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : undefined;
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo },
  });
  if (error) throw error;
};

export const changeSupabasePassword = async (newPassword: string) => {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
};

export const logOut = async () => {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
};
