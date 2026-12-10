import { useState, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Search, Server, Monitor, Router, Globe, AlertTriangle, CheckCircle, Clock } from 'lucide-react';
import { AssetData } from '@/hooks/useRealTimeData';
import { AssetDetailView } from '@/components/AssetDetailView';

interface AssetRiskViewProps {
  assets: AssetData[];
}

export function AssetRiskView({ assets }: AssetRiskViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [riskFilter, setRiskFilter] = useState('all');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  const filteredAssets = useMemo(() => {
    return assets.filter(asset => {
      const matchesSearch = asset.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          asset.ip.includes(searchTerm);
      
      const matchesType = typeFilter === 'all' || asset.type === typeFilter;
      const matchesStatus = statusFilter === 'all' || asset.status === statusFilter;
      
      let matchesRisk = true;
      if (riskFilter !== 'all') {
        if (riskFilter === 'high' && asset.riskScore < 70) matchesRisk = false;
        if (riskFilter === 'medium' && (asset.riskScore < 40 || asset.riskScore >= 70)) matchesRisk = false;
        if (riskFilter === 'low' && asset.riskScore >= 40) matchesRisk = false;
      }

      return matchesSearch && matchesType && matchesStatus && matchesRisk;
    });
  }, [assets, searchTerm, typeFilter, statusFilter, riskFilter]);

  const getRiskColor = (score: number) => {
    if (score >= 70) return 'text-red-400';
    if (score >= 40) return 'text-yellow-400';
    return 'text-green-400';
  };

  const getRiskBadgeColor = (score: number) => {
    if (score >= 70) return 'bg-red-500/20 text-red-400 border-red-500/30';
    if (score >= 40) return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
    return 'bg-green-500/20 text-green-400 border-green-500/30';
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'online':
        return <CheckCircle className="h-4 w-4 text-green-400" />;
      case 'offline':
        return <AlertTriangle className="h-4 w-4 text-red-400" />;
      case 'maintenance':
        return <Clock className="h-4 w-4 text-yellow-400" />;
      default:
        return <CheckCircle className="h-4 w-4 text-slate-400" />;
    }
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'server':
        return <Server className="h-5 w-5" />;
      case 'workstation':
        return <Monitor className="h-5 w-5" />;
      case 'network_device':
        return <Router className="h-5 w-5" />;
      case 'application':
        return <Globe className="h-5 w-5" />;
      default:
        return <Server className="h-5 w-5" />;
    }
  };

  const formatLastScan = (timestamp: string) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));
    
    if (diffHours < 1) return 'Just scanned';
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${Math.floor(diffHours / 24)}d ago`;
  };

  const riskDistribution = useMemo(() => {
    const high = filteredAssets.filter(a => a.riskScore >= 70).length;
    const medium = filteredAssets.filter(a => a.riskScore >= 40 && a.riskScore < 70).length;
    const low = filteredAssets.filter(a => a.riskScore < 40).length;
    return { high, medium, low };
  }, [filteredAssets]);

  const handleViewDetails = (assetId: string) => {
    setSelectedAssetId(assetId);
  };

  const handleCloseDetails = () => {
    setSelectedAssetId(null);
  };

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-blue-600">Total Assets</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-white">{filteredAssets.length}</div>
          </CardContent>
        </Card>
        
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-blue-600">High Risk</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-400">{riskDistribution.high}</div>
          </CardContent>
        </Card>
        
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-blue-600">Medium Risk</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-400">{riskDistribution.medium}</div>
          </CardContent>
        </Card>
        
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-blue-600">Low Risk</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-400">{riskDistribution.low}</div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">Asset Risk Management</CardTitle>
          <CardDescription className="text-slate-400">
            Monitor and assess security risks across your infrastructure
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search assets..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 bg-slate-700 border-slate-600 text-white placeholder-slate-400"
              />
            </div>
            
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                <SelectValue placeholder="Asset Type" />
              </SelectTrigger>
              <SelectContent className="bg-slate-700 border-slate-600">
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="server">Server</SelectItem>
                <SelectItem value="workstation">Workstation</SelectItem>
                <SelectItem value="network_device">Network Device</SelectItem>
                <SelectItem value="application">Application</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent className="bg-slate-700 border-slate-600">
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="online">Online</SelectItem>
                <SelectItem value="offline">Offline</SelectItem>
                <SelectItem value="maintenance">Maintenance</SelectItem>
              </SelectContent>
            </Select>

            <Select value={riskFilter} onValueChange={setRiskFilter}>
              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                <SelectValue placeholder="Risk Level" />
              </SelectTrigger>
              <SelectContent className="bg-slate-700 border-slate-600">
                <SelectItem value="all">All Risk Levels</SelectItem>
                <SelectItem value="high">High Risk (70+)</SelectItem>
                <SelectItem value="medium">Medium Risk (40-69)</SelectItem>
                <SelectItem value="low">Low Risk (&lt;40)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Asset Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {filteredAssets.length === 0 ? (
          <Card className="lg:col-span-2 bg-slate-800/50 border-slate-700">
            <CardContent className="p-8 text-center">
              <p className="text-slate-400">No assets match your current filters.</p>
            </CardContent>
          </Card>
        ) : (
          filteredAssets.map((asset) => (
            <Card key={asset.id} className="bg-slate-800/50 border-slate-700 hover:bg-slate-700/50 transition-colors">
              <CardContent className="p-6">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center space-x-3">
                    <div className="p-2 rounded-lg bg-slate-700/50 text-blue-600">
                      {getTypeIcon(asset.type)}
                    </div>
                    <div>
                      <h3 className="font-medium text-white">{asset.name}</h3>
                      <p className="text-sm text-slate-400">{asset.ip}</p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    {getStatusIcon(asset.status)}
                    <Badge className={getRiskBadgeColor(asset.riskScore)}>
                      Risk: {asset.riskScore}
                    </Badge>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-blue-600">Risk Score</span>
                      <span className={getRiskColor(asset.riskScore)}>
                        {asset.riskScore}/100
                      </span>
                    </div>
                    <Progress value={asset.riskScore} className="h-2" />
                  </div>

                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <span className="text-slate-400">Vulnerabilities</span>
                      <div className="text-white font-medium">{asset.vulnerabilities}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Last Scan</span>
                      <div className="text-white font-medium">{formatLastScan(asset.lastScan)}</div>
                    </div>
                  </div>

                  <div className="flex justify-between items-center pt-2">
                    <Badge variant="outline" className="border-slate-600 text-blue-600">
                      {asset.type.replace('_', ' ').toUpperCase()}
                    </Badge>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => handleViewDetails(asset.id)}
                      className="border-slate-600 text-blue-600 hover:bg-slate-700"
                    >
                      View Details
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {/* Asset Detail Modal */}
      {selectedAssetId && (
        <AssetDetailView
          assetId={selectedAssetId}
          onClose={handleCloseDetails}
        />
      )}
    </div>
  );
}