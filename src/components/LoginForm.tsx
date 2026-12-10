import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { User, Settings } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { toast } from 'sonner';

export function LoginForm() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [activeTab, setActiveTab] = useState('user');
  const { signIn, isLoading } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent, role: 'user' | 'manager') => {
    e.preventDefault();
    
    if (!username || !password) {
      toast.error('Please enter both username and password');
      return;
    }

    const success = await signIn(username, password, role);
    
    if (!success) {
      toast.error('Invalid credentials');
    }
  };

  const handleTrustPageClick = () => {
    navigate('/trust');
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-4">
      <Card className="w-full max-w-md bg-slate-800/50 border-slate-700 backdrop-blur-sm">
        <CardHeader className="text-center">
          <div className="flex items-center justify-center space-x-2 mb-4">
            <img src="/assets/icononly_transparent_nobuffer.png" alt="Aegis TRC Logo" className="h-8 w-8" />
            <h1 className="text-2xl font-bold text-white">Aegis TRC</h1>
          </div>
          <CardTitle className="text-white">Sign In</CardTitle>
          <CardDescription className="text-slate-400">
            Access your cyber risk dashboard
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="grid w-full grid-cols-2 bg-slate-700/50">
              <TabsTrigger value="user" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
                <User className="h-4 w-4 mr-2" />
                User Login
              </TabsTrigger>
              <TabsTrigger value="manager" className="data-[state=active]:bg-purple-600 data-[state=active]:text-white">
                <Settings className="h-4 w-4 mr-2" />
                Manager Login
              </TabsTrigger>
            </TabsList>

            <TabsContent value="user" className="space-y-4">
              <form onSubmit={(e) => handleSubmit(e, 'user')} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="username" className="text-blue-600">Username</Label>
                  <Input
                    id="username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="bg-slate-700/50 border-slate-600 text-white"
                    placeholder="Enter your username"
                    disabled={isLoading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password" className="text-blue-600">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="bg-slate-700/50 border-slate-600 text-white"
                    placeholder="Enter your password"
                    disabled={isLoading}
                  />
                </div>
                <Button 
                  type="submit" 
                  className="w-full bg-blue-600 hover:bg-blue-700"
                  disabled={isLoading}
                >
                  {isLoading ? 'Signing in...' : 'Sign In to Dashboard'}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="manager" className="space-y-4">
              <form onSubmit={(e) => handleSubmit(e, 'manager')} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="manager-username" className="text-blue-600">Manager Username</Label>
                  <Input
                    id="manager-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="bg-slate-700/50 border-slate-600 text-white"
                    placeholder="Enter manager username"
                    disabled={isLoading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="manager-password" className="text-blue-600">Manager Password</Label>
                  <Input
                    id="manager-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="bg-slate-700/50 border-slate-600 text-white"
                    placeholder="Enter manager password"
                    disabled={isLoading}
                  />
                </div>
                <Button 
                  type="submit" 
                  className="w-full bg-purple-600 hover:bg-purple-700"
                  disabled={isLoading}
                >
                  {isLoading ? 'Signing in...' : 'Access Management Console'}
                </Button>
              </form>
            </TabsContent>
          </Tabs>

          {/* Trust & Compliance Button - Added to match existing button styles */}
          <div className="mt-4">
            <Button 
              onClick={handleTrustPageClick}
              className="w-full bg-slate-600 hover:bg-slate-700 text-white"
            >
              Trust & Compliance
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}