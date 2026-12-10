import { useState, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { ShieldCheck, KeyRound, Trash2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { getSupabase } from '@/lib/supabase';
import { useAuth, hasRole } from '@/components/AuthProvider';

const qrSrc = (qr: string) => (qr.startsWith('data:') ? qr : `data:image/svg+xml;utf8,${encodeURIComponent(qr)}`);
const cleanCode = (v: string) => v.replace(/\D/g, '').slice(0, 6);

async function challengeAndVerify(factorId: string, code: string) {
  const supabase = getSupabase();
  const { data: c, error } = await supabase.auth.mfa.challenge({ factorId });
  if (error) return error.message;
  const { error: vErr } = await supabase.auth.mfa.verify({ factorId, challengeId: c.id, code });
  return vErr ? vErr.message : null;
}

function CodeInput({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <Input
      id="totp-code"
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="123456"
      value={value}
      onChange={(e) => onChange(cleanCode(e.target.value))}
      disabled={disabled}
      className="tracking-[0.4em] text-center text-lg font-mono"
      aria-label="6-digit code from your authenticator app"
    />
  );
}

/** Adds an authenticator app: QR code, manual key, then a first code to confirm. */
export function TotpEnrol({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    const supabase = getSupabase();
    // A half-finished enrolment from an earlier attempt would block a new one with the same name.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const f of existing?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16).replace('T', ' ')}` });
    setBusy(false);
    if (error || !data) return toast.error(error?.message ?? 'Could not start set-up');
    setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };

  const confirm = async () => {
    if (!factor || code.length !== 6) return;
    setBusy(true);
    const err = await challengeAndVerify(factor.id, code);
    setBusy(false);
    if (err) {
      setCode('');
      return toast.error('That code did not match. Wait for the next code and try again.');
    }
    toast.success('Two-factor sign-in is on for your account');
    onDone();
  };

  if (!factor) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-slate-300">
          You need an authenticator app on your phone, such as Microsoft Authenticator, Google Authenticator, 1Password or Authy.
        </p>
        <div className="flex gap-2">
          <Button onClick={start} disabled={busy}>{busy ? 'Starting…' : 'Set up authenticator app'}</Button>
          {onCancel && <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <ol className="list-decimal pl-5 text-sm text-slate-300 space-y-1">
        <li>In your authenticator app, add an account and scan this code.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <div className="flex flex-col sm:flex-row gap-4 items-start">
        <img src={qrSrc(factor.qr)} alt="QR code for your authenticator app" className="h-44 w-44 rounded bg-white p-2" />
        <div className="space-y-2 text-sm">
          <p className="text-slate-400">Can't scan it? Enter this key instead:</p>
          <code className="block break-all rounded bg-slate-900 px-2 py-1 text-slate-100 select-all">{factor.secret}</code>
        </div>
      </div>
      <div className="space-y-2 max-w-xs">
        <Label htmlFor="totp-code">Code from the app</Label>
        <CodeInput value={code} onChange={setCode} disabled={busy} />
      </div>
      <div className="flex gap-2">
        <Button onClick={confirm} disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Turn on'}</Button>
        {onCancel && <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>}
      </div>
    </div>
  );
}

/** Asks for the current code when the account has an authenticator. */
export function TotpChallenge({ factorId, onDone }: { factorId: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) return;
    setBusy(true);
    const err = await challengeAndVerify(factorId, code);
    setBusy(false);
    if (err) {
      setCode('');
      return toast.error('That code did not match. Wait for the next code and try again.');
    }
    onDone();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="totp-code" className="text-blue-400">6-digit code from your authenticator app</Label>
        <CodeInput value={code} onChange={setCode} disabled={busy} />
      </div>
      <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700" disabled={busy || code.length !== 6}>
        {busy ? 'Checking…' : 'Verify'}
      </Button>
    </form>
  );
}

function GateShell({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const { signOut, user } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-4">
      <Card className="w-full max-w-lg bg-slate-800/50 border-slate-700 backdrop-blur-sm text-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-blue-400" />{title}</CardTitle>
          <CardDescription className="text-slate-400">{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {children}
          <div className="flex justify-between text-sm text-slate-400 pt-2">
            <span>{user?.email}</span>
            <button type="button" className="hover:text-white" onClick={() => void signOut()}>Sign out</button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Stands between sign-in and the app. Asks for the authenticator code when the account has
 * one, and makes users set one up when an organisation (or platform admin status) requires it.
 */
export function MfaGate({ children }: { children: ReactNode }) {
  const { user, mfa, refreshMfa } = useAuth();
  const { pathname } = useLocation();
  if (!user || mfa.currentLevel === null || mfa.currentLevel === 'aal2') return <>{children}</>;

  if (mfa.factors.length > 0 && mfa.nextLevel === 'aal2') {
    return (
      <GateShell title="Two-factor sign-in" description="Enter the code from your authenticator app to finish signing in.">
        <TotpChallenge factorId={mfa.factors[0].id} onDone={() => void refreshMfa()} />
      </GateShell>
    );
  }
  // Invited people choose their password first, then set up the authenticator.
  if (mfa.required && pathname !== '/welcome' && pathname !== '/reset-password') {
    const who = mfa.requiredBy.length ? mfa.requiredBy.join(', ') : 'Aegis platform administration';
    return (
      <GateShell title="Set up two-factor sign-in" description={`${who} requires two-factor sign-in. Set it up once to continue.`}>
        <TotpEnrol onDone={() => void refreshMfa()} />
      </GateShell>
    );
  }
  return <>{children}</>;
}

/** Configuration tab: the user's own authenticators, and the owner's organisation-wide requirement. */
export function SignInSecurity() {
  const { user, mfa, refreshMfa, currentTenant, refreshTenants } = useAuth();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const isOwner = hasRole(currentTenant?.role, 'owner');
  const requireMfa = !!currentTenant?.require_mfa;

  const remove = async (factorId: string) => {
    if (mfa.factors.length === 1 && mfa.required) {
      return toast.error('Your organisation requires two-factor sign-in. Add another authenticator before removing this one.');
    }
    setBusy(true);
    const { error } = await getSupabase().auth.mfa.unenroll({ factorId });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Authenticator removed');
    await refreshMfa();
  };

  const toggle = async (next: boolean) => {
    if (!currentTenant) return;
    setBusy(true);
    const { error } = await getSupabase().rpc('set_require_mfa', { p_tenant: currentTenant.tenant_id, p_required: next });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(next ? 'Everyone in this organisation now needs two-factor sign-in' : 'Two-factor sign-in is now optional');
    await refreshTenants();
  };

  return (
    <Card className="bg-slate-800/50 border-slate-700 text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5 text-blue-400" />Sign-in security</CardTitle>
        <CardDescription className="text-slate-400">
          Two-factor sign-in for {user?.email}: a code from an authenticator app after your password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {mfa.factors.length > 0 ? (
          <ul className="space-y-2">
            {mfa.factors.map((f) => (
              <li key={f.id} className="flex items-center justify-between rounded border border-slate-700 px-3 py-2 text-sm">
                <span>
                  <ShieldCheck className="inline h-4 w-4 mr-1 text-emerald-400" aria-hidden />
                  {f.friendly_name || 'Authenticator app'}
                  <span className="text-slate-400"> · added {new Date(f.created_at).toLocaleDateString()}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => void remove(f.id)} disabled={busy} aria-label="Remove authenticator">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-300">Two-factor sign-in is off for your account.</p>
        )}
        {adding ? (
          <TotpEnrol onDone={() => { setAdding(false); void refreshMfa(); }} onCancel={() => setAdding(false)} />
        ) : (
          <Button variant="outline" onClick={() => setAdding(true)} disabled={busy}>
            {mfa.factors.length ? 'Add another authenticator' : 'Set up two-factor sign-in'}
          </Button>
        )}

        {isOwner && currentTenant && (
          <div className="flex items-start justify-between gap-4 border-t border-slate-700 pt-4">
            <div className="text-sm">
              <Label htmlFor="require-mfa" className="text-white">Require two-factor sign-in for everyone in {currentTenant.name}</Label>
              <p className="text-slate-400 mt-1">
                Members without an authenticator are asked to set one up at their next sign-in, and see no data until they do.
                {mfa.currentLevel !== 'aal2' && ' Set up your own authenticator first.'}
              </p>
            </div>
            <Switch
              id="require-mfa"
              checked={requireMfa}
              onCheckedChange={(v) => void toggle(v)}
              disabled={busy || (!requireMfa && mfa.currentLevel !== 'aal2')}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
