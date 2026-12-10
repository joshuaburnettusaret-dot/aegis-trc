import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { GitBranch, AlertTriangle, Shield, Target, RefreshCw } from 'lucide-react';

interface CorrelationEdge {
  id: string;
  threatId: string;
  assetId: string;
  weight: number;
  confidence: number;
  correlationType: 'ioc_match' | 'vulnerability_exploit' | 'attack_pattern' | 'behavioral';
  lastUpdated: Date;
}

interface ThreatIndicator {
  id: string;
  type: 'ip' | 'domain' | 'hash' | 'cve';
  value: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  source: string;
  correlatedAssets: number;
}

interface AssetNode {
  id: string;
  name: string;
  type: 'server' | 'workstation' | 'network' | 'application';
  riskScore: number;
  exposureLevel: number;
  correlatedThreats: number;
}

interface CorrelationStats {
  totalCorrelations: number;
  highConfidenceCorrelations: number;
  averageAccuracy: number;
  lastGraphUpdate: Date;
  processingStatus: 'idle' | 'processing' | 'complete';
}

export function ThreatAssetCorrelationEngine() {
  const [correlationEdges, setCorrelationEdges] = useState<CorrelationEdge[]>([
    { id: '1', threatId: 'IOC-001', assetId: 'SRV-001', weight: 0.92, confidence: 0.88, correlationType: 'ioc_match', lastUpdated: new Date() },
    { id: '2', threatId: 'CVE-2024-001', assetId: 'WS-045', weight: 0.87, confidence: 0.91, correlationType: 'vulnerability_exploit', lastUpdated: new Date() },
    { id: '3', threatId: 'APT-Pattern-X', assetId: 'NET-001', weight: 0.83, confidence: 0.85, correlationType: 'attack_pattern', lastUpdated: new Date() },
    { id: '4', threatId: 'Behavioral-Anomaly', assetId: 'APP-012', weight: 0.79, confidence: 0.82, correlationType: 'behavioral', lastUpdated: new Date() }
  ]);

  const [threatIndicators] = useState<ThreatIndicator[]>([
    { id: 'IOC-001', type: 'ip', value: '192.168.1.100', severity: 'high', source: 'Threat Intel Feed', correlatedAssets: 3 },
    { id: 'CVE-2024-001', type: 'cve', value: 'CVE-2024-0001', severity: 'critical', source: 'NVD', correlatedAssets: 12 },
    { id: 'HASH-001', type: 'hash', value: 'a1b2c3d4e5f6...', severity: 'medium', source: 'Malware DB', correlatedAssets: 1 },
    { id: 'DOM-001', type: 'domain', value: 'malicious.example.com', severity: 'high', source: 'DNS Monitor', correlatedAssets: 5 }
  ]);

  const [assetNodes] = useState<AssetNode[]>([
    { id: 'SRV-001', name: 'Web Server 01', type: 'server', riskScore: 8.2, exposureLevel: 0.75, correlatedThreats: 4 },
    { id: 'WS-045', name: 'Finance Workstation', type: 'workstation', riskScore: 6.8, exposureLevel: 0.45, correlatedThreats: 2 },
    { id: 'NET-001', name: 'DMZ Network', type: 'network', riskScore: 7.5, exposureLevel: 0.85, correlatedThreats: 6 },
    { id: 'APP-012', name: 'CRM Application', type: 'application', riskScore: 5.9, exposureLevel: 0.35, correlatedThreats: 3 }
  ]);

  const [correlationStats, setCorrelationStats] = useState<CorrelationStats>({
    totalCorrelations: 247,
    highConfidenceCorrelations: 198,
    averageAccuracy: 0.84,
    lastGraphUpdate: new Date(),
    processingStatus: 'idle'
  });

  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    // Simulate real-time correlation updates
    const interval = setInterval(() => {
      setCorrelationEdges(prev => prev.map(edge => ({
        ...edge,
        weight: Math.max(0.5, Math.min(0.99, edge.weight + (Math.random() - 0.5) * 0.02)),
        confidence: Math.max(0.7, Math.min(0.95, edge.confidence + (Math.random() - 0.5) * 0.01)),
        lastUpdated: new Date()
      })));

      setCorrelationStats(prev => ({
        ...prev,
        totalCorrelations: prev.totalCorrelations + Math.floor(Math.random() * 3),
        highConfidenceCorrelations: prev.highConfidenceCorrelations + Math.floor(Math.random() * 2),
        averageAccuracy: Math.max(0.8, Math.min(0.95, prev.averageAccuracy + (Math.random() - 0.5) * 0.01)),
        lastGraphUpdate: new Date()
      }));
    }, 8000);

    return () => clearInterval(interval);
  }, []);

  const runCorrelationAnalysis = async () => {
    setIsProcessing(true);
    setCorrelationStats(prev => ({ ...prev, processingStatus: 'processing' }));
    
    // Simulate correlation processing
    setTimeout(() => {
      setCorrelationStats(prev => ({
        ...prev,
        totalCorrelations: prev.totalCorrelations + 15,
        highConfidenceCorrelations: prev.highConfidenceCorrelations + 12,
        averageAccuracy: Math.min(0.95, prev.averageAccuracy + 0.02),
        lastGraphUpdate: new Date(),
        processingStatus: 'complete'
      }));
      setIsProcessing(false);
    }, 4000);
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'critical': return 'text-red-400 border-red-500';
      case 'high': return 'text-orange-400 border-orange-500';
      case 'medium': return 'text-yellow-400 border-yellow-500';
      default: return 'text-green-400 border-green-500';
    }
  };

  const getCorrelationTypeIcon = (type: string) => {
    switch (type) {
      case 'ioc_match': return <Target className="h-4 w-4" />;
      case 'vulnerability_exploit': return <AlertTriangle className="h-4 w-4" />;
      case 'attack_pattern': return <GitBranch className="h-4 w-4" />;
      default: return <Shield className="h-4 w-4" />;
    }
  };

  const getAssetTypeColor = (type: string) => {
    switch (type) {
      case 'server': return 'text-blue-400';
      case 'workstation': return 'text-green-400';
      case 'network': return 'text-purple-400';
      default: return 'text-yellow-400';
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-white flex items-center gap-2">
                <GitBranch className="h-5 w-5 text-blue-400" />
                Threat-to-Asset Correlation Engine
              </CardTitle>
              <CardDescription className="text-slate-400">
                Link external threat indicators to internal assets with quantified exposure scoring
              </CardDescription>
            </div>
            <Button 
              variant="outline" 
              size="sm"
              onClick={runCorrelationAnalysis}
              disabled={isProcessing}
              className="border-slate-600 text-blue-600 hover:bg-slate-700"
            >
              {isProcessing ? (
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              Run Analysis
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Correlation Statistics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Total Correlations</div>
              <div className="text-2xl font-bold text-white">{correlationStats.totalCorrelations}</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">High Confidence</div>
              <div className="text-2xl font-bold text-green-400">{correlationStats.highConfidenceCorrelations}</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Avg Accuracy</div>
              <div className="text-2xl font-bold text-blue-400">{(correlationStats.averageAccuracy * 100).toFixed(1)}%</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Status</div>
              <div className="text-sm font-medium text-white capitalize">{correlationStats.processingStatus}</div>
            </div>
          </div>

          {/* Active Correlations */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">High-Weight Correlations (Edge Weight &gt; 0.8)</h3>
            <div className="space-y-3">
              {correlationEdges.filter(edge => edge.weight > 0.8).map(edge => (
                <div key={edge.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      {getCorrelationTypeIcon(edge.correlationType)}
                      <div>
                        <div className="text-white font-medium">{edge.threatId} → {edge.assetId}</div>
                        <div className="text-sm text-slate-400 capitalize">{edge.correlationType.replace('_', ' ')}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm text-white">Weight: {edge.weight.toFixed(2)}</div>
                      <div className="text-xs text-slate-400">Confidence: {(edge.confidence * 100).toFixed(0)}%</div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-400">Correlation Strength</span>
                      <span className="text-white">{(edge.weight * 100).toFixed(0)}%</span>
                    </div>
                    <Progress value={edge.weight * 100} className="h-2" />
                    <div className="text-xs text-slate-500">
                      Last updated: {edge.lastUpdated.toLocaleTimeString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Threat Indicators */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Active Threat Indicators</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {threatIndicators.map(threat => (
                <div key={threat.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-orange-400" />
                      <span className="text-white font-medium">{threat.id}</span>
                    </div>
                    <Badge variant="outline" className={getSeverityColor(threat.severity)}>
                      {threat.severity}
                    </Badge>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Type:</span>
                      <span className="text-white uppercase">{threat.type}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Value:</span>
                      <span className="text-white font-mono text-xs">{threat.value}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Correlated Assets:</span>
                      <span className="text-white">{threat.correlatedAssets}</span>
                    </div>
                    <div className="text-xs text-slate-500">Source: {threat.source}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Asset Exposure Summary */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Asset Exposure Analysis</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {assetNodes.map(asset => (
                <div key={asset.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Shield className={`h-4 w-4 ${getAssetTypeColor(asset.type)}`} />
                      <div>
                        <div className="text-white font-medium">{asset.name}</div>
                        <div className="text-sm text-slate-400 capitalize">{asset.type}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm text-white">Risk: {asset.riskScore}/10</div>
                      <div className="text-xs text-slate-400">{asset.correlatedThreats} threats</div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-400">Exposure Level</span>
                      <span className="text-white">{(asset.exposureLevel * 100).toFixed(0)}%</span>
                    </div>
                    <Progress value={asset.exposureLevel * 100} className="h-2" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* REST API Endpoint Info */}
          <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
            <h3 className="text-lg font-semibold text-white mb-3">API Endpoint</h3>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="border-green-500 text-green-400">GET</Badge>
                <span className="text-white font-mono">/api/correlations</span>
              </div>
              <div className="text-slate-400">
                Returns correlation graph with edge weights, asset exposure scores, and threat mappings
              </div>
              <div className="text-xs text-slate-500">
                Auto-updates every 30 seconds when new threat data is ingested
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}