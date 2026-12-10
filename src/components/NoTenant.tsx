import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAuth } from './AuthProvider';

/** Shown to a signed-in user who is not a member of any tenant yet. */
export function NoTenant() {
  const { user, signOut } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-4">
      <Card className="w-full max-w-md bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">No workspace yet</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-slate-300">
          <p>
            {user?.email} is signed in but has not been added to an organisation. Ask your
            administrator to add you.
          </p>
          <Button variant="outline" onClick={() => void signOut()}>Sign out</Button>
        </CardContent>
      </Card>
    </div>
  );
}
