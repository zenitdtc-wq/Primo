import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { fetchMyVenues, type MyVenueSummary } from '@/lib/myVenues';
import { useLocale } from '@/i18n/LocaleProvider';
import type { SupportedLocale } from '@/i18n/messages';

export interface UserProfile {
  id: string;
  display_name: string;
  chat_display_name?: string | null;
  chat_turnstile_verified_at?: string | null;
  created_at?: string;
  phone: string | null;
  birth_date: string | null;
  birth_date_locked: boolean;
  locale: SupportedLocale;
  is_admin: boolean;
}

export type AalLevel = 'aal1' | 'aal2' | null;

interface AuthContextValue {
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  myVenues: MyVenueSummary[];
  myVenuesLoaded: boolean;
  aal: AalLevel;
  nextAal: AalLevel;
  refreshAuth: () => Promise<void>;
  signOut: (scope?: 'local' | 'global') => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  loading: true,
  session: null,
  user: null,
  profile: null,
  myVenues: [],
  myVenuesLoaded: false,
  aal: null,
  nextAal: null,
  refreshAuth: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const { setLocale } = useLocale();
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [myVenues, setMyVenues] = useState<MyVenueSummary[]>([]);
  const [myVenuesLoaded, setMyVenuesLoaded] = useState(false);
  const [aal, setAal] = useState<AalLevel>(null);
  const [nextAal, setNextAal] = useState<AalLevel>(null);

  const loadUserDetails = useCallback(
    async (activeSession: Session | null) => {
      if (!activeSession?.user || !isSupabaseConfigured) {
        setProfile(null);
        setMyVenues([]);
        setMyVenuesLoaded(true);
        setAal(null);
        setNextAal(null);
        return;
      }

      const [profileRes, aalRes, venuesList] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, display_name, chat_display_name, chat_turnstile_verified_at, created_at, phone, birth_date, birth_date_locked, locale, is_admin')
          .eq('id', activeSession.user.id)
          .maybeSingle(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        fetchMyVenues(),
      ]);

      setMyVenues(venuesList);
      setMyVenuesLoaded(true);

      if (!profileRes.error && profileRes.data) {
        const p = profileRes.data as UserProfile;
        setProfile(p);
        if (p.locale === 'nl-BE' || p.locale === 'en') {
          setLocale(p.locale);
        }
      } else {
        setProfile(null);
      }

      if (!aalRes.error && aalRes.data) {
        const toAal = (v: string | null): AalLevel => (v === 'aal2' ? 'aal2' : v === 'aal1' ? 'aal1' : null);
        setAal(toAal(aalRes.data.currentLevel));
        setNextAal(toAal(aalRes.data.nextLevel));
      } else {
        setAal('aal1');
        setNextAal('aal1');
      }
    },
    [setLocale],
  );

  const refreshAuth = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    const { data } = await supabase.auth.getSession();
    setSession(data.session ?? null);
    await loadUserDetails(data.session ?? null);
    setLoading(false);
  }, [loadUserDetails]);

  useEffect(() => {
    void refreshAuth();
    if (!isSupabaseConfigured) return;

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      void loadUserDetails(nextSession);
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [loadUserDetails, refreshAuth]);

  const signOut = useCallback(async (scope: 'local' | 'global' = 'local') => {
    if (!isSupabaseConfigured) return;
    await supabase.auth.signOut({ scope });
    setSession(null);
    setProfile(null);
    setMyVenues([]);
    setMyVenuesLoaded(true);
    setAal(null);
    setNextAal(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      session,
      user: session?.user ?? null,
      profile,
      myVenues,
      myVenuesLoaded,
      aal,
      nextAal,
      refreshAuth,
      signOut,
    }),
    [loading, session, profile, myVenues, myVenuesLoaded, aal, nextAal, refreshAuth, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
