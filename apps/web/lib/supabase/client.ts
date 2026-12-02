import { createClient, type SupabaseClient, type Session, type User } from '@supabase/supabase-js';

let supabaseInstance: SupabaseClient | null = null;

/**
 * Returns a singleton Supabase browser client.
 * Returns null if Supabase environment variables are missing (e.g. offline dev).
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') {
    return null;
  }

  if (supabaseInstance) {
    return supabaseInstance;
  }

  const supabaseUrl = process.env['NEXT_PUBLIC_SUPABASE_URL']?.trim();
  const supabaseAnonKey = process.env['NEXT_PUBLIC_SUPABASE_ANON_KEY']?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  try {
    supabaseInstance = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'craftsure-auth-token',
      },
    });
    return supabaseInstance;
  } catch (err) {
    console.warn('[Supabase Client Error] Failed to initialize Supabase client:', err);
    return null;
  }
}

/**
 * Initiates Google OAuth redirect via Supabase Auth.
 */
export async function signInWithGoogle(returnUrl?: string): Promise<{ error: Error | null }> {
  const supabase = getSupabaseBrowserClient();

  if (!supabase) {
    return {
      error: new Error(
        'Google OAuth requires Supabase configuration. Please ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are set.',
      ),
    };
  }

  try {
    const callbackOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const queryParam = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
    const redirectTo = `${callbackOrigin}/auth/callback${queryParam}`;

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          access_type: 'offline',
          prompt: 'select_account',
        },
      },
    });

    if (error) {
      return { error: new Error(error.message) };
    }

    return { error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err : new Error('Unexpected error starting Google OAuth.'),
    };
  }
}

/**
 * Terminates the current Supabase session.
 */
export async function signOut(): Promise<{ error: Error | null }> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return { error: null };
  }

  try {
    const { error } = await supabase.auth.signOut();
    if (error) {
      return { error: new Error(error.message) };
    }
    return { error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err : new Error('Failed to sign out.'),
    };
  }
}

/**
 * Retrieves the current session if available.
 */
export async function getCurrentSession(): Promise<Session | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;

  try {
    const { data } = await supabase.auth.getSession();
    return data.session;
  } catch {
    return null;
  }
}

/**
 * Retrieves the current authenticated user if available.
 */
export async function getCurrentUser(): Promise<User | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;

  try {
    const { data } = await supabase.auth.getUser();
    return data.user;
  } catch {
    return null;
  }
}

/**
 * Signs up a new user using email, password, and full name via Supabase Auth.
 * Security: Under NO circumstance should user role or privileged metadata be sent from the client.
 * All registrations are assigned the default unprivileged 'buyer' role by the backend.
 */
export async function signUpWithPassword(
  email: string,
  password: string,
  fullName?: string,
): Promise<{ data: { user: User | null; session: Session | null }; error: Error | null }> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return {
      data: { user: null, session: null },
      error: new Error('Authentication requires Supabase configuration. Please ensure environment variables are set.'),
    };
  }

  try {
    const callbackOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const emailRedirectTo = callbackOrigin ? `${callbackOrigin}/auth/callback` : undefined;

    const trimmedName = fullName?.trim();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          ...(trimmedName ? { full_name: trimmedName } : {}),
        },
        ...(emailRedirectTo ? { emailRedirectTo } : {}),
      },
    });

    if (error) {
      return { data: { user: null, session: null }, error: new Error(error.message) };
    }
    return { data, error: null };
  } catch (err) {
    return {
      data: { user: null, session: null },
      error: err instanceof Error ? err : new Error('Unexpected error during sign up.'),
    };
  }
}

/**
 * Signs in using email and password via Supabase Auth.
 */
export async function signInWithPassword(
  email: string,
  password: string,
): Promise<{ data: { user: User | null; session: Session | null }; error: Error | null }> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return {
      data: { user: null, session: null },
      error: new Error('Authentication requires Supabase configuration. Please ensure environment variables are set.'),
    };
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return { data: { user: null, session: null }, error: new Error(error.message) };
    }
    return { data, error: null };
  } catch (err) {
    return {
      data: { user: null, session: null },
      error: err instanceof Error ? err : new Error('Unexpected error during sign in.'),
    };
  }
}

/**
 * Initiates password recovery email via Supabase Auth.
 * Redirects the recovery link to the reset-password page through the auth callback.
 */
export async function resetPasswordForEmail(email: string): Promise<{ error: Error | null }> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return {
      error: new Error('Password reset requires Supabase configuration. Please ensure environment variables are set.'),
    };
  }

  try {
    const callbackOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const redirectTo = `${callbackOrigin}/auth/callback?returnUrl=/auth/reset-password`;

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo,
    });

    if (error) {
      return { error: new Error(error.message) };
    }
    return { error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err : new Error('Unexpected error requesting password reset.'),
    };
  }
}

/**
 * Updates the authenticated user's password using an active Supabase recovery session.
 */
export async function updateUserPassword(password: string): Promise<{ error: Error | null }> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return {
      error: new Error('Password update requires an active Supabase recovery session.'),
    };
  }

  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      return { error: new Error(error.message) };
    }
    return { error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err : new Error('Unexpected error updating password.'),
    };
  }
}
