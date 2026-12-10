import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';

export type TenantRole = 'owner' | 'admin' | 'analyst' | 'viewer';

export interface TenantMembership {
  tenant_id: string;
  name: string;
  slug: string;
  role: TenantRole;
  is_demo: boolean;
  base_currency: 'USD' | 'EUR';
  rollout_status: 'onboarding' | 'active';
  require_mfa?: boolean;
  /** Set when an owner has asked for the organisation to be deleted (after a 14-day grace period). */
  deletion_due_at?: string | null;
  retention_events_days?: number;
  retention_findings_days?: number;
  retention_runs_days?: number;
}

/** Two-factor state of the current session. */
export interface MfaState {
  /** 'aal2' once the authenticator code has been verified in this session. */
  currentLevel: 'aal1' | 'aal2' | null;
  /** 'aal2' when the account has an authenticator, so the session should verify it. */
  nextLevel: 'aal1' | 'aal2' | null;
  /** An organisation of this user (or platform admin status) requires two-factor sign-in. */
  required: boolean;
  requiredBy: string[];
  factors: Array<{ id: string; friendly_name?: string; created_at: string }>;
}
const NO_MFA: MfaState = { currentLevel: null, nextLevel: null, required: false, requiredBy: [], factors: [] };

export interface User {
  id: string;
  email: string;
  /** Display name; the email until profiles exist. */
  username: string;
  /** Role in the current tenant (from the database, never chosen by the client). */
  role: TenantRole | null;
  tenant_id: string | null;
  isPlatformAdmin: boolean;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  tenants: TenantMembership[];
  currentTenant: TenantMembership | null;
  setCurrentTenantId: (tenantId: string) => void;
  signIn: (email: string, password: string) => Promise<string | null>;
  /** Starts SSO for the email's domain; returns an error message, or redirects to the identity provider. */
  signInWithSso: (email: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<string | null>;
  refreshTenants: () => Promise<void>;
  mfa: MfaState;
  /** Re-reads two-factor state and the tenant list (after enrolling, verifying or removing). */
  refreshMfa: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const TENANT_KEY = 'aegis.currentTenant';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [tenants, setTenants] = useState<TenantMembership[]>([]);
  const [currentTenantId, setCurrentTenantIdState] = useState<string | null>(
    () => localStorage.getItem(TENANT_KEY)
  );

  const [mfa, setMfa] = useState<MfaState>(NO_MFA);

  const loadMfa = useCallback(async (s: Session | null) => {
    if (!s) {
      setMfa(NO_MFA);
      return;
    }
    const supabase = getSupabase();
    const [{ data: level }, { data: status }, { data: factors }] = await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.rpc('mfa_status'),
      supabase.auth.mfa.listFactors(),
    ]);
    const st = (Array.isArray(status) ? status[0] : status) as { required?: boolean; required_by?: string[] } | null;
    setMfa({
      currentLevel: (level?.currentLevel as MfaState['currentLevel']) ?? null,
      nextLevel: (level?.nextLevel as MfaState['nextLevel']) ?? null,
      required: !!st?.required,
      requiredBy: st?.required_by ?? [],
      factors: (factors?.totp ?? []).map((f) => ({ id: f.id, friendly_name: f.friendly_name, created_at: f.created_at })),
    });
  }, []);

  const loadTenants = useCallback(async (s: Session | null) => {
    if (!s) {
      setTenants([]);
      return;
    }
    // SSO accounts join their organisation on first sign-in (no-op for password accounts).
    if (String(s.user.app_metadata?.provider ?? '').startsWith('sso:')) {
      const { error: claimErr } = await getSupabase().rpc('claim_sso_membership');
      if (claimErr) console.error('SSO membership check failed', claimErr);
    }
    const { data, error } = await getSupabase().rpc('my_tenants');
    if (error) {
      console.error('Failed to load tenants', error);
      setTenants([]);
      return;
    }
    setTenants((data ?? []) as TenantMembership[]);
  }, []);

  useEffect(() => {
    const supabase = getSupabase();
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await Promise.all([loadTenants(data.session), loadMfa(data.session)]);
      if (active) setIsLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      // Defer the RPC so it does not run inside the auth callback.
      setTimeout(() => {
        void loadTenants(s);
        void loadMfa(s);
      }, 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadTenants, loadMfa]);

  const currentTenant = useMemo(
    () => tenants.find((t) => t.tenant_id === currentTenantId) ?? tenants[0] ?? null,
    [tenants, currentTenantId]
  );

  const setCurrentTenantId = useCallback((tenantId: string) => {
    localStorage.setItem(TENANT_KEY, tenantId);
    setCurrentTenantIdState(tenantId);
  }, []);

  const user: User | null = useMemo(() => {
    if (!session) return null;
    const email = session.user.email ?? '';
    return {
      id: session.user.id,
      email,
      username: email,
      role: currentTenant?.role ?? null,
      tenant_id: currentTenant?.tenant_id ?? null,
      // As in the database: platform admin rights need a two-factor session.
      isPlatformAdmin: session.user.app_metadata?.platform_admin === true && mfa.currentLevel === 'aal2',
    };
  }, [session, currentTenant, mfa.currentLevel]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    return error ? error.message : null;
  }, []);

  const signInWithSso = useCallback(async (email: string) => {
    const domain = email.split('@')[1]?.toLowerCase();
    if (!domain) return 'Enter your work email address';
    const { data, error } = await getSupabase().auth.signInWithSSO({ domain, options: { redirectTo: window.location.origin } });
    if (error || !data?.url) return 'Single sign-on is not set up for that email domain. Sign in with your password, or ask your administrator.';
    window.location.assign(data.url);
    return null;
  }, []);

  const signOut = useCallback(async () => {
    await getSupabase().auth.signOut();
    localStorage.removeItem(TENANT_KEY);
    setTenants([]);
    setMfa(NO_MFA);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return error ? error.message : null;
  }, []);

  const refreshTenants = useCallback(() => loadTenants(session), [loadTenants, session]);
  const refreshMfa = useCallback(async () => {
    const { data } = await getSupabase().auth.getSession();
    setSession(data.session);
    await Promise.all([loadTenants(data.session), loadMfa(data.session)]);
  }, [loadTenants, loadMfa]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isLoading,
        tenants,
        currentTenant,
        setCurrentTenantId,
        signIn,
        signInWithSso,
        signOut,
        sendPasswordReset,
        refreshTenants,
        mfa,
        refreshMfa,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

/** Role helper matching the database's app.has_role ordering. */
const RANK: Record<TenantRole, number> = { owner: 4, admin: 3, analyst: 2, viewer: 1 };
export function hasRole(role: TenantRole | null | undefined, min: TenantRole) {
  return !!role && RANK[role] >= RANK[min];
}
