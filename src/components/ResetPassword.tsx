import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { getSupabase } from '@/lib/supabase';

/** Landing page for password-reset and invite links (the session comes from the link). */
export function ResetPassword({ welcome = false }: { welcome?: boolean }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 12) return toast.error('Use at least 12 characters');
    if (password !== confirm) return toast.error('Passwords do not match');
    setSaving(true);
    const { error } = await getSupabase().auth.updateUser({ password });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(welcome ? 'Your account is ready' : 'Password updated');
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-4">
      <Card className="w-full max-w-md bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">{welcome ? 'Welcome to Aegis TRC' : 'Set a new password'}</CardTitle>
          {welcome && <p className="text-sm text-slate-400">You were invited to join. Choose a password (at least 12 characters) to finish.</p>}
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pw" className="text-blue-400">New password</Label>
              <Input id="pw" type="password" autoComplete="new-password" value={password}
                onChange={(e) => setPassword(e.target.value)} className="bg-slate-700/50 border-slate-600 text-white" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pw2" className="text-blue-400">Confirm password</Label>
              <Input id="pw2" type="password" autoComplete="new-password" value={confirm}
                onChange={(e) => setConfirm(e.target.value)} className="bg-slate-700/50 border-slate-600 text-white" />
            </div>
            <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700" disabled={saving}>
              {saving ? 'Saving…' : 'Save password'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
