import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Activity, RefreshCw, AlertCircle, CheckCircle, Clock } from 'lucide-react';

interface TelemetryFeed {
  id: string;
  name: string;
  status: 'active' | 'inactive' | 'error';
  lastUpdate: Date;
  confidence: number;
}

interface RiskRecalibration {
  id: string;
  timestamp: Date;
  previousScore: number;
  newScore: number;
  trigger: string;
  confidence: number;
}

export function CRQQuantificationEngine() {
  const [telemetryFeeds, setTelemetryFeeds] = useState<TelemetryFeed[]>([
    { id: '1', name: 'SIEM Feed', status: 'active', lastUpdate: new Date(), confidence: 0.95 },
    { id: '2', name: 'Threat Intel', status: 'active', lastUpdate: new Date(), confidence: 0.88 },
    { id: '3', name: 'Vulnerability Scanner', status: 'active', lastUpdate: new Date(), confidence: 0.92 },
    { id: '4', name: 'Network Monitor', status: 'error', lastUpdate: new Date(Date.now() - 300000), confidence: 0.0 }
  ]);

  const [recentRecalibrations, setRecentRecalibrations] = useState<RiskRecalibration[]>([
    { id: '1', timestamp: new Date(), previousScore: 73, newScore: 76, trigger: 'New CVE detected', confidence: 0.91 },
    { id: '2', timestamp: new Date(Date.now() - 120000), previousScore: 71, newScore: 73, trigger: 'Asset inventory change', confidence: 0.87 },
    { id: '3', timestamp: new Date(Date.now() - 300000), previousScore: 69, newScore: 71, trigger: 'Threat intel update', confidence: 0.94 }
  ]);

  const [isRecalibrating, setIsRecalibrating] = useState(false);
  const [lastRecalibration, setLastRecalibration] = useState<Date>(new Date());

  const triggerRecalibration = useCallback(async (trigger: string) => {
    setIsRecalibrating(true);
    
    // Simulate recalibration process
    setTimeout(() => {
      const previousScore = recentRecalibrations[0]?.newScore || 73;
      const newScore = Math.max(0, Math.min(100, previousScore + Math.floor(Math.random() * 10) - 5));
      
      const newRecalibration: RiskRecalibration = {
        id: Date.now().toString(),
        timestamp: new Date(),
        previousScore,
        newScore,
        trigger,
        confidence: Math.random() * 0.2 + 0.8
      };

      setRecentRecalibrations(prev => [newRecalibration, ...prev.slice(0, 4)]);
      setLastRecalibration(new Date());
      setIsRecalibrating(false);
    }, 2000);
  }, [recentRecalibrations]);

  useEffect(() => {
    // Simulate real-time telemetry updates
    const interval = setInterval(() => {
      setTelemetryFeeds(prev => prev.map(feed => ({
        ...feed,
        lastUpdate: feed.status === 'active' ? new Date() : feed.lastUpdate,
        confidence: feed.status === 'active' ? Math.max(0.8, Math.min(0.99, feed.confidence + (Math.random() - 0.5) * 0.02)) : feed.confidence
      })));

      // Randomly trigger recalibrations
      if (Math.random() < 0.1) {
        triggerRecalibration('Automated telemetry update');
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [triggerRecalibration]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active': return <CheckCircle className="h-4 w-4 text-green-400" />;
      case 'error': return <AlertCircle className="h-4 w-4 text-red-400" />;
      default: return <Clock className="h-4 w-4 text-yellow-400" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'border-green-500 text-green-400';
      case 'error': return 'border-red-500 text-red-400';
      default: return 'border-yellow-500 text-yellow-400';
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-white flex items-center gap-2">
                <Activity className="h-5 w-5 text-blue-400" />
                Dynamic CRQ Quantification Engine
              </CardTitle>
              <CardDescription className="text-slate-400">
                Real-time cyber risk model recalibration using live telemetry feeds
              </CardDescription>
            </div>
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => triggerRecalibration('Manual trigger')}
              disabled={isRecalibrating}
              className="border-slate-600 text-blue-600 hover:bg-slate-700"
            >
              {isRecalibrating ? (
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              Recalibrate
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Telemetry Feeds Status */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Live Telemetry Feeds</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {telemetryFeeds.map(feed => (
                <div key={feed.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      {getStatusIcon(feed.status)}
                      <span className="text-white font-medium">{feed.name}</span>
                    </div>
                    <Badge variant="outline" className={getStatusColor(feed.status)}>
                      {feed.status}
                    </Badge>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-400">Confidence</span>
                      <span className="text-white">{(feed.confidence * 100).toFixed(1)}%</span>
                    </div>
                    <Progress value={feed.confidence * 100} className="h-2" />
                    <div className="text-xs text-slate-500">
                      Last update: {feed.lastUpdate.toLocaleTimeString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Recent Recalibrations */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-4">Recent Risk Recalibrations</h3>
            <div className="space-y-3">
              {recentRecalibrations.map(recal => (
                <div key={recal.id} className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${recal.newScore > recal.previousScore ? 'bg-red-400' : 'bg-green-400'}`} />
                      <span className="text-white font-medium">{recal.trigger}</span>
                    </div>
                    <span className="text-xs text-slate-400">{recal.timestamp.toLocaleTimeString()}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-4 text-sm">
                    <div>
                      <span className="text-slate-400">Previous Score</span>
                      <div className="text-white font-medium">{recal.previousScore}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">New Score</span>
                      <div className="text-white font-medium">{recal.newScore}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Confidence</span>
                      <div className="text-white font-medium">{(recal.confidence * 100).toFixed(1)}%</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Status Summary */}
          <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
              <div>
                <div className="text-2xl font-bold text-green-400">{telemetryFeeds.filter(f => f.status === 'active').length}</div>
                <div className="text-xs text-slate-400">Active Feeds</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-blue-400">{recentRecalibrations.length}</div>
                <div className="text-xs text-slate-400">Recent Updates</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-yellow-400">
                  {Math.round((Date.now() - lastRecalibration.getTime()) / 1000)}s
                </div>
                <div className="text-xs text-slate-400">Last Update</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-purple-400">
                  {(telemetryFeeds.reduce((acc, f) => acc + f.confidence, 0) / telemetryFeeds.length * 100).toFixed(0)}%
                </div>
                <div className="text-xs text-slate-400">Avg Confidence</div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}