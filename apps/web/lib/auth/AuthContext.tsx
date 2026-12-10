'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { Session, User as SupabaseUser } from '@supabase/supabase-js';
import type { ArtisanProfile, UserRole } from '@craftsure/shared-types';
import {
  getSupabaseBrowserClient,
  signInWithGoogle as initiateGoogleAuth,
  signOut as terminateSession,
} from '../supabase/client';
import { api, ApiClientError } from '../api/client';
import { useCartStore } from '../store/cart';

export interface AuthProfile {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
  avatarUrl?: string | null;
}

export interface SyncedAuthState {
  profile: AuthProfile;
  artisanProfile: ArtisanProfile | null;
}

interface AuthContextType {
  user: SupabaseUser | null;
  session: Session | null;
  profile: AuthProfile | null;
  artisanProfile: ArtisanProfile | null;
  token: string | null;
  isLoading: boolean;
  profileError: string | null;
  isAuthenticated: boolean;
  syncSessionProfile: (jwt: string) => Promise<SyncedAuthState | null>;
  refreshProfile: () => Promise<SyncedAuthState | null>;
  signInWithGoogle: (returnUrl?: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [artisanProfile, setArtisanProfile] = useState<ArtisanProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(() => {
    if (typeof window === 'undefined') return false;
    return !!getSupabaseBrowserClient();
  });

  const latestSyncIdRef = useRef(0);

  /**
   * Synchronizes the authoritative user profile (and artisan application status if applicable)
   * from the backend database. NEVER falls back to client-writable auth metadata or a fake 'buyer' role.
   */
  const syncSessionProfile = useCallback(async (jwt: string): Promise<SyncedAuthState | null> => {
    const syncId = ++latestSyncIdRef.current;

    try {
      const dbUser = await api.getCurrentUser(jwt);
      if (syncId !== latestSyncIdRef.current) {
        return null;
      }

      const syncedProfile: AuthProfile = {
        id: dbUser.id,
        email: dbUser.email,
        role: dbUser.role,
        displayName: dbUser.displayName,
        avatarUrl: dbUser.avatarUrl,
      };

      let syncedArtisan: ArtisanProfile | null = null;
      if (dbUser.role === 'buyer' || dbUser.role === 'artisan') {
        try {
          syncedArtisan = await api.getMyArtisanProfile(jwt);
        } catch (artisanErr) {
          if (artisanErr instanceof ApiClientError && artisanErr.status === 401) {
            throw artisanErr;
          }
          // Fail closed for artisan privileges: leave artisanProfile null on status lookup error
          syncedArtisan = null;
        }
      }

      if (syncId !== latestSyncIdRef.current) {
        return null;
      }

      setProfile(syncedProfile);
      setArtisanProfile(syncedArtisan);
      setProfileError(null);
      useCartStore.getState().syncBuyerSession(syncedProfile.id, syncedProfile.role);
      return { profile: syncedProfile, artisanProfile: syncedArtisan };
    } catch (err) {
      if (syncId !== latestSyncIdRef.current) {
        return null;
      }

      // Security hardening: NEVER trust client-writable authUser.user_metadata
      // and NEVER silently downgrade an admin/artisan to 'buyer' when /api/auth/me fails.
      setProfile(null);
      setArtisanProfile(null);
      useCartStore.getState().syncBuyerSession(null, null);
      setProfileError(
        err instanceof Error
          ? err.message
          : 'Unable to verify your account role with the server.',
      );
      return null;
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<SyncedAuthState | null> => {
    if (!token) {
      return null;
    }
    return syncSessionProfile(token);
  }, [token, syncSessionProfile]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();

    if (!supabase) {
      return;
    }

    let mounted = true;

    // 1. Initial session check
    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      if (!mounted) return;

      setSession(initialSession);
      setUser(initialSession?.user ?? null);
      setToken(initialSession?.access_token ?? null);

      if (initialSession?.access_token && initialSession.user) {
        syncSessionProfile(initialSession.access_token).finally(() => {
          if (mounted) setIsLoading(false);
        });
      } else {
        setProfile(null);
        setArtisanProfile(null);
        setProfileError(null);
        useCartStore.getState().syncBuyerSession(null, null);
        setIsLoading(false);
      }
    });

    // 2. Auth state subscription
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, newSession) => {
      if (!mounted) return;

      setSession(newSession);
      setUser(newSession?.user ?? null);
      setToken(newSession?.access_token ?? null);

      if (newSession?.access_token && newSession.user) {
        await syncSessionProfile(newSession.access_token);
      } else {
        latestSyncIdRef.current++;
        setProfile(null);
        setArtisanProfile(null);
        setProfileError(null);
        useCartStore.getState().syncBuyerSession(null, null);
      }
      if (mounted) {
        setIsLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [syncSessionProfile]);

  const signInWithGoogle = async (returnUrl?: string) => {
    return initiateGoogleAuth(returnUrl);
  };

  const signOut = async () => {
    latestSyncIdRef.current++;
    await terminateSession();
    setUser(null);
    setSession(null);
    setProfile(null);
    setArtisanProfile(null);
    setToken(null);
    setProfileError(null);
    useCartStore.getState().syncBuyerSession(null, null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        artisanProfile,
        token,
        isLoading,
        profileError,
        isAuthenticated: !!profile || !!user,
        syncSessionProfile,
        refreshProfile,
        signInWithGoogle,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    // Return safe default when used outside AuthProvider (e.g., isolated component tests)
    return {
      user: null,
      session: null,
      profile: null,
      artisanProfile: null,
      token: null,
      isLoading: false,
      profileError: null,
      isAuthenticated: false,
      syncSessionProfile: async (jwt: string) => {
        try {
          const dbUser = await api.getCurrentUser(jwt);
          let artisan: ArtisanProfile | null = null;
          if (dbUser.role === 'buyer' || dbUser.role === 'artisan') {
            try {
              artisan = await api.getMyArtisanProfile(jwt);
            } catch (artisanErr) {
              if (artisanErr instanceof ApiClientError && artisanErr.status === 401) {
                return null;
              }
              artisan = null;
            }
          }
          return {
            profile: {
              id: dbUser.id,
              email: dbUser.email,
              role: dbUser.role,
              displayName: dbUser.displayName,
              avatarUrl: dbUser.avatarUrl,
            },
            artisanProfile: artisan,
          };
        } catch {
          return null;
        }
      },
      refreshProfile: async () => null,
      signInWithGoogle: async () => ({
        error: new Error('Auth provider is not initialized.'),
      }),
      signOut: async () => {},
    };
  }
  return context;
}
