import { AuditEvent, AuditAction, AuditFilter, AuditExportOptions } from '@/types/audit';
import { tenantService } from './tenantService';

export class AuditService {
  private static instance: AuditService;
  private auditEvents: AuditEvent[] = [];

  static getInstance(): AuditService {
    if (!AuditService.instance) {
      AuditService.instance = new AuditService();
      AuditService.instance.initializeMockData();
    }
    return AuditService.instance;
  }

  private initializeMockData(): void {
    // Initialize with mock audit events for demonstration
    const currentUser = tenantService.getCurrentUser();
    const tenantId = currentUser?.tenant_id || 'tenant-demo-123';
    
    this.auditEvents = [
      {
        id: '1',
        timestamp: new Date(Date.now() - 3600000).toISOString(),
        user_id: 'user-123',
        username: 'john.doe',
        tenant_id: tenantId,
        action: 'LOGIN',
        resource_type: 'authentication',
        resource_id: 'session-1',
        ip_address: '192.168.1.100',
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        session_id: 'sess-abc123',
        status: 'success'
      },
      {
        id: '2',
        timestamp: new Date(Date.now() - 3000000).toISOString(),
        user_id: 'user-123',
        username: 'john.doe',
        tenant_id: tenantId,
        action: 'READ',
        resource_type: 'threats',
        resource_id: 'threat-456',
        resource_name: 'Malware Detection Alert',
        ip_address: '192.168.1.100',
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        session_id: 'sess-abc123',
        status: 'success'
      },
      {
        id: '3',
        timestamp: new Date(Date.now() - 2400000).toISOString(),
        user_id: 'user-123',
        username: 'john.doe',
        tenant_id: tenantId,
        action: 'UPDATE',
        resource_type: 'assets',
        resource_id: 'asset-789',
        resource_name: 'Web Server',
        old_values: { risk_score: 75 },
        new_values: { risk_score: 85 },
        ip_address: '192.168.1.100',
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        session_id: 'sess-abc123',
        status: 'success'
      },
      {
        id: '4',
        timestamp: new Date(Date.now() - 1800000).toISOString(),
        user_id: 'user-123',
        username: 'john.doe',
        tenant_id: tenantId,
        action: 'INSTALL',
        resource_type: 'integrations',
        resource_id: 'splunk',
        resource_name: 'Splunk Enterprise',
        ip_address: '192.168.1.100',
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        session_id: 'sess-abc123',
        status: 'success'
      },
      {
        id: '5',
        timestamp: new Date(Date.now() - 1200000).toISOString(),
        user_id: 'user-123',
        username: 'john.doe',
        tenant_id: tenantId,
        action: 'EXPORT',
        resource_type: 'reports',
        resource_id: 'report-101',
        resource_name: 'Monthly Security Report',
        metadata: { format: 'PDF', size: '2.4MB' },
        ip_address: '192.168.1.100',
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        session_id: 'sess-abc123',
        status: 'success'
      },
      {
        id: '6',
        timestamp: new Date(Date.now() - 600000).toISOString(),
        user_id: 'user-456',
        username: 'jane.smith',
        tenant_id: tenantId,
        action: 'CREATE',
        resource_type: 'threats',
        resource_id: 'threat-999',
        resource_name: 'New Phishing Campaign',
        new_values: { severity: 'High', status: 'Active' },
        ip_address: '192.168.1.101',
        user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        session_id: 'sess-def456',
        status: 'success'
      }
    ];
  }

  // Log audit event - this would be called for all CRUD operations
  logEvent(
    action: AuditAction,
    resourceType: string,
    resourceId: string,
    resourceName?: string,
    oldValues?: Record<string, any>,
    newValues?: Record<string, any>,
    metadata?: Record<string, any>
  ): void {
    const currentUser = tenantService.getCurrentUser();
    if (!currentUser) return;

    const auditEvent: AuditEvent = {
      id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toISOString(),
      user_id: currentUser.id,
      username: currentUser.username,
      tenant_id: currentUser.tenant_id,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      resource_name: resourceName,
      old_values: oldValues,
      new_values: newValues,
      ip_address: this.getClientIP(),
      user_agent: navigator.userAgent,
      session_id: this.getSessionId(),
      status: 'success',
      metadata
    };

    this.auditEvents.unshift(auditEvent);
  }

  // Get audit logs with filtering
  async getAuditLogs(filters: AuditFilter = {}): Promise<AuditEvent[]> {
    const currentUser = tenantService.getCurrentUser();
    if (!currentUser) return [];

    let filteredEvents = this.auditEvents.filter(event => 
      event.tenant_id === currentUser.tenant_id
    );

    // Apply filters
    if (filters.start_date) {
      filteredEvents = filteredEvents.filter(event => 
        new Date(event.timestamp) >= new Date(filters.start_date!)
      );
    }

    if (filters.end_date) {
      filteredEvents = filteredEvents.filter(event => 
        new Date(event.timestamp) <= new Date(filters.end_date!)
      );
    }

    if (filters.user_id) {
      filteredEvents = filteredEvents.filter(event => 
        event.user_id === filters.user_id
      );
    }

    if (filters.action) {
      filteredEvents = filteredEvents.filter(event => 
        event.action === filters.action
      );
    }

    if (filters.resource_type) {
      filteredEvents = filteredEvents.filter(event => 
        event.resource_type === filters.resource_type
      );
    }

    if (filters.status) {
      filteredEvents = filteredEvents.filter(event => 
        event.status === filters.status
      );
    }

    if (filters.search) {
      const searchTerm = filters.search.toLowerCase();
      filteredEvents = filteredEvents.filter(event => 
        event.username.toLowerCase().includes(searchTerm) ||
        event.resource_name?.toLowerCase().includes(searchTerm) ||
        event.resource_type.toLowerCase().includes(searchTerm) ||
        event.action.toLowerCase().includes(searchTerm)
      );
    }

    return filteredEvents;
  }

  // Export audit logs
  async exportAuditLogs(options: AuditExportOptions): Promise<{ success: boolean; data?: string; filename?: string }> {
    try {
      const logs = await this.getAuditLogs(options.filters);
      
      if (options.format === 'CSV') {
        const csvData = this.generateCSV(logs, options.include_metadata);
        const filename = `audit_logs_${options.date_range.start}_to_${options.date_range.end}.csv`;
        return { success: true, data: csvData, filename };
      } else if (options.format === 'PDF') {
        const pdfData = this.generatePDFContent(logs, options.include_metadata);
        const filename = `audit_logs_${options.date_range.start}_to_${options.date_range.end}.pdf`;
        return { success: true, data: pdfData, filename };
      }

      return { success: false };
    } catch {
      return { success: false };
    }
  }

  private generateCSV(logs: AuditEvent[], includeMetadata: boolean): string {
    const headers = [
      'Timestamp',
      'User',
      'Action',
      'Resource Type',
      'Resource Name',
      'Status',
      'IP Address'
    ];

    if (includeMetadata) {
      headers.push('Old Values', 'New Values', 'Metadata');
    }

    const csvRows = [headers.join(',')];

    logs.forEach(log => {
      const row = [
        log.timestamp,
        log.username,
        log.action,
        log.resource_type,
        log.resource_name || '',
        log.status,
        log.ip_address
      ];

      if (includeMetadata) {
        row.push(
          JSON.stringify(log.old_values || ''),
          JSON.stringify(log.new_values || ''),
          JSON.stringify(log.metadata || '')
        );
      }

      csvRows.push(row.map(field => `"${field}"`).join(','));
    });

    return csvRows.join('\n');
  }

  private generatePDFContent(logs: AuditEvent[], includeMetadata: boolean): string {
    // In a real implementation, this would generate actual PDF content
    // For demo purposes, return formatted text content
    let content = 'AUDIT TRAIL REPORT\n';
    content += '==================\n\n';
    content += `Generated: ${new Date().toISOString()}\n`;
    content += `Total Events: ${logs.length}\n\n`;

    logs.forEach((log, index) => {
      content += `${index + 1}. ${log.timestamp}\n`;
      content += `   User: ${log.username}\n`;
      content += `   Action: ${log.action}\n`;
      content += `   Resource: ${log.resource_type} - ${log.resource_name || log.resource_id}\n`;
      content += `   Status: ${log.status}\n`;
      content += `   IP: ${log.ip_address}\n`;
      
      if (includeMetadata && (log.old_values || log.new_values || log.metadata)) {
        if (log.old_values) content += `   Old Values: ${JSON.stringify(log.old_values)}\n`;
        if (log.new_values) content += `   New Values: ${JSON.stringify(log.new_values)}\n`;
        if (log.metadata) content += `   Metadata: ${JSON.stringify(log.metadata)}\n`;
      }
      
      content += '\n';
    });

    return content;
  }

  private getClientIP(): string {
    // In a real implementation, this would get the actual client IP
    return '192.168.1.100';
  }

  private getSessionId(): string {
    // In a real implementation, this would get the actual session ID
    return sessionStorage.getItem('session_id') || 'sess-' + Math.random().toString(36).substr(2, 9);
  }

  // Get audit statistics
  async getAuditStats(): Promise<{
    total_events: number;
    events_today: number;
    top_actions: { action: string; count: number }[];
    top_users: { username: string; count: number }[];
  }> {
    const logs = await this.getAuditLogs();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const eventsToday = logs.filter(log => 
      new Date(log.timestamp) >= today
    ).length;

    // Count actions
    const actionCounts: Record<string, number> = {};
    const userCounts: Record<string, number> = {};

    logs.forEach(log => {
      actionCounts[log.action] = (actionCounts[log.action] || 0) + 1;
      userCounts[log.username] = (userCounts[log.username] || 0) + 1;
    });

    const topActions = Object.entries(actionCounts)
      .map(([action, count]) => ({ action, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const topUsers = Object.entries(userCounts)
      .map(([username, count]) => ({ username, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      total_events: logs.length,
      events_today: eventsToday,
      top_actions: topActions,
      top_users: topUsers
    };
  }
}

export const auditService = AuditService.getInstance();