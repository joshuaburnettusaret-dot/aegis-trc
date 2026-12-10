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
}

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
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<string | null>;
  refreshTenants: () => Promise<void>;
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

  const loadTenants = useCallback(async (s: Session | null) => {
    if (!s) {
      setTenants([]);
      return;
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
      await loadTenants(data.session);
      if (active) setIsLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      // Defer the RPC so it does not run inside the auth callback.
      setTimeout(() => void loadTenants(s), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadTenants]);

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
      isPlatformAdmin: session.user.app_metadata?.platform_admin === true,
    };
  }, [session, currentTenant]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    return error ? error.message : null;
  }, []);

  const signOut = useCallback(async () => {
    await getSupabase().auth.signOut();
    localStorage.removeItem(TENANT_KEY);
    setTenants([]);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return error ? error.message : null;
  }, []);

  const refreshTenants = useCallback(() => loadTenants(session), [loadTenants, session]);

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
        signOut,
        sendPasswordReset,
        refreshTenants,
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
