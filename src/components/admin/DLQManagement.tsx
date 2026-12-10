import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { 
  RefreshCw, 
  Trash2, 
  Play, 
  Clock, 
  Database,
  Filter,
  Search,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';

interface DLQItem {
  id: string;
  tenantId: string;
  connectorType: string;
  connectorId?: string;
  originalEventId?: string;
  eventData: any;
  errorMessage: string;
  errorCode?: string;
  stackTrace?: string;
  retryCount: number;
  maxRetries: number;
  lastAttemptAt: Date;
  nextRetryAt?: Date;
  status: 'pending' | 'retrying' | 'failed' | 'purged' | 'replayed';
  createdAt: Date;
  updatedAt: Date;
  metadata?: any;
}

interface DLQStats {
  totalItems: number;
  pendingItems: number;
  failedItems: number;
  replayedItems: number;
  purgedItems: number;
  byConnectorType: Record<string, number>;
}

export function DLQManagement() {
  const [dlqItems, setDlqItems] = useState<DLQItem[]>([]);
  const [stats, setStats] = useState<DLQStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState({
    status: '',
    connectorType: '',
    search: ''
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0
  });
  const [selectedItem, setSelectedItem] = useState<DLQItem | null>(null);

  const fetchDLQData = async () => {
    try {
      setLoading(true);
      
      // Fetch stats
      const statsResponse = await fetch('/api/dlq/stats', {
        headers: {
          'x-tenant-id': 'current-tenant' // This would come from auth context
        }
      });
      
      if (statsResponse.ok) {
        const statsData = await statsResponse.json();
        setStats(statsData);
      }

      // Fetch items
      const params = new URLSearchParams({
        limit: pagination.limit.toString(),
        offset: ((pagination.page - 1) * pagination.limit).toString(),
        sortBy: 'created_at',
        sortOrder: 'DESC'
      });

      if (filters.status) params.append('status', filters.status);
      if (filters.connectorType) params.append('connectorType', filters.connectorType);

      const itemsResponse = await fetch(`/api/dlq/items?${params}`, {
        headers: {
          'x-tenant-id': 'current-tenant'
        }
      });

      if (itemsResponse.ok) {
        const itemsData = await itemsResponse.json();
        setDlqItems(itemsData.items.map((item: any) => ({
          ...item,
          createdAt: new Date(item.createdAt),
          updatedAt: new Date(item.updatedAt),
          lastAttemptAt: new Date(item.lastAttemptAt),
          nextRetryAt: item.nextRetryAt ? new Date(item.nextRetryAt) : undefined
        })));
        setPagination(prev => ({ ...prev, total: itemsData.total }));
      }
    } catch (error) {
      console.error('Failed to fetch DLQ data:', error);
      toast.error('Failed to fetch DLQ data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDLQData();
  }, [pagination.page, pagination.limit, filters]);

  const handleReplaySelected = async () => {
    if (selectedItems.size === 0) {
      toast.error('No items selected');
      return;
    }

    try {
      const response = await fetch('/api/dlq/replay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': 'current-tenant'
        },
        body: JSON.stringify({
          itemIds: Array.from(selectedItems)
        })
      });

      if (response.ok) {
        const result = await response.json();
        toast.success(`Replayed ${result.success.length} items, ${result.failed.length} failed`);
        setSelectedItems(new Set());
        fetchDLQData();
      } else {
        toast.error('Failed to replay items');
      }
    } catch (error) {
      console.error('Failed to replay items:', error);
      toast.error('Failed to replay items');
    }
  };

  const handlePurgeSelected = async () => {
    if (selectedItems.size === 0) {
      toast.error('No items selected');
      return;
    }

    if (!confirm(`Are you sure you want to purge ${selectedItems.size} items? This action cannot be undone.`)) {
      return;
    }

    try {
      const response = await fetch('/api/dlq/purge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': 'current-tenant'
        },
        body: JSON.stringify({
          itemIds: Array.from(selectedItems)
        })
      });

      if (response.ok) {
        const result = await response.json();
        toast.success(`Purged ${result.count} items`);
        setSelectedItems(new Set());
        fetchDLQData();
      } else {
        toast.error('Failed to purge items');
      }
    } catch (error) {
      console.error('Failed to purge items:', error);
      toast.error('Failed to purge items');
    }
  };

  const formatTimeAgo = (date: Date): string => {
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

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending':
        return <Clock className="h-4 w-4 text-yellow-500" />;
      case 'retrying':
        return <RefreshCw className="h-4 w-4 text-blue-500 animate-spin" />;
      case 'failed':
        return <XCircle className="h-4 w-4 text-red-500" />;
      case 'replayed':
        return <CheckCircle2 className="h-4 w-4 text-green-500" />;
      case 'purged':
        return <Trash2 className="h-4 w-4 text-gray-500" />;
      default:
        return <AlertCircle className="h-4 w-4 text-gray-500" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending':
        return 'bg-yellow-600';
      case 'retrying':
        return 'bg-blue-600';
      case 'failed':
        return 'bg-red-600';
      case 'replayed':
        return 'bg-green-600';
      case 'purged':
        return 'bg-gray-600';
      default:
        return 'bg-gray-600';
    }
  };

  const totalPages = Math.ceil(pagination.total / pagination.limit);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">DLQ Management</h2>
          <p className="text-slate-400">Monitor and manage failed connector events</p>
        </div>
        <Button
          variant="outline"
          onClick={fetchDLQData}
          disabled={loading}
          className="border-slate-600 text-slate-300 hover:bg-slate-700"
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Stats Cards */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-400">Total Items</p>
                  <p className="text-2xl font-bold text-white">{stats.totalItems}</p>
                </div>
                <Database className="h-8 w-8 text-blue-400" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-400">Pending</p>
                  <p className="text-2xl font-bold text-yellow-400">{stats.pendingItems}</p>
                </div>
                <Clock className="h-8 w-8 text-yellow-400" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-400">Failed</p>
                  <p className="text-2xl font-bold text-red-400">{stats.failedItems}</p>
                </div>
                <XCircle className="h-8 w-8 text-red-400" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-400">Replayed</p>
                  <p className="text-2xl font-bold text-green-400">{stats.replayedItems}</p>
                </div>
                <CheckCircle2 className="h-8 w-8 text-green-400" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-400">Purged</p>
                  <p className="text-2xl font-bold text-gray-400">{stats.purgedItems}</p>
                </div>
                <Trash2 className="h-8 w-8 text-gray-400" />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filters and Actions */}
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-white">DLQ Items</CardTitle>
            <div className="flex items-center space-x-2">
              {selectedItems.size > 0 && (
                <>
                  <Button
                    size="sm"
                    onClick={handleReplaySelected}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    <Play className="h-4 w-4 mr-2" />
                    Replay ({selectedItems.size})
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={handlePurgeSelected}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Purge ({selectedItems.size})
                  </Button>
                </>
              )}
            </div>
          </div>
          
          <div className="flex items-center space-x-4">
            <div className="flex items-center space-x-2">
              <Filter className="h-4 w-4 text-slate-400" />
              <Select 
                value={filters.status} 
                onValueChange={(value) => setFilters(prev => ({ ...prev, status: value }))}
              >
                <SelectTrigger className="w-32 bg-slate-700 border-slate-600">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All Status</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="retrying">Retrying</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="replayed">Replayed</SelectItem>
                  <SelectItem value="purged">Purged</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Select 
              value={filters.connectorType} 
              onValueChange={(value) => setFilters(prev => ({ ...prev, connectorType: value }))}
            >
              <SelectTrigger className="w-40 bg-slate-700 border-slate-600">
                <SelectValue placeholder="Connector" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">All Connectors</SelectItem>
                <SelectItem value="servicenow">ServiceNow</SelectItem>
                <SelectItem value="splunk">Splunk</SelectItem>
                <SelectItem value="tenable">Tenable</SelectItem>
                <SelectItem value="wiz">Wiz</SelectItem>
                <SelectItem value="mandiant">Mandiant</SelectItem>
              </SelectContent>
            </Select>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search..."
                value={filters.search}
                onChange={(e) => setFilters(prev => ({ ...prev, search: e.target.value }))}
                className="pl-10 bg-slate-700 border-slate-600 text-white"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {/* Items Table */}
          <div className="space-y-2">
            {dlqItems.map((item) => (
              <div 
                key={item.id} 
                className="flex items-center space-x-4 p-4 bg-slate-700/50 rounded-lg hover:bg-slate-700/70 transition-colors"
              >
                <Checkbox
                  checked={selectedItems.has(item.id)}
                  onCheckedChange={(checked) => {
                    const newSelected = new Set(selectedItems);
                    if (checked) {
                      newSelected.add(item.id);
                    } else {
                      newSelected.delete(item.id);
                    }
                    setSelectedItems(newSelected);
                  }}
                />

                <div className="flex items-center space-x-2">
                  {getStatusIcon(item.status)}
                  <Badge className={getStatusColor(item.status)}>
                    {item.status}
                  </Badge>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center space-x-4">
                    <div>
                      <p className="text-sm font-medium text-white">
                        {item.connectorType.toUpperCase()}
                      </p>
                      <p className="text-xs text-slate-400">
                        Retry {item.retryCount}/{item.maxRetries}
                      </p>
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-white truncate">
                        {item.errorMessage}
                      </p>
                      <p className="text-xs text-slate-400">
                        {formatTimeAgo(item.lastAttemptAt)}
                        {item.nextRetryAt && item.status === 'pending' && (
                          <span className="ml-2">
                            • Next retry: {formatTimeAgo(item.nextRetryAt)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedItem(item)}
                  className="text-slate-400 hover:text-white"
                >
                  View Details
                </Button>
              </div>
            ))}
          </div>

          {dlqItems.length === 0 && !loading && (
            <div className="text-center py-8">
              <Database className="h-12 w-12 text-slate-400 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-white mb-2">No DLQ Items</h3>
              <p className="text-slate-400">
                No failed connector events found.
              </p>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-6">
              <p className="text-sm text-slate-400">
                Showing {((pagination.page - 1) * pagination.limit) + 1} to{' '}
                {Math.min(pagination.page * pagination.limit, pagination.total)} of{' '}
                {pagination.total} items
              </p>
              
              <div className="flex items-center space-x-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPagination(prev => ({ ...prev, page: prev.page - 1 }))}
                  disabled={pagination.page === 1}
                  className="border-slate-600 text-slate-300"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                
                <span className="text-sm text-slate-300">
                  Page {pagination.page} of {totalPages}
                </span>
                
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                  disabled={pagination.page === totalPages}
                  className="border-slate-600 text-slate-300"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Item Details Modal */}
      {selectedItem && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <Card className="bg-slate-800 border-slate-700 w-full max-w-4xl max-h-[80vh] overflow-hidden">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-white">DLQ Item Details</CardTitle>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedItem(null)}
                  className="text-slate-400 hover:text-white"
                >
                  ×
                </Button>
              </div>
            </CardHeader>
            <CardContent className="overflow-y-auto">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium text-slate-400">Connector Type</label>
                    <p className="text-white">{selectedItem.connectorType}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-slate-400">Status</label>
                    <div className="flex items-center space-x-2">
                      {getStatusIcon(selectedItem.status)}
                      <Badge className={getStatusColor(selectedItem.status)}>
                        {selectedItem.status}
                      </Badge>
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-slate-400">Retry Count</label>
                    <p className="text-white">{selectedItem.retryCount}/{selectedItem.maxRetries}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-slate-400">Created At</label>
                    <p className="text-white">{selectedItem.createdAt.toLocaleString()}</p>
                  </div>
                </div>

                <div>
                  <label className="text-sm font-medium text-slate-400">Error Message</label>
                  <p className="text-white bg-slate-700/50 p-3 rounded mt-1">{selectedItem.errorMessage}</p>
                </div>

                {selectedItem.stackTrace && (
                  <div>
                    <label className="text-sm font-medium text-slate-400">Stack Trace</label>
                    <pre className="text-xs text-white bg-slate-700/50 p-3 rounded mt-1 overflow-x-auto">
                      {selectedItem.stackTrace}
                    </pre>
                  </div>
                )}

                <div>
                  <label className="text-sm font-medium text-slate-400">Event Data</label>
                  <pre className="text-xs text-white bg-slate-700/50 p-3 rounded mt-1 overflow-x-auto">
                    {JSON.stringify(selectedItem.eventData, null, 2)}
                  </pre>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}