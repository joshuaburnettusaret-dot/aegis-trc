export interface AuditEvent {
  id: string;
  timestamp: string;
  user_id: string;
  username: string;
  tenant_id: string;
  action: AuditAction;
  resource_type: string;
  resource_id: string;
  resource_name?: string;
  old_values?: Record<string, any>;
  new_values?: Record<string, any>;
  ip_address: string;
  user_agent: string;
  session_id: string;
  status: 'success' | 'failure' | 'error';
  error_message?: string;
  metadata?: Record<string, any>;
}

export type AuditAction = 
  | 'CREATE' 
  | 'READ' 
  | 'UPDATE' 
  | 'DELETE' 
  | 'LOGIN' 
  | 'LOGOUT' 
  | 'EXPORT' 
  | 'IMPORT' 
  | 'CONFIGURE' 
  | 'INSTALL' 
  | 'UNINSTALL'
  | 'VALIDATE'
  | 'TEST';

export interface AuditFilter {
  start_date?: string;
  end_date?: string;
  user_id?: string;
  action?: AuditAction;
  resource_type?: string;
  status?: 'success' | 'failure' | 'error';
  search?: string;
}

export interface AuditExportOptions {
  format: 'CSV' | 'PDF';
  filters: AuditFilter;
  include_metadata: boolean;
  date_range: {
    start: string;
    end: string;
  };
}