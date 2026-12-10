import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { GitCommit, History, RotateCcw, Download, Upload, CheckCircle } from 'lucide-react';

interface DatasetCommit {
  id: string;
  commitHash: string;
  timestamp: Date;
  author: string;
  message: string;
  recordsChanged: number;
  datasetSize: number;
  status: 'active' | 'archived' | 'rollback_target';
}

interface IngestBatch {
  id: string;
  batchId: string;
  source: string;
  recordsIngested: number;
  commitHash: string;
  ingestTime: Date;
  status: 'completed' | 'processing' | 'failed';
}

interface VersionControlStats {
  totalCommits: number;
  currentDatasetSize: number;
  lastCommitHash: string;
  retentionPeriod: number;
  storageUsed: number;
}

export function RiskDataVersionControl() {
  const [datasetCommits, setDatasetCommits] = useState<DatasetCommit[]>([
    { id: '1', commitHash: 'a1b2c3d4', timestamp: new Date(), author: 'system', message: 'Daily threat intel update', recordsChanged: 1247, datasetSize: 125847, status: 'active' },
    { id: '2', commitHash: 'e5f6g7h8', timestamp: new Date(Date.now() - 3600000), author: 'admin', message: 'Asset inventory sync', recordsChanged: 89, datasetSize: 124600, status: 'archived' },
    { id: '3', commitHash: 'i9j0k1l2', timestamp: new Date(Date.now() - 7200000), author: 'system', message: 'Vulnerability scan results', recordsChanged: 2156, datasetSize: 124511, status: 'archived' },
    { id: '4', commitHash: 'm3n4o5p6', timestamp: new Date(Date.now() - 10800000), author: 'system', message: 'SIEM log ingestion', recordsChanged: 5432, datasetSize: 122355, status: 'archived' },
    { id: '5', commitHash: 'q7r8s9t0', timestamp: new Date(Date.now() - 14400000), author: 'admin', message: 'Control framework update', recordsChanged: 156, datasetSize: 116923, status: 'rollback_target' }
  ]);

  const [ingestBatches, setIngestBatches] = useState<IngestBatch[]>([
    { id: '1', batchId: 'BATCH-2024-001', source: 'Threat Intelligence Feed', recordsIngested: 1247, commitHash: 'a1b2c3d4', ingestTime: new Date(), status: 'completed' },
    { id: '2', batchId: 'BATCH-2024-002', source: 'Asset Discovery', recordsIngested: 89, commitHash: 'e5f6g7h8', ingestTime: new Date(Date.now() - 3600000), status: 'completed' },
    { id: '3', batchId: 'BATCH-2024-003', source: 'Vulnerability Scanner', recordsIngested: 0, commitHash: '', ingestTime: new Date(), status: 'processing' }
  ]);

  const [versionStats, setVersionStats] = useState<VersionControlStats>({
    totalCommits: 1247,
    currentDatasetSize: 125847,
    lastCommitHash: 'a1b2c3d4',
    retentionPeriod: 90,
    storageUsed: 2.4
  });

  const [isRollingBack, setIsRollingBack] = useState(false);

  useEffect(() => {
    // Simulate real-time updates
    const interval = setInterval(() => {
      setVersionStats(prev => ({
        ...prev,
        currentDatasetSize: prev.currentDatasetSize + Math.floor(Math.random() * 50),
        storageUsed: prev.storageUsed + Math.random() * 0.01
      }));

      // Simulate batch processing completion
      setIngestBatches(prev => prev.map(batch => 
        batch.status === 'processing' && Math.random() < 0.3
          ? { ...batch, status: 'completed', recordsIngested: Math.floor(Math.random() * 1000) + 100, commitHash: 'x1y2z3a4' }
          : batch
      ));
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const rollbackToCommit = async (commitHash: string) => {
    setIsRollingBack(true);
    
    // Simulate rollback process
    setTimeout(() => {
      const targetCommit = datasetCommits.find(c => c.commitHash === commitHash);
      if (targetCommit) {
        setVersionStats(prev => ({
          ...prev,
          currentDatasetSize: targetCommit.datasetSize,
          lastCommitHash: commitHash
        }));
        
        setDatasetCommits(prev => prev.map(commit => ({
          ...commit,
          status: commit.commitHash === commitHash ? 'active' : 'archived'
        })));
      }
      setIsRollingBack(false);
    }, 3000);
  };

  const replayFromCommit = async (commitHash: string) => {
    // Simulate replay process
    const targetCommit = datasetCommits.find(c => c.commitHash === commitHash);
    if (targetCommit) {
      // Create new commit for replay
      const newCommit: DatasetCommit = {
        id: Date.now().toString(),
        commitHash: 'replay_' + commitHash.substring(0, 4),
        timestamp: new Date(),
        author: 'system',
        message: `Replay from commit ${commitHash}`,
        recordsChanged: targetCommit.recordsChanged,
        datasetSize: targetCommit.datasetSize,
        status: 'active'
      };
      
      setDatasetCommits(prev => [newCommit, ...prev.map(c => ({ ...c, status: 'archived' as const }))]);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'border-green-500 text-green-400';
      case 'rollback_target': return 'border-blue-500 text-blue-400';
      case 'completed': return 'border-green-500 text-green-400';
      case 'processing': return 'border-yellow-500 text-yellow-400';
      case 'failed': return 'border-red-500 text-red-400';
      default: return 'border-slate-500 text-slate-400';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed': return <CheckCircle className="h-4 w-4" />;
      default: return <GitCommit className="h-4 w-4" />;
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-white flex items-center gap-2">
                <History className="h-5 w-5 text-blue-400" />
                Risk Data Version Control
              </CardTitle>
              <CardDescription className="text-slate-400">
                Maintain dataset lineage and version tracking for audit compliance
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button 
                variant="outline" 
                size="sm"
                className="border-slate-600 text-blue-600 hover:bg-slate-700"
              >
                <Download className="h-4 w-4 mr-2" />
                Export History
              </Button>
              <Button 
                variant="outline" 
                size="sm"
                className="border-slate-600 text-blue-600 hover:bg-slate-700"
              >
                <Upload className="h-4 w-4 mr-2" />
                Import Backup
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Version Control Statistics */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Total Commits</div>
              <div className="text-2xl font-bold text-white">{versionStats.totalCommits}</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Dataset Size</div>
              <div className="text-2xl font-bold text-blue-400">{versionStats.currentDatasetSize.toLocaleString()}</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Current Hash</div>
              <div className="text-sm font-mono text-white">{versionStats.lastCommitHash}</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Retention</div>
              <div className="text-2xl font-bold text-green-400">{versionStats.retentionPeriod}d</div>
            </div>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Storage Used</div>
              <div className="text-2xl font-bold text-purple-400">{versionStats.storageUsed.toFixed(1)}GB</div>
            </div>
          </div>

          {/* Commit History */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Dataset Commit History</h3>
            <div className="space-y-3">
              {datasetCommits.map(commit => (
                <div key={commit.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <GitCommit className="h-4 w-4 text-blue-400" />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-white font-mono text-sm">{commit.commitHash}</span>
                          <Badge variant="outline" className={getStatusColor(commit.status)}>
                            {commit.status.replace('_', ' ')}
                          </Badge>
                        </div>
                        <div className="text-sm text-slate-400">{commit.message}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {commit.status !== 'active' && (
                        <>
                          <Button 
                            variant="outline" 
                            size="sm"
                            onClick={() => rollbackToCommit(commit.commitHash)}
                            disabled={isRollingBack}
                            className="border-slate-600 text-blue-600 hover:bg-slate-700"
                          >
                            <RotateCcw className="h-3 w-3 mr-1" />
                            Rollback
                          </Button>
                          <Button 
                            variant="outline" 
                            size="sm"
                            onClick={() => replayFromCommit(commit.commitHash)}
                            className="border-slate-600 text-blue-600 hover:bg-slate-700"
                          >
                            <History className="h-3 w-3 mr-1" />
                            Replay
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-4 text-sm">
                    <div>
                      <span className="text-slate-400">Author:</span>
                      <div className="text-white">{commit.author}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Records Changed:</span>
                      <div className="text-white">{commit.recordsChanged.toLocaleString()}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Dataset Size:</span>
                      <div className="text-white">{commit.datasetSize.toLocaleString()}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Timestamp:</span>
                      <div className="text-white">{commit.timestamp.toLocaleString()}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Ingest Batch Tracking */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Recent Ingest Batches</h3>
            <div className="space-y-3">
              {ingestBatches.map(batch => (
                <div key={batch.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                      {getStatusIcon(batch.status)}
                      <div>
                        <div className="text-white font-medium">{batch.batchId}</div>
                        <div className="text-sm text-slate-400">{batch.source}</div>
                      </div>
                    </div>
                    <Badge variant="outline" className={getStatusColor(batch.status)}>
                      {batch.status}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-4 text-sm">
                    <div>
                      <span className="text-slate-400">Records Ingested:</span>
                      <div className="text-white">{batch.recordsIngested.toLocaleString()}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Commit Hash:</span>
                      <div className="text-white font-mono">{batch.commitHash || 'Pending'}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Ingest Time:</span>
                      <div className="text-white">{batch.ingestTime.toLocaleString()}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Append-Only Table Schema */}
          <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
            <h3 className="text-lg font-semibold text-white mb-3">Risk Dataset History Schema</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-blue-400 font-medium mb-2">Core Fields</div>
                <div className="space-y-1 text-blue-600">
                  <div>• commit_id (UUID)</div>
                  <div>• commit_hash (SHA256)</div>
                  <div>• timestamp (UTC)</div>
                  <div>• author (string)</div>
                </div>
              </div>
              <div>
                <div className="text-green-400 font-medium mb-2">Dataset Info</div>
                <div className="space-y-1 text-blue-600">
                  <div>• dataset_size (int)</div>
                  <div>• records_changed (int)</div>
                  <div>• operation_type (enum)</div>
                  <div>• batch_id (string)</div>
                </div>
              </div>
              <div>
                <div className="text-yellow-400 font-medium mb-2">Lineage</div>
                <div className="space-y-1 text-blue-600">
                  <div>• parent_commit (UUID)</div>
                  <div>• source_system (string)</div>
                  <div>• data_checksum (hash)</div>
                  <div>• validation_status (enum)</div>
                </div>
              </div>
              <div>
                <div className="text-purple-400 font-medium mb-2">Metadata</div>
                <div className="space-y-1 text-blue-600">
                  <div>• commit_message (text)</div>
                  <div>• tags (json)</div>
                  <div>• retention_policy (int)</div>
                  <div>• archived_at (timestamp)</div>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}