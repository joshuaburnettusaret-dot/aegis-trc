import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/components/AuthProvider';
import { LoginForm } from '@/components/LoginForm';
import Dashboard from '@/pages/Index';
import ManagementConsole from '@/pages/ManagementConsole';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { TrustPage } from '@/components/pages/TrustPage';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';

function AppRoutes() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900">
        <div className="text-white text-lg">Loading...</div>
      </div>
    );
  }

  // Public routes that don't require authentication
  return (
    <Routes>
      <Route path="/trust" element={<TrustPage />} />
      {!user ? (
        <Route path="*" element={<LoginForm />} />
      ) : (
        <>
          {user.role === 'admin' && (
            <>
              <Route path="/admin" element={<AdminDashboard />} />
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </>
          )}
          {user.role === 'manager' && (
            <>
              <Route path="/management" element={<ManagementConsole />} />
              <Route path="*" element={<Navigate to="/management" replace />} />
            </>
          )}
          {user.role === 'user' && (
            <>
              <Route path="/" element={<Dashboard />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </>
          )}
        </>
      )}
    </Routes>
  );
}

function App() {
  return (
    <TooltipProvider>
      <AuthProvider>
        <Router>
          <AppRoutes />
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
  );
}

export default App;