import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Calendar, Download, Search, FileText, BarChart3, Eye, Filter, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import { AuditEvent, AuditAction, AuditFilter } from '@/types/audit';
import { auditService } from '@/services/auditService';
import { toast } from 'sonner';

export function UnifiedAuditTrail() {
  const [auditLogs, setAuditLogs] = useState<AuditEvent[]>([]);
  const [filteredLogs, setFilteredLogs] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<AuditFilter>({});
  const [auditStats, setAuditStats] = useState({
    total_events: 0,
    events_today: 0,
    top_actions: [] as { action: string; count: number }[],
    top_users: [] as { username: string; count: number }[]
  });
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);
  const [exportFormat, setExportFormat] = useState<'CSV' | 'PDF'>('CSV');
  const [isExporting, setIsExporting] = useState(false);

  const actions: AuditAction[] = ['CREATE', 'READ', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT', 'EXPORT', 'IMPORT', 'CONFIGURE', 'INSTALL', 'UNINSTALL', 'VALIDATE', 'TEST'];
  const resourceTypes = ['authentication', 'threats', 'assets', 'reports', 'integrations', 'users', 'configurations'];

  useEffect(() => {
    loadAuditData();
  }, []);

  useEffect(() => {
    applyFilters();
  }, [auditLogs, filters]);

  const loadAuditData = async () => {
    try {
      setLoading(true);
      const [logs, stats] = await Promise.all([
        auditService.getAuditLogs(),
        auditService.getAuditStats()
      ]);
      setAuditLogs(logs);
      setAuditStats(stats);
    } catch {
      toast.error('Failed to load audit data');
    } finally {
      setLoading(false);
    }
  };

  const applyFilters = async () => {
    try {
      const filtered = await auditService.getAuditLogs(filters);
      setFilteredLogs(filtered);
    } catch {
      toast.error('Failed to apply filters');
    }
  };

  const handleFilterChange = (key: keyof AuditFilter, value: string) => {
    setFilters(prev => ({
      ...prev,
      [key]: value || undefined
    }));
  };

  const clearFilters = () => {
    setFilters({});
  };

  const handleExport = async () => {
    setIsExporting(true);
    toast.info(`Exporting audit logs as ${exportFormat}...`);

    try {
      const result = await auditService.exportAuditLogs({
        format: exportFormat,
        filters,
        include_metadata: true,
        date_range: {
          start: filters.start_date || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
          end: filters.end_date || new Date().toISOString().split('T')[0]
        }
      });

      if (result.success && result.data && result.filename) {
        // Create download link
        const blob = new Blob([result.data], { 
          type: exportFormat === 'CSV' ? 'text/csv' : 'application/pdf' 
        });
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = result.filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);

        toast.success(`Audit logs exported successfully as ${exportFormat}`);
      } else {
        toast.error('Export failed');
      }
    } catch {
      toast.error('Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'success':
        return <CheckCircle className="h-4 w-4 text-green-400" />;
      case 'failure':
        return <XCircle className="h-4 w-4 text-red-400" />;
      case 'error':
        return <AlertCircle className="h-4 w-4 text-yellow-400" />;
      default:
        return <AlertCircle className="h-4 w-4 text-slate-400" />;
    }
  };

  const getActionColor = (action: AuditAction) => {
    const colors: Record<AuditAction, string> = {
      CREATE: 'bg-green-500/20 text-green-400 border-green-500',
      READ: 'bg-blue-500/20 text-blue-400 border-blue-500',
      UPDATE: 'bg-yellow-500/20 text-yellow-400 border-yellow-500',
      DELETE: 'bg-red-500/20 text-red-400 border-red-500',
      LOGIN: 'bg-purple-500/20 text-purple-400 border-purple-500',
      LOGOUT: 'bg-purple-500/20 text-purple-400 border-purple-500',
      EXPORT: 'bg-orange-500/20 text-orange-400 border-orange-500',
      IMPORT: 'bg-orange-500/20 text-orange-400 border-orange-500',
      CONFIGURE: 'bg-cyan-500/20 text-cyan-400 border-cyan-500',
      INSTALL: 'bg-indigo-500/20 text-indigo-400 border-indigo-500',
      UNINSTALL: 'bg-pink-500/20 text-pink-400 border-pink-500',
      VALIDATE: 'bg-teal-500/20 text-teal-400 border-teal-500',
      TEST: 'bg-lime-500/20 text-lime-400 border-lime-500'
    };
    return colors[action] || 'bg-slate-500/20 text-slate-400 border-slate-500';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Unified Audit Trail</h2>
          <p className="text-slate-400">Centralized user and system actions for compliance exports</p>
        </div>
        <div className="flex items-center space-x-4">
          <Badge variant="outline" className="border-green-500 text-green-400">
            <FileText className="h-3 w-3 mr-1" />
            100% CRUD Logged
          </Badge>
          <Badge variant="outline" className="border-blue-500 text-blue-400">
            <Calendar className="h-3 w-3 mr-1" />
            {auditStats.events_today} Today
          </Badge>
        </div>
      </div>

      {/* Main Content */}
      <Tabs defaultValue="logs" className="space-y-6">
        <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
          <TabsTrigger value="logs" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Audit Logs
          </TabsTrigger>
          <TabsTrigger value="evidence" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Evidence Viewer
          </TabsTrigger>
          <TabsTrigger value="analytics" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Analytics
          </TabsTrigger>
          <TabsTrigger value="export" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Export
          </TabsTrigger>
        </TabsList>

        <TabsContent value="logs" className="space-y-6">
          {/* Filters */}
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center">
                <Filter className="h-5 w-5 mr-2" />
                Filters
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="space-y-2">
                  <Label className="text-blue-600">Search</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder="Search logs..."
                      value={filters.search || ''}
                      onChange={(e) => handleFilterChange('search', e.target.value)}
                      className="pl-10 bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-blue-600">Action</Label>
                  <Select value={filters.action || 'all'} onValueChange={(value) => handleFilterChange('action', value === 'all' ? '' : value)}>
                    <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                      <SelectValue placeholder="All actions" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      <SelectItem value="all">All actions</SelectItem>
                      {actions.map(action => (
                        <SelectItem key={action} value={action}>{action}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-blue-600">Resource Type</Label>
                  <Select value={filters.resource_type || 'all'} onValueChange={(value) => handleFilterChange('resource_type', value === 'all' ? '' : value)}>
                    <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                      <SelectValue placeholder="All resources" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      <SelectItem value="all">All resources</SelectItem>
                      {resourceTypes.map(type => (
                        <SelectItem key={type} value={type}>{type}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-blue-600">Status</Label>
                  <Select value={filters.status || 'all'} onValueChange={(value) => handleFilterChange('status', value === 'all' ? '' : value)}>
                    <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                      <SelectValue placeholder="All statuses" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      <SelectItem value="all">All statuses</SelectItem>
                      <SelectItem value="success">Success</SelectItem>
                      <SelectItem value="failure">Failure</SelectItem>
                      <SelectItem value="error">Error</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex justify-between items-center mt-4">
                <div className="flex space-x-4">
                  <div className="space-y-2">
                    <Label className="text-blue-600">Start Date</Label>
                    <Input
                      type="date"
                      value={filters.start_date || ''}
                      onChange={(e) => handleFilterChange('start_date', e.target.value)}
                      className="bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-blue-600">End Date</Label>
                    <Input
                      type="date"
                      value={filters.end_date || ''}
                      onChange={(e) => handleFilterChange('end_date', e.target.value)}
                      className="bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                </div>
                <Button variant="outline" onClick={clearFilters} className="border-slate-600 text-blue-600 hover:bg-slate-700">
                  Clear Filters
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Audit Logs Table */}
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">Audit Events ({filteredLogs.length})</CardTitle>
              <CardDescription className="text-slate-400">
                Complete record of all user and system actions
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-slate-700">
                      <TableHead className="text-blue-600">Timestamp</TableHead>
                      <TableHead className="text-blue-600">User</TableHead>
                      <TableHead className="text-blue-600">Action</TableHead>
                      <TableHead className="text-blue-600">Resource</TableHead>
                      <TableHead className="text-blue-600">Status</TableHead>
                      <TableHead className="text-blue-600">IP Address</TableHead>
                      <TableHead className="text-blue-600">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow className="border-slate-700">
                        <TableCell colSpan={7} className="text-center text-slate-400 py-8">
                          Loading audit logs...
                        </TableCell>
                      </TableRow>
                    ) : filteredLogs.length === 0 ? (
                      <TableRow className="border-slate-700">
                        <TableCell colSpan={7} className="text-center text-slate-400 py-8">
                          No audit logs found
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredLogs.map((log) => (
                        <TableRow key={log.id} className="border-slate-700 hover:bg-slate-700/30">
                          <TableCell className="text-blue-600">
                            {new Date(log.timestamp).toLocaleString()}
                          </TableCell>
                          <TableCell className="text-blue-600">{log.username}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={getActionColor(log.action)}>
                              {log.action}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-blue-600">
                            <div>
                              <div className="font-medium">{log.resource_type}</div>
                              {log.resource_name && (
                                <div className="text-sm text-slate-400">{log.resource_name}</div>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center space-x-2">
                              {getStatusIcon(log.status)}
                              <span className="text-blue-600 capitalize">{log.status}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-blue-600">{log.ip_address}</TableCell>
                          <TableCell>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSelectedEvent(log)}
                              className="border-slate-600 text-blue-600 hover:bg-slate-700"
                            >
                              <Eye className="h-3 w-3 mr-1" />
                              View
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="evidence" className="space-y-6">
          {selectedEvent ? (
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Event Evidence Details</CardTitle>
                <CardDescription className="text-slate-400">
                  Complete forensic details for audit event {selectedEvent.id}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div>
                      <Label className="text-blue-600 font-medium">Event Information</Label>
                      <div className="mt-2 space-y-2">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Event ID:</span>
                          <span className="text-white">{selectedEvent.id}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Timestamp:</span>
                          <span className="text-white">{new Date(selectedEvent.timestamp).toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Action:</span>
                          <Badge variant="outline" className={getActionColor(selectedEvent.action)}>
                            {selectedEvent.action}
                          </Badge>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Status:</span>
                          <div className="flex items-center space-x-2">
                            {getStatusIcon(selectedEvent.status)}
                            <span className="text-white capitalize">{selectedEvent.status}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div>
                      <Label className="text-blue-600 font-medium">User Information</Label>
                      <div className="mt-2 space-y-2">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Username:</span>
                          <span className="text-white">{selectedEvent.username}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">User ID:</span>
                          <span className="text-white">{selectedEvent.user_id}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Tenant ID:</span>
                          <span className="text-white">{selectedEvent.tenant_id}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Session ID:</span>
                          <span className="text-white">{selectedEvent.session_id}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <Label className="text-blue-600 font-medium">Resource Information</Label>
                      <div className="mt-2 space-y-2">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Resource Type:</span>
                          <span className="text-white">{selectedEvent.resource_type}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Resource ID:</span>
                          <span className="text-white">{selectedEvent.resource_id}</span>
                        </div>
                        {selectedEvent.resource_name && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Resource Name:</span>
                            <span className="text-white">{selectedEvent.resource_name}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <Label className="text-blue-600 font-medium">Network Information</Label>
                      <div className="mt-2 space-y-2">
                        <div className="flex justify-between">
                          <span className="text-slate-400">IP Address:</span>
                          <span className="text-white">{selectedEvent.ip_address}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">User Agent:</span>
                          <span className="text-white text-sm break-all">{selectedEvent.user_agent}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Data Changes */}
                {(selectedEvent.old_values || selectedEvent.new_values) && (
                  <div className="space-y-4">
                    <Label className="text-blue-600 font-medium">Data Changes</Label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {selectedEvent.old_values && (
                        <div className="bg-slate-700/30 p-4 rounded-lg">
                          <h4 className="text-blue-600 font-medium mb-2">Old Values</h4>
                          <pre className="text-sm text-slate-400 whitespace-pre-wrap">
                            {JSON.stringify(selectedEvent.old_values, null, 2)}
                          </pre>
                        </div>
                      )}
                      {selectedEvent.new_values && (
                        <div className="bg-slate-700/30 p-4 rounded-lg">
                          <h4 className="text-blue-600 font-medium mb-2">New Values</h4>
                          <pre className="text-sm text-slate-400 whitespace-pre-wrap">
                            {JSON.stringify(selectedEvent.new_values, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Metadata */}
                {selectedEvent.metadata && (
                  <div className="space-y-2">
                    <Label className="text-blue-600 font-medium">Additional Metadata</Label>
                    <div className="bg-slate-700/30 p-4 rounded-lg">
                      <pre className="text-sm text-slate-400 whitespace-pre-wrap">
                        {JSON.stringify(selectedEvent.metadata, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card className="bg-slate-800/50 border-slate-700">
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Eye className="h-12 w-12 text-slate-400 mb-4" />
                <h3 className="text-lg font-semibold text-white mb-2">No Event Selected</h3>
                <p className="text-slate-400 text-center">
                  Select an audit event from the logs tab to view detailed evidence
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="analytics" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-blue-600">Total Events</CardTitle>
                <BarChart3 className="h-4 w-4 text-blue-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-white">{auditStats.total_events}</div>
                <p className="text-xs text-slate-400">All time</p>
              </CardContent>
            </Card>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-blue-600">Events Today</CardTitle>
                <Calendar className="h-4 w-4 text-green-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-white">{auditStats.events_today}</div>
                <p className="text-xs text-slate-400">Since midnight</p>
              </CardContent>
            </Card>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-blue-600">Top Action</CardTitle>
                <FileText className="h-4 w-4 text-yellow-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-white">
                  {auditStats.top_actions[0]?.action || 'N/A'}
                </div>
                <p className="text-xs text-slate-400">
                  {auditStats.top_actions[0]?.count || 0} occurrences
                </p>
              </CardContent>
            </Card>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-blue-600">Active Users</CardTitle>
                <Eye className="h-4 w-4 text-purple-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-white">{auditStats.top_users.length}</div>
                <p className="text-xs text-slate-400">Unique users</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Top Actions</CardTitle>
                <CardDescription className="text-slate-400">Most frequent audit actions</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {auditStats.top_actions.map((action, index) => (
                    <div key={action.action} className="flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <span className="text-slate-400 text-sm">#{index + 1}</span>
                        <Badge variant="outline" className={getActionColor(action.action as AuditAction)}>
                          {action.action}
                        </Badge>
                      </div>
                      <span className="text-white font-medium">{action.count}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Top Users</CardTitle>
                <CardDescription className="text-slate-400">Most active users</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {auditStats.top_users.map((user, index) => (
                    <div key={user.username} className="flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <span className="text-slate-400 text-sm">#{index + 1}</span>
                        <span className="text-blue-600">{user.username}</span>
                      </div>
                      <span className="text-white font-medium">{user.count}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="export" className="space-y-6">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">Export Audit Logs</CardTitle>
              <CardDescription className="text-slate-400">
                Export filtered audit logs for compliance and reporting
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div>
                    <Label className="text-blue-600 font-medium">Export Format</Label>
                    <div className="mt-2 space-y-2">
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          id="csv"
                          name="format"
                          value="CSV"
                          checked={exportFormat === 'CSV'}
                          onChange={(e) => setExportFormat(e.target.value as 'CSV' | 'PDF')}
                          className="text-blue-600"
                        />
                        <label htmlFor="csv" className="text-blue-600">CSV (Comma Separated Values)</label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          id="pdf"
                          name="format"
                          value="PDF"
                          checked={exportFormat === 'PDF'}
                          onChange={(e) => setExportFormat(e.target.value as 'CSV' | 'PDF')}
                          className="text-blue-600"
                        />
                        <label htmlFor="pdf" className="text-blue-600">PDF (Portable Document Format)</label>
                      </div>
                    </div>
                  </div>

                  <div>
                    <Label className="text-blue-600 font-medium">Export Summary</Label>
                    <div className="mt-2 bg-slate-700/30 p-4 rounded-lg space-y-2">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Records to export:</span>
                        <span className="text-white">{filteredLogs.length}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Format:</span>
                        <span className="text-white">{exportFormat}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Include metadata:</span>
                        <span className="text-white">Yes</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <Label className="text-blue-600 font-medium">Current Filters Applied</Label>
                    <div className="mt-2 bg-slate-700/30 p-4 rounded-lg">
                      {Object.keys(filters).length === 0 ? (
                        <span className="text-slate-400">No filters applied</span>
                      ) : (
                        <div className="space-y-1">
                          {Object.entries(filters).map(([key, value]) => (
                            value && (
                              <div key={key} className="flex justify-between text-sm">
                                <span className="text-slate-400 capitalize">{key.replace('_', ' ')}:</span>
                                <span className="text-white">{value}</span>
                              </div>
                            )
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col space-y-4">
                    <Button
                      onClick={handleExport}
                      disabled={isExporting || filteredLogs.length === 0}
                      className="bg-blue-600 hover:bg-blue-700"
                    >
                      <Download className="h-4 w-4 mr-2" />
                      {isExporting ? 'Exporting...' : `Export as ${exportFormat}`}
                    </Button>
                    
                    {filteredLogs.length === 0 && (
                      <p className="text-sm text-slate-400 text-center">
                        No records match the current filters
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}