import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from './AuthProvider';
import { toast } from 'sonner';
import { IS_PREVIEW } from '@/lib/supabase';

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<'signin' | 'reset' | 'sso'>('signin');
  const { signIn, sendPasswordReset, signInWithSso } = useAuth();
  const navigate = useNavigate();

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('Enter your email and password');
      return;
    }
    setSubmitting(true);
    const error = await signIn(email.trim(), password);
    setSubmitting(false);
    if (error) toast.error('Sign-in failed. Check your email and password.');
  };

  const handleSso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes('@')) {
      toast.error('Enter your work email address');
      return;
    }
    setSubmitting(true);
    const error = await signInWithSso(email.trim());
    if (error) {
      setSubmitting(false);
      toast.error(error);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      toast.error('Enter your email');
      return;
    }
    setSubmitting(true);
    await sendPasswordReset(email.trim());
    setSubmitting(false);
    // Same message whether or not the account exists.
    toast.success('If that account exists, a reset link is on its way.');
    setMode('signin');
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-4">
      <Card className="w-full max-w-md bg-slate-800/50 border-slate-700 backdrop-blur-sm">
        <CardHeader className="text-center">
          <div className="flex items-center justify-center space-x-2 mb-4">
            <img src="/assets/icononly_transparent_nobuffer.png" alt="Aegis TRC Logo" className="h-8 w-8" />
            <h1 className="text-2xl font-bold text-white">Aegis TRC</h1>
          </div>
          <CardTitle className="text-white">{mode === 'signin' ? 'Sign In' : mode === 'sso' ? 'Single sign-on' : 'Reset password'}</CardTitle>
          <CardDescription className="text-slate-400">
            {mode === 'signin' ? 'Access your cyber risk dashboard'
              : mode === 'sso' ? "Sign in with your organisation's account (Microsoft Entra ID, Okta, ...)"
              : 'We will email you a reset link'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={mode === 'signin' ? handleSignIn : mode === 'sso' ? handleSso : handleReset} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-blue-400">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="bg-slate-700/50 border-slate-600 text-white"
                placeholder="you@organisation.org"
                disabled={submitting}
              />
            </div>
            {mode === 'signin' && (
              <div className="space-y-2">
                <Label htmlFor="password" className="text-blue-400">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="bg-slate-700/50 border-slate-600 text-white"
                  disabled={submitting}
                />
              </div>
            )}
            <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700" disabled={submitting}>
              {submitting ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'sso' ? 'Continue' : 'Send reset link'}
            </Button>
          </form>
          {mode === 'signin' && !IS_PREVIEW && (
            <Button type="button" variant="outline" className="w-full mt-3 border-slate-600 text-slate-200 bg-transparent hover:bg-slate-700"
              onClick={() => setMode('sso')} disabled={submitting}>
              Sign in with single sign-on (SSO)
            </Button>
          )}

          {IS_PREVIEW && (
            <p className="mt-3 text-center text-xs text-amber-300">Preview: enter any email and password to view the demo.</p>
          )}
          <div className="mt-4 flex items-center justify-between text-sm">
            <button
              type="button"
              className="text-slate-400 hover:text-white"
              onClick={() => setMode(mode === 'signin' ? 'reset' : 'signin')}
            >
              {mode === 'signin' ? 'Forgot password?' : 'Back to password sign-in'}
            </button>
            <button type="button" className="text-slate-400 hover:text-white" onClick={() => navigate('/trust')}>
              Security
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
