import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Database, CheckCircle, AlertCircle, RefreshCw, FileText } from 'lucide-react';

interface SchemaMapping {
  id: string;
  sourceField: string;
  targetField: string;
  dataType: string;
  mappingRule: string;
  confidence: number;
  status: 'mapped' | 'partial' | 'unmapped';
}

interface TelemetryFeed {
  id: string;
  name: string;
  fieldsTotal: number;
  fieldsMapped: number;
  completenessScore: number;
  lastProcessed: Date;
  status: 'active' | 'processing' | 'error';
}

interface NormalizationStats {
  totalRecords: number;
  successfulMappings: number;
  mappingSuccessRate: number;
  dataCompletenessScore: number;
  lastUpdate: Date;
}

export function RiskDataOntologyNormalizer() {
  const [schemaMappings] = useState<SchemaMapping[]>([
    { id: '1', sourceField: 'host_ip', targetField: 'asset.network_address', dataType: 'string', mappingRule: 'direct_mapping', confidence: 0.98, status: 'mapped' },
    { id: '2', sourceField: 'cve_id', targetField: 'vulnerability.identifier', dataType: 'string', mappingRule: 'regex_extract', confidence: 0.95, status: 'mapped' },
    { id: '3', sourceField: 'severity_score', targetField: 'vulnerability.cvss_score', dataType: 'float', mappingRule: 'normalize_0_10', confidence: 0.92, status: 'mapped' },
    { id: '4', sourceField: 'control_name', targetField: 'control.identifier', dataType: 'string', mappingRule: 'taxonomy_lookup', confidence: 0.88, status: 'mapped' },
    { id: '5', sourceField: 'business_impact', targetField: 'impact.financial_loss', dataType: 'currency', mappingRule: 'currency_convert', confidence: 0.85, status: 'partial' },
    { id: '6', sourceField: 'unknown_field', targetField: '', dataType: 'unknown', mappingRule: '', confidence: 0.0, status: 'unmapped' }
  ]);

  const [telemetryFeeds, setTelemetryFeeds] = useState<TelemetryFeed[]>([
    { id: '1', name: 'SIEM Feed', fieldsTotal: 45, fieldsMapped: 43, completenessScore: 0.96, lastProcessed: new Date(), status: 'active' },
    { id: '2', name: 'Vulnerability Scanner', fieldsTotal: 32, fieldsMapped: 30, completenessScore: 0.94, lastProcessed: new Date(), status: 'active' },
    { id: '3', name: 'Asset Inventory', fieldsTotal: 28, fieldsMapped: 26, completenessScore: 0.93, lastProcessed: new Date(), status: 'active' },
    { id: '4', name: 'Threat Intelligence', fieldsTotal: 38, fieldsMapped: 32, completenessScore: 0.84, lastProcessed: new Date(), status: 'processing' }
  ]);

  const [normalizationStats, setNormalizationStats] = useState<NormalizationStats>({
    totalRecords: 125847,
    successfulMappings: 119554,
    mappingSuccessRate: 0.95,
    dataCompletenessScore: 0.92,
    lastUpdate: new Date()
  });

  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    // Simulate real-time updates
    const interval = setInterval(() => {
      setTelemetryFeeds(prev => prev.map(feed => ({
        ...feed,
        lastProcessed: feed.status === 'active' ? new Date() : feed.lastProcessed,
        completenessScore: feed.status === 'active' 
          ? Math.max(0.8, Math.min(0.99, feed.completenessScore + (Math.random() - 0.5) * 0.02))
          : feed.completenessScore
      })));

      setNormalizationStats(prev => ({
        ...prev,
        totalRecords: prev.totalRecords + Math.floor(Math.random() * 50),
        successfulMappings: prev.successfulMappings + Math.floor(Math.random() * 47),
        mappingSuccessRate: Math.min(0.99, Math.max(0.90, prev.mappingSuccessRate + (Math.random() - 0.5) * 0.01)),
        lastUpdate: new Date()
      }));
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const runNormalization = async () => {
    setIsProcessing(true);
    
    // Simulate processing
    setTimeout(() => {
      setNormalizationStats(prev => ({
        ...prev,
        totalRecords: prev.totalRecords + 1000,
        successfulMappings: prev.successfulMappings + 950,
        mappingSuccessRate: 0.95,
        dataCompletenessScore: Math.min(0.99, prev.dataCompletenessScore + 0.01),
        lastUpdate: new Date()
      }));
      setIsProcessing(false);
    }, 3000);
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'mapped': return <CheckCircle className="h-4 w-4 text-green-400" />;
      case 'partial': return <AlertCircle className="h-4 w-4 text-yellow-400" />;
      default: return <AlertCircle className="h-4 w-4 text-red-400" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'mapped': return 'border-green-500 text-green-400';
      case 'partial': return 'border-yellow-500 text-yellow-400';
      default: return 'border-red-500 text-red-400';
    }
  };

  const getFeedStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'border-green-500 text-green-400';
      case 'processing': return 'border-blue-500 text-blue-400';
      default: return 'border-red-500 text-red-400';
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-white flex items-center gap-2">
                <Database className="h-5 w-5 text-blue-400" />
                Risk Data Ontology Normalizer
              </CardTitle>
              <CardDescription className="text-slate-400">
                Standardize telemetry fields into unified risk ontology schema
              </CardDescription>
            </div>
            <Button 
              variant="outline" 
              size="sm"
              onClick={runNormalization}
              disabled={isProcessing}
              className="border-slate-600 text-blue-600 hover:bg-slate-700"
            >
              {isProcessing ? (
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              Normalize Data
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Normalization Statistics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Total Records</div>
              <div className="text-2xl font-bold text-white">{normalizationStats.totalRecords.toLocaleString()}</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Success Rate</div>
              <div className="text-2xl font-bold text-green-400">{(normalizationStats.mappingSuccessRate * 100).toFixed(1)}%</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Completeness</div>
              <div className="text-2xl font-bold text-blue-400">{(normalizationStats.dataCompletenessScore * 100).toFixed(1)}%</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Last Update</div>
              <div className="text-sm font-medium text-white">{normalizationStats.lastUpdate.toLocaleTimeString()}</div>
            </div>
          </div>

          {/* Schema Mapping Table */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Schema Mapping Configuration</h3>
            <div className="bg-slate-900/50 rounded-lg border border-slate-600 overflow-hidden">
              <div className="grid grid-cols-6 gap-4 p-4 bg-slate-800/50 border-b border-slate-600 text-sm font-medium text-blue-600">
                <div>Source Field</div>
                <div>Target Field</div>
                <div>Data Type</div>
                <div>Mapping Rule</div>
                <div>Confidence</div>
                <div>Status</div>
              </div>
              {schemaMappings.map(mapping => (
                <div key={mapping.id} className="grid grid-cols-6 gap-4 p-4 border-b border-slate-700 last:border-b-0 text-sm">
                  <div className="text-white font-mono">{mapping.sourceField}</div>
                  <div className="text-blue-300 font-mono">{mapping.targetField || 'N/A'}</div>
                  <div className="text-blue-600">{mapping.dataType}</div>
                  <div className="text-blue-600">{mapping.mappingRule || 'N/A'}</div>
                  <div className="text-white">{mapping.confidence > 0 ? `${(mapping.confidence * 100).toFixed(0)}%` : 'N/A'}</div>
                  <div>
                    <Badge variant="outline" className={getStatusColor(mapping.status)}>
                      {getStatusIcon(mapping.status)}
                      <span className="ml-1">{mapping.status}</span>
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Telemetry Feed Status */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Feed Processing Status</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {telemetryFeeds.map(feed => (
                <div key={feed.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-blue-400" />
                      <span className="text-white font-medium">{feed.name}</span>
                    </div>
                    <Badge variant="outline" className={getFeedStatusColor(feed.status)}>
                      {feed.status}
                    </Badge>
                  </div>
                  <div className="space-y-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-400">Fields Mapped</span>
                      <span className="text-white">{feed.fieldsMapped}/{feed.fieldsTotal}</span>
                    </div>
                    <Progress value={(feed.fieldsMapped / feed.fieldsTotal) * 100} className="h-2" />
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-400">Completeness Score</span>
                      <span className="text-white">{(feed.completenessScore * 100).toFixed(1)}%</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Last processed: {feed.lastProcessed.toLocaleTimeString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Unified Risk Model Schema */}
          <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
            <h3 className="text-lg font-semibold text-white mb-3">Unified Risk Model Schema</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-blue-400 font-medium mb-2">Asset</div>
                <div className="space-y-1 text-blue-600">
                  <div>• unique_asset_id</div>
                  <div>• network_address</div>
                  <div>• asset_type</div>
                  <div>• business_value</div>
                </div>
              </div>
              <div>
                <div className="text-green-400 font-medium mb-2">Vulnerability</div>
                <div className="space-y-1 text-blue-600">
                  <div>• identifier</div>
                  <div>• cvss_score</div>
                  <div>• exploitability</div>
                  <div>• patch_available</div>
                </div>
              </div>
              <div>
                <div className="text-yellow-400 font-medium mb-2">Control</div>
                <div className="space-y-1 text-blue-600">
                  <div>• identifier</div>
                  <div>• effectiveness</div>
                  <div>• coverage_scope</div>
                  <div>• implementation_status</div>
                </div>
              </div>
              <div>
                <div className="text-red-400 font-medium mb-2">Impact</div>
                <div className="space-y-1 text-blue-600">
                  <div>• financial_loss</div>
                  <div>• operational_impact</div>
                  <div>• reputation_damage</div>
                  <div>• regulatory_penalty</div>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}