import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ThreatIndicator } from '@/hooks/useRealTimeData';
import { AlertTriangle, Shield, Clock, Target } from 'lucide-react';

interface ThreatCardProps {
  threat: ThreatIndicator;
}

export const ThreatCard: React.FC<ThreatCardProps> = ({ threat }) => {
  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'critical':
        return 'bg-red-600 text-white';
      case 'high':
        return 'bg-orange-600 text-white';
      case 'medium':
        return 'bg-yellow-600 text-black';
      case 'low':
        return 'bg-green-600 text-white';
      default:
        return 'bg-gray-600 text-white';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-red-100 text-red-800 border-red-200';
      case 'investigating':
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';
      case 'resolved':
        return 'bg-green-100 text-green-800 border-green-200';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  const getTypeIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case 'malware':
        return <AlertTriangle className="h-4 w-4" />;
      case 'phishing':
        return <Target className="h-4 w-4" />;
      case 'network anomaly':
        return <Shield className="h-4 w-4" />;
      default:
        return <AlertTriangle className="h-4 w-4" />;
    }
  };

  return (
    <Card className="bg-slate-700/50 border-slate-600 hover:bg-slate-700/70 transition-colors">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium text-slate-200 flex items-center gap-2">
            {getTypeIcon(threat.type)}
            {threat.type}
          </CardTitle>
          <Badge className={getSeverityColor(threat.severity)}>
            {threat.severity.toUpperCase()}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-blue-600">{threat.description}</p>
        
        <div className="flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {new Date(threat.timestamp).toLocaleTimeString()}
          </div>
          <div className="flex items-center gap-1">
            <span>Confidence: {threat.confidence}%</span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex flex-wrap gap-1">
            {threat.tags.map((tag: string, index: number) => (
              <Badge key={index} variant="outline" className="text-xs border-slate-500 text-slate-400">
                {tag}
              </Badge>
            ))}
          </div>
          <Badge variant="outline" className={getStatusColor(threat.status)}>
            {threat.status}
          </Badge>
        </div>

        {threat.ioc && (
          <div className="text-xs text-slate-400 font-mono bg-slate-800 p-2 rounded">
            IOC: {threat.ioc}
          </div>
        )}

        <div className="text-xs text-slate-500">
          Source: {threat.source}
        </div>
      </CardContent>
    </Card>
  );
};