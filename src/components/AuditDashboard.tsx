import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { AlertTriangle, Activity, Shield, Clock, Download, RefreshCw } from 'lucide-react';
import { auditLogger, ComplianceMetrics } from '@/services/audit/AuditLogger';

interface AuditEvent {
  timestamp: string;
  eventType: string;
  userId?: string;
  success: boolean;
  duration?: number;
  errorMessage?: string;
  ipAddress?: string;
  resource?: string;
}

export default function AuditDashboard() {
  const [metrics, setMetrics] = useState<ComplianceMetrics | null>(null);
  const [recentEvents, setRecentEvents] = useState<AuditEvent[]>([]);
  const [timeRange, setTimeRange] = useState('24h');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const [metricsData] = await Promise.all([
        auditLogger.getComplianceMetrics(timeRange)
      ]);
      
      setMetrics(metricsData);
      
      // Mock recent events for demo
      setRecentEvents([
        {
          timestamp: new Date().toISOString(),
          eventType: 'login',
          userId: 'user123',
          success: true,
          ipAddress: '192.168.1.100',
          resource: 'dashboard'
        },
        {
          timestamp: new Date(Date.now() - 300000).toISOString(),
          eventType: 'config_change',
          userId: 'admin456',
          success: true,
          resource: 'webhook_settings'
        },
        {
          timestamp: new Date(Date.now() - 600000).toISOString(),
          eventType: 'webhook_failure',
          success: false,
          duration: 5000,
          errorMessage: 'Connection timeout',
          resource: 'servicenow_webhook'
        }
      ]);
      
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [timeRange]);

  const handleExportLogs = async () => {
    try {
      const startDate = new Date(Date.now() - (24 * 60 * 60 * 1000)); // Last 24h
      const endDate = new Date();
      const logs = await auditLogger.exportAuditLogs(startDate, endDate, 'json');
      
      const blob = new Blob([logs], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `audit-logs-${startDate.toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setError('Failed to export audit logs');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw className="h-8 w-8 animate-spin" />
        <span className="ml-2">Loading audit data...</span>
      </div>
    );
  }

  if (error) {
    return (
      <Alert className="m-4">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  const errorRateData = [
    { time: '00:00', rate: 2.1 },
    { time: '04:00', rate: 1.8 },
    { time: '08:00', rate: 3.2 },
    { time: '12:00', rate: 2.7 },
    { time: '16:00', rate: 4.1 },
    { time: '20:00', rate: 2.9 }
  ];

  const webhookFailureData = [
    { service: 'ServiceNow', failures: 12, success: 288 },
    { service: 'Splunk', failures: 8, success: 192 },
    { service: 'Tenable', failures: 5, success: 145 }
  ];

  const quantJobData = [
    { time: '00:00', p95: 1200, p50: 800 },
    { time: '04:00', p95: 1100, p50: 750 },
    { time: '08:00', p95: 1800, p50: 1200 },
    { time: '12:00', p95: 1600, p50: 1000 },
    { time: '16:00', p95: 2100, p50: 1400 },
    { time: '20:00', p95: 1400, p50: 900 }
  ];

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Audit & Observability Dashboard</h1>
          <p className="text-muted-foreground">Compliance monitoring and security event tracking</p>
        </div>
        <div className="flex gap-2">
          <select 
            value={timeRange} 
            onChange={(e) => setTimeRange(e.target.value)}
            className="px-3 py-2 border rounded-md"
          >
            <option value="1h">Last Hour</option>
            <option value="24h">Last 24 Hours</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>
          <Button onClick={handleExportLogs} variant="outline">
            <Download className="h-4 w-4 mr-2" />
            Export Logs
          </Button>
          <Button onClick={loadData} variant="outline">
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Error Rate</CardTitle>
            <AlertTriangle className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics?.errorRate?.toFixed(2) || '0.00'}%</div>
            <p className="text-xs text-muted-foreground">
              {(metrics?.errorRate || 0) > 5 ? 'Above threshold' : 'Within limits'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Webhook Failures</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics?.webhookFailures || 0}</div>
            <p className="text-xs text-muted-foreground">
              Last {timeRange}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Quant Job P95</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics?.quantJobP95 || 0}ms</div>
            <p className="text-xs text-muted-foreground">
              95th percentile latency
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Login Attempts</CardTitle>
            <Shield className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics?.loginAttempts || 0}</div>
            <p className="text-xs text-muted-foreground">
              Authentication events
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts and Details */}
      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="errors">Error Analysis</TabsTrigger>
          <TabsTrigger value="webhooks">Webhook Monitoring</TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="events">Recent Events</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Error Rate Trend</CardTitle>
                <CardDescription>System error rate over time</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={errorRateData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="time" />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="rate" stroke="#ef4444" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Compliance Events</CardTitle>
                <CardDescription>Configuration and tier changes</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <span>Configuration Changes</span>
                    <Badge variant="outline">{metrics?.configChanges || 0}</Badge>
                  </div>
                  <div className="flex justify-between items-center">
                    <span>Tier Changes</span>
                    <Badge variant="outline">{metrics?.tierChanges || 0}</Badge>
                  </div>
                  <div className="flex justify-between items-center">
                    <span>Login Events</span>
                    <Badge variant="outline">{metrics?.loginAttempts || 0}</Badge>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="errors" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Error Analysis</CardTitle>
              <CardDescription>Detailed error tracking and patterns</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={400}>
                <LineChart data={errorRateData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="time" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="rate" stroke="#ef4444" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="webhooks" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Webhook Failure Analysis</CardTitle>
              <CardDescription>Success vs failure rates by service</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={400}>
                <BarChart data={webhookFailureData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="service" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="success" stackId="a" fill="#22c55e" />
                  <Bar dataKey="failures" stackId="a" fill="#ef4444" />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="performance" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Quantitative Job Performance</CardTitle>
              <CardDescription>P95 and P50 latency metrics</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={400}>
                <LineChart data={quantJobData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="time" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="p95" stroke="#ef4444" strokeWidth={2} name="P95" />
                  <Line type="monotone" dataKey="p50" stroke="#22c55e" strokeWidth={2} name="P50" />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="events" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Recent Audit Events</CardTitle>
              <CardDescription>Latest security and compliance events</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {recentEvents.map((event, index) => (
                  <div key={index} className="flex items-center justify-between p-4 border rounded-lg">
                    <div className="flex items-center space-x-4">
                      <Badge variant={event.success ? "default" : "destructive"}>
                        {event.eventType}
                      </Badge>
                      <div>
                        <p className="font-medium">{event.resource || 'System'}</p>
                        <p className="text-sm text-muted-foreground">
                          {event.userId && `User: ${event.userId}`}
                          {event.ipAddress && ` • IP: ${event.ipAddress}`}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium">
                        {new Date(event.timestamp).toLocaleTimeString()}
                      </p>
                      {event.errorMessage && (
                        <p className="text-sm text-red-600">{event.errorMessage}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}