export interface User {
  id: string;
  username: string;
  email: string;
  tenant_id: string;
  tenantId?: string; // Make optional for compatibility
  role: 'user' | 'admin' | 'manager' | 'CISO' | 'Security_Analyst' | 'IT_Admin' | 'Auditor' | 'Read_Only';
  permissions?: string[];
  jwt_scopes?: string[];
  created_at: string;
}

// eslint-disable-next-line @typescript-eslint/no-namespace
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
      tenant?: {
        tenantId: string;
        userId: string;
        userRole: string;
        permissions: string[];
      };
    }
  }
}

export interface AuthContextType {
  user: User | null;
  signIn: (username: string, password: string, role?: 'user' | 'manager') => Promise<boolean>;
  login: (user: User) => void; // Add login method for compatibility
  signOut: () => Promise<void>;
  isLoading: boolean;
}

export interface Tenant {
  id: string;
  name: string;
  domain: string;
  subscription_tier: string;
  created_at: string;
  updated_at: string;
}

export type UserRole = 'CISO' | 'Security_Analyst' | 'IT_Admin' | 'Auditor' | 'Read_Only';

export const ROLE_PERMISSIONS = {
  CISO: [
    'view_all_data',
    'manage_users',
    'configure_system',
    'export_reports',
    'manage_integrations',
    'view_audit_logs',
    'manage_policies'
  ],
  Security_Analyst: [
    'view_threats',
    'manage_incidents',
    'view_assets',
    'export_reports',
    'view_audit_logs'
  ],
  IT_Admin: [
    'manage_integrations',
    'configure_system',
    'manage_users',
    'view_audit_logs'
  ],
  Auditor: [
    'view_audit_logs',
    'export_reports',
    'view_compliance_data'
  ],
  Read_Only: [
    'view_dashboard',
    'view_reports'
  ]
};

export const JWT_SCOPES = {
  CISO: ['admin', 'read', 'write', 'delete', 'manage'],
  Security_Analyst: ['read', 'write', 'incidents'],
  IT_Admin: ['read', 'write', 'system', 'users'],
  Auditor: ['read', 'audit', 'compliance'],
  Read_Only: ['read']
};