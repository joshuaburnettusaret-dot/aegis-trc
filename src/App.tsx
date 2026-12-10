import { BrowserRouter, MemoryRouter, Routes, Route, Navigate } from 'react-router-dom';
import { IS_PREVIEW } from '@/lib/supabase';

// The preview is hosted at an arbitrary path, so it keeps routes in memory.
const Router = IS_PREVIEW ? MemoryRouter : BrowserRouter;
import { AuthProvider, useAuth } from '@/components/AuthProvider';
import { LoginForm } from '@/components/LoginForm';
import Dashboard from '@/pages/Index';
import { lazy, Suspense } from 'react';
// Rarely visited pages load on demand to keep the main bundle small.
const ManagementConsole = lazy(() => import('@/pages/ManagementConsole'));
const AdminDashboard = lazy(() => import('@/components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const TrustPage = lazy(() => import('@/components/pages/TrustPage').then((m) => ({ default: m.TrustPage })));
import { ResetPassword } from '@/components/ResetPassword';
import { NoTenant } from '@/components/NoTenant';
import { MfaGate } from '@/components/auth/TwoFactor';
import { Toaster } from 'sonner';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } } });
import { TooltipProvider } from '@/components/ui/tooltip';

function AppRoutes() {
  const { user, isLoading, tenants } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900">
        <div className="text-white text-lg">Loading...</div>
      </div>
    );
  }

  return (
    <Suspense fallback={null}>
    <Routes>
      <Route path="/trust" element={<TrustPage />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/welcome" element={user ? <ResetPassword welcome /> : <LoginForm />} />
      {!user ? (
        <Route path="*" element={<LoginForm />} />
      ) : (
        <>
          {/* Vendor-side consoles: platform operators only (app_metadata.platform_admin). */}
          {user.isPlatformAdmin && (
            <>
              <Route path="/admin" element={<AdminDashboard />} />
              <Route path="/management" element={<ManagementConsole />} />
            </>
          )}
          {tenants.length === 0 ? (
            <Route path="*" element={user.isPlatformAdmin ? <Navigate to="/admin" replace /> : <NoTenant />} />
          ) : (
            <>
              <Route path="/" element={<Dashboard />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </>
          )}
        </>
      )}
    </Routes>
    </Suspense>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <AuthProvider>
        <Router>
          {IS_PREVIEW && (
            <div className="bg-amber-500 text-slate-900 text-center text-sm font-medium py-1.5 px-4">
              Preview build: demo data held in your browser. Nothing is saved and no real systems are connected.
            </div>
          )}
          <MfaGate>
            <AppRoutes />
          </MfaGate>
          <Toaster 
            position="top-right"
            toastOptions={{
              style: {
                background: '#1e293b',
                color: '#f1f5f9',
                border: '1px solid #334155'
              }
            }}
          />
        </Router>
      </AuthProvider>
    </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;