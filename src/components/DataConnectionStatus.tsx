import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { 
  Activity, 
  AlertTriangle, 
  CheckCircle, 
  Clock, 
  Database, 
  Settings, 
  Shield, 
  Cloud, 
  Zap,
  TrendingUp,
  TrendingDown,
  RefreshCw
} from 'lucide-react';
import { toast } from 'sonner';

interface ConnectorStatus {
  id: string;
  name: string;
  type: string;
  icon: React.ReactNode;
  connected: boolean;
  lastIngest: Date | null;
  lastError: Date | null;
  rateLimit: {
    limit: number;
    remaining: number;
    resetTime: Date;
  };
  stats24h: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    rateLimitViolations: number;
    averageResponseTime: number;
  };
}

const connectorIcons: Record<string, React.ReactNode> = {
  'servicenow': <Settings className="h-5 w-5 text-blue-500" />,
  'splunk': <Database className="h-5 w-5 text-orange-500" />,
  'tenable': <Shield className="h-5 w-5 text-red-500" />,
  'wiz': <Cloud className="h-5 w-5 text-purple-500" />,
  'mandiant': <Zap className="h-5 w-5 text-yellow-500" />
};

export function DataConnectionStatus() {
  const [connectors, setConnectors] = useState<ConnectorStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

  const fetchConnectorStatus = async () => {
    try {
      setLoading(true);
      
      // Fetch connection status
      const statusResponse = await fetch('/api/connectors/status', {
        headers: {
          'x-tenant-id': 'current-tenant' // This would come from auth context
        }
      });
      
      if (!statusResponse.ok) {
        throw new Error('Failed to fetch connector status');
      }
      
      const statusData = await statusResponse.json();
      
      // Fetch rate limit information for each connector
      const connectorTypes = ['servicenow', 'splunk', 'tenable', 'wiz', 'mandiant'];
      const connectorsWithStats: ConnectorStatus[] = [];
      
      for (const connectorType of connectorTypes) {
        try {
          const rateResponse = await fetch(`/api/connectors/${connectorType}/rate-limit-status`, {
            headers: {
              'x-tenant-id': 'current-tenant'
            }
          });
          
          const rateData = rateResponse.ok ? await rateResponse.json() : {
            limit: 20,
            remaining: 20,
            resetTime: new Date(Date.now() + 60000),
            stats: {
              totalRequests: 0,
              successfulRequests: 0,
              failedRequests: 0,
              rateLimitViolations: 0,
              averageResponseTime: 0,
              lastIngest: null,
              lastError: null
            }
          };
          
          const connectionStatus = statusData[connectorType] || { connected: false };
          
          connectorsWithStats.push({
            id: connectorType,
            name: getConnectorDisplayName(connectorType),
            type: connectorType,
            icon: connectorIcons[connectorType] || <Database className="h-5 w-5 text-gray-500" />,
            connected: connectionStatus.connected,
            lastIngest: rateData.stats?.lastIngest ? new Date(rateData.stats.lastIngest) : null,
            lastError: rateData.stats?.lastError ? new Date(rateData.stats.lastError) : null,
            rateLimit: {
              limit: rateData.limit,
              remaining: rateData.remaining,
              resetTime: new Date(rateData.resetTime)
            },
            stats24h: {
              totalRequests: rateData.stats?.totalRequests || 0,
              successfulRequests: rateData.stats?.successfulRequests || 0,
              failedRequests: rateData.stats?.failedRequests || 0,
              rateLimitViolations: rateData.stats?.rateLimitViolations || 0,
              averageResponseTime: rateData.stats?.averageResponseTime || 0
            }
          });
        } catch (error) {
          console.warn(`Failed to fetch rate limit data for ${connectorType}:`, error);
          
          // Add connector with default values
          connectorsWithStats.push({
            id: connectorType,
            name: getConnectorDisplayName(connectorType),
            type: connectorType,
            icon: connectorIcons[connectorType] || <Database className="h-5 w-5 text-gray-500" />,
            connected: false,
            lastIngest: null,
            lastError: null,
            rateLimit: {
              limit: 20,
              remaining: 20,
              resetTime: new Date(Date.now() + 60000)
            },
            stats24h: {
              totalRequests: 0,
              successfulRequests: 0,
              failedRequests: 0,
              rateLimitViolations: 0,
              averageResponseTime: 0
            }
          });
        }
      }
      
      setConnectors(connectorsWithStats);
      setLastRefresh(new Date());
    } catch (error) {
      console.error('Failed to fetch connector status:', error);
      toast.error('Failed to fetch connector status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConnectorStatus();
    
    // Refresh every 30 seconds
    const interval = setInterval(fetchConnectorStatus, 30000);
    return () => clearInterval(interval);
  }, []);

  const getConnectorDisplayName = (type: string): string => {
    const names: Record<string, string> = {
      'servicenow': 'ServiceNow',
      'splunk': 'Splunk',
      'tenable': 'Tenable.io',
      'wiz': 'Wiz',
      'mandiant': 'Mandiant'
    };
    return names[type] || type.charAt(0).toUpperCase() + type.slice(1);
  };

  const formatTimeAgo = (date: Date | null): string => {
    if (!date) return 'Never';
    
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);
    
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${diffDays}d ago`;
  };

  const getRateLimitUsagePercentage = (remaining: number, limit: number): number => {
    return Math.round(((limit - remaining) / limit) * 100);
  };

  const getStatusColor = (connector: ConnectorStatus): string => {
    if (!connector.connected) return 'text-gray-400';
    if (connector.stats24h.rateLimitViolations > 0) return 'text-red-400';
    if (connector.lastError && connector.lastError > new Date(Date.now() - 60 * 60 * 1000)) return 'text-yellow-400';
    return 'text-green-400';
  };

  const getStatusIcon = (connector: ConnectorStatus): React.ReactNode => {
    if (!connector.connected) return <div className="w-3 h-3 rounded-full bg-gray-400" />;
    if (connector.stats24h.rateLimitViolations > 0) return <AlertTriangle className="h-4 w-4 text-red-400" />;
    if (connector.lastError && connector.lastError > new Date(Date.now() - 60 * 60 * 1000)) return <AlertTriangle className="h-4 w-4 text-yellow-400" />;
    return <CheckCircle className="h-4 w-4 text-green-400" />;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Data Connection Status</h2>
          <p className="text-slate-400">Monitor connector throughput and rate limits</p>
        </div>
        <div className="flex items-center space-x-4">
          <div className="text-sm text-slate-400">
            Last updated: {formatTimeAgo(lastRefresh)}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchConnectorStatus}
            disabled={loading}
            className="border-slate-600 text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-slate-800/50 border-slate-700">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">Active Connections</p>
                <p className="text-2xl font-bold text-white">
                  {connectors.filter(c => c.connected).length}
                </p>
              </div>
              <Activity className="h-8 w-8 text-green-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-800/50 border-slate-700">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">24h Requests</p>
                <p className="text-2xl font-bold text-white">
                  {connectors.reduce((sum, c) => sum + c.stats24h.totalRequests, 0)}
                </p>
              </div>
              <TrendingUp className="h-8 w-8 text-blue-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-800/50 border-slate-700">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">Rate Limit Violations</p>
                <p className="text-2xl font-bold text-white">
                  {connectors.reduce((sum, c) => sum + c.stats24h.rateLimitViolations, 0)}
                </p>
              </div>
              <TrendingDown className="h-8 w-8 text-red-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-800/50 border-slate-700">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">Avg Response Time</p>
                <p className="text-2xl font-bold text-white">
                  {Math.round(connectors.reduce((sum, c) => sum + c.stats24h.averageResponseTime, 0) / Math.max(connectors.length, 1))}ms
                </p>
              </div>
              <Clock className="h-8 w-8 text-purple-400" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Connector Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {connectors.map((connector) => (
          <Card key={connector.id} className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  {connector.icon}
                  <div>
                    <CardTitle className="text-white text-lg">{connector.name}</CardTitle>
                    <CardDescription className="text-slate-400">
                      {connector.type.toUpperCase()} Connector
                    </CardDescription>
                  </div>
                </div>
                <div className="flex items-center space-x-2">
                  {getStatusIcon(connector)}
                  <Badge 
                    variant={connector.connected ? "default" : "secondary"}
                    className={connector.connected ? "bg-green-600" : "bg-slate-600"}
                  >
                    {connector.connected ? 'Connected' : 'Disconnected'}
                  </Badge>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Rate Limit Status */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-slate-400">Rate Limit Usage</span>
                  <span className="text-sm text-slate-300">
                    {connector.rateLimit.limit - connector.rateLimit.remaining}/{connector.rateLimit.limit}
                  </span>
                </div>
                <Progress 
                  value={getRateLimitUsagePercentage(connector.rateLimit.remaining, connector.rateLimit.limit)}
                  className="h-2"
                />
                <div className="text-xs text-slate-400">
                  Resets: {formatTimeAgo(connector.rateLimit.resetTime)}
                </div>
              </div>

              {/* Connection Stats */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-slate-400">Last Ingest</p>
                  <p className={`text-sm font-medium ${getStatusColor(connector)}`}>
                    {formatTimeAgo(connector.lastIngest)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-slate-400">Last Error</p>
                  <p className="text-sm font-medium text-red-400">
                    {formatTimeAgo(connector.lastError)}
                  </p>
                </div>
              </div>

              {/* 24h Throughput */}
              <div className="space-y-2">
                <p className="text-sm text-slate-400">24h Throughput</p>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="text-center">
                    <p className="text-green-400 font-medium">{connector.stats24h.successfulRequests}</p>
                    <p className="text-slate-500">Success</p>
                  </div>
                  <div className="text-center">
                    <p className="text-red-400 font-medium">{connector.stats24h.failedRequests}</p>
                    <p className="text-slate-500">Failed</p>
                  </div>
                  <div className="text-center">
                    <p className="text-yellow-400 font-medium">{connector.stats24h.rateLimitViolations}</p>
                    <p className="text-slate-500">Rate Limited</p>
                  </div>
                </div>
              </div>

              {/* Performance Metrics */}
              {connector.stats24h.averageResponseTime > 0 && (
                <div className="pt-2 border-t border-slate-700">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400">Avg Response Time</span>
                    <span className="text-slate-300">{connector.stats24h.averageResponseTime}ms</span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {connectors.length === 0 && !loading && (
        <Card className="bg-slate-800/50 border-slate-700">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Database className="h-12 w-12 text-slate-400 mb-4" />
            <h3 className="text-lg font-semibold text-white mb-2">No Connectors Found</h3>
            <p className="text-slate-400 text-center">
              Install and configure connectors to monitor their status and throughput.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}