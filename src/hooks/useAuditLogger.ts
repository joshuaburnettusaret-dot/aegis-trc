import { useCallback } from 'react';
import { auditLogger } from '@/services/audit/AuditLogger';
import { useAuth } from '@/components/AuthProvider';

export interface UseAuditLoggerReturn {
  logLogin: (success: boolean, errorMessage?: string) => Promise<void>;
  logConfigChange: (resource: string, oldValue: any, newValue: any, success: boolean) => Promise<void>;
  logTierChange: (oldTier: string, newTier: string, success: boolean) => Promise<void>;
  logWebhookFailure: (source: string, endpoint: string, errorCode: string, errorMessage: string, duration: number) => Promise<void>;
  logQuantJob: (jobId: string, jobType: string, duration: number, success: boolean, errorMessage?: string) => Promise<void>;
}

/**
 * React hook for audit logging with automatic user context
 */
export const useAuditLogger = (): UseAuditLoggerReturn => {
  const { user } = useAuth();

  const logLogin = useCallback(async (success: boolean, errorMessage?: string) => {
    if (!user) return;
    
    await auditLogger.logLogin(
      user.username || 'unknown',
      (user as any).tenant_id || 'unknown',
      'unknown',
      window.location.hostname,
      navigator.userAgent,
      success,
      errorMessage
    );
  }, [user]);

  const logConfigChange = useCallback(async (resource: string, oldValue: any, newValue: any, success: boolean) => {
    if (!user) return;
    
    await auditLogger.logConfigChange(
      user.username || 'unknown',
      (user as any).tenant_id || 'unknown',
      resource,
      oldValue,
      newValue,
      success
    );
  }, [user]);

  const logTierChange = useCallback(async (oldTier: string, newTier: string, success: boolean) => {
    if (!user) return;
    
    await auditLogger.logTierChange(
      user.username || 'unknown',
      (user as any).tenant_id || 'unknown',
      oldTier,
      newTier,
      success
    );
  }, [user]);

  const logWebhookFailure = useCallback(async (source: string, endpoint: string, errorCode: string, errorMessage: string, duration: number) => {
    await auditLogger.logWebhookFailure(source, endpoint, errorCode, errorMessage, duration);
  }, []);

  const logQuantJob = useCallback(async (jobId: string, jobType: string, duration: number, success: boolean, errorMessage?: string) => {
    await auditLogger.logQuantJob(jobId, jobType, duration, success, errorMessage);
  }, []);

  return {
    logLogin,
    logConfigChange,
    logTierChange,
    logWebhookFailure,
    logQuantJob
  };
};

export default useAuditLogger;