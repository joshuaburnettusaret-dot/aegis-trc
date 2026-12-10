import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ThreatIndicator } from '@/hooks/useRealTimeData';
import { Search, AlertTriangle, Shield, Target, Clock, Eye, Download, CheckCircle, FileText } from 'lucide-react';
import { toast } from 'sonner';

interface ThreatExplorerProps {
  threats: ThreatIndicator[];
}

export const ThreatExplorer: React.FC<ThreatExplorerProps> = ({ threats }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [selectedThreat, setSelectedThreat] = useState<ThreatIndicator | null>(null);
  const [showInvestigateDialog, setShowInvestigateDialog] = useState(false);
  const [showResolveDialog, setShowResolveDialog] = useState(false);
  const [investigationNotes, setInvestigationNotes] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [assignedTo, setAssignedTo] = useState('');

  const filteredThreats = useMemo(() => {
    return threats.filter(threat => {
      const matchesSearch = threat.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          threat.type.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          threat.tags.some((tag: string) => tag.toLowerCase().includes(searchTerm.toLowerCase()));
      
      const matchesSeverity = severityFilter === 'all' || threat.severity === severityFilter;
      const matchesStatus = statusFilter === 'all' || threat.status === statusFilter;
      const matchesType = typeFilter === 'all' || threat.type === typeFilter;

      return matchesSearch && matchesSeverity && matchesStatus && matchesType;
    });
  }, [threats, searchTerm, severityFilter, statusFilter, typeFilter]);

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

  const handleInvestigate = () => {
    if (!selectedThreat) return;
    setShowInvestigateDialog(true);
  };

  const handleStartInvestigation = () => {
    if (!selectedThreat) return;

    // Update threat status to investigating
    if (selectedThreat) {
      selectedThreat.status = 'investigating';
    }

    // Log investigation start
    toast.success('Investigation Started', {
      description: `Investigation initiated for ${selectedThreat.type} threat. Assigned to: ${assignedTo || 'Current User'}`,
    });

    // Create investigation record (in real app, this would be an API call)
    const investigationRecord = {
      threatId: selectedThreat.id,
      startTime: new Date().toISOString(),
      assignedTo: assignedTo || 'Current User',
      notes: investigationNotes,
      status: 'in-progress',
    };

    console.log('Investigation Record Created:', investigationRecord);

    // Reset form and close dialog
    setInvestigationNotes('');
    setAssignedTo('');
    setShowInvestigateDialog(false);
  };

  const handleMarkAsResolved = () => {
    if (!selectedThreat) return;
    setShowResolveDialog(true);
  };

  const handleConfirmResolution = () => {
    if (!selectedThreat) return;

    // Update threat status to resolved
    if (selectedThreat) {
      selectedThreat.status = 'resolved';
    }

    // Log resolution
    toast.success('Threat Resolved', {
      description: `${selectedThreat.type} threat has been marked as resolved.`,
    });

    // Create resolution record (in real app, this would be an API call)
    const resolutionRecord = {
      threatId: selectedThreat.id,
      resolvedTime: new Date().toISOString(),
      resolvedBy: 'Current User',
      resolutionNotes: resolutionNotes,
      status: 'resolved',
    };

    console.log('Resolution Record Created:', resolutionRecord);

    // Reset form and close dialog
    setResolutionNotes('');
    setShowResolveDialog(false);
  };

  const handleExportDetails = () => {
    if (!selectedThreat) return;

    // Create detailed export data
    const exportData = {
      threatId: selectedThreat.id,
      type: selectedThreat.type,
      severity: selectedThreat.severity,
      description: selectedThreat.description,
      source: selectedThreat.source,
      confidence: selectedThreat.confidence,
      status: selectedThreat.status,
      timestamp: selectedThreat.timestamp,
      ioc: selectedThreat.ioc,
      tags: selectedThreat.tags,
      exportedAt: new Date().toISOString(),
      exportedBy: 'Current User',
    };

    // Convert to JSON with formatting
    const jsonString = JSON.stringify(exportData, null, 2);

    // Create blob and download
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `threat-${selectedThreat.id}-${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    // Show success notification
    toast.success('Export Complete', {
      description: `Threat details exported successfully as JSON file.`,
    });

    console.log('Exported Threat Data:', exportData);
  };

  const threatTypes = [...new Set(threats.map(t => t.type))];

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white flex items-center gap-2">
            <Search className="h-5 w-5" />
            Threat Intelligence Explorer
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Search and Filters */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-2">
              <Input
                placeholder="Search threats, descriptions, or tags..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bg-slate-700 border-slate-600 text-white"
              />
            </div>
            
            <Select value={severityFilter} onValueChange={setSeverityFilter}>
              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                <SelectValue placeholder="Severity" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Severities</SelectItem>
                <SelectItem value="critical">Critical</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="investigating">Investigating</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
              </SelectContent>
            </Select>

            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {threatTypes.map(type => (
                  <SelectItem key={type} value={type}>{type}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Results Summary */}
          <div className="flex items-center justify-between">
            <div className="text-slate-400">
              Showing {filteredThreats.length} of {threats.length} threats
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Threat List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader>
            <CardTitle className="text-white">Threat Indicators</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 max-h-96 overflow-y-auto">
            {filteredThreats.map((threat) => (
              <Card 
                key={threat.id} 
                className="bg-slate-700/50 border-slate-600 hover:bg-slate-700/70 transition-colors cursor-pointer"
                onClick={() => setSelectedThreat(threat)}
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center gap-2">
                      {getTypeIcon(threat.type)}
                      <span className="font-medium text-slate-200">{threat.type}</span>
                    </div>
                    <Badge className={getSeverityColor(threat.severity)}>
                      {threat.severity}
                    </Badge>
                  </div>
                  
                  <p className="text-sm text-blue-600 mb-2">{threat.description}</p>
                  
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <div className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {new Date(threat.timestamp).toLocaleString()}
                    </div>
                    <Badge variant="outline" className={getStatusColor(threat.status)}>
                      {threat.status}
                    </Badge>
                  </div>
                  
                  <div className="flex flex-wrap gap-1 mt-2">
                    {threat.tags.slice(0, 3).map((tag: string, index: number) => (
                      <Badge key={index} variant="outline" className="text-xs border-slate-500 text-slate-400">
                        {tag}
                      </Badge>
                    ))}
                    {threat.tags.length > 3 && (
                      <Badge variant="outline" className="text-xs border-slate-500 text-slate-400">
                        +{threat.tags.length - 3}
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </CardContent>
        </Card>

        {/* Threat Details */}
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader>
            <CardTitle className="text-white flex items-center gap-2">
              <Eye className="h-5 w-5" />
              Threat Details
            </CardTitle>
          </CardHeader>
          <CardContent>
            {selectedThreat ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                    {getTypeIcon(selectedThreat.type)}
                    {selectedThreat.type}
                  </h3>
                  <Badge className={getSeverityColor(selectedThreat.severity)}>
                    {selectedThreat.severity.toUpperCase()}
                  </Badge>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-medium text-blue-600">Description</label>
                    <p className="text-slate-200 mt-1">{selectedThreat.description}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm font-medium text-blue-600">Source</label>
                      <p className="text-slate-200 mt-1">{selectedThreat.source}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-blue-600">Confidence</label>
                      <p className="text-slate-200 mt-1">{selectedThreat.confidence}%</p>
                    </div>
                  </div>

                  <div>
                    <label className="text-sm font-medium text-blue-600">Status</label>
                    <div className="mt-1">
                      <Badge variant="outline" className={getStatusColor(selectedThreat.status)}>
                        {selectedThreat.status}
                      </Badge>
                    </div>
                  </div>

                  <div>
                    <label className="text-sm font-medium text-blue-600">Timestamp</label>
                    <p className="text-slate-200 mt-1">{new Date(selectedThreat.timestamp).toLocaleString()}</p>
                  </div>

                  {selectedThreat.ioc && (
                    <div>
                      <label className="text-sm font-medium text-blue-600">Indicator of Compromise</label>
                      <div className="mt-1 p-2 bg-slate-700 rounded font-mono text-sm text-slate-200">
                        {selectedThreat.ioc}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="text-sm font-medium text-blue-600">Tags</label>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {selectedThreat.tags.map((tag: string, index: number) => (
                        <Badge key={index} variant="outline" className="border-slate-500 text-blue-600">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 pt-4">
                  <Button 
                    size="sm" 
                    className="bg-blue-600 hover:bg-blue-700"
                    onClick={handleInvestigate}
                  >
                    <FileText className="h-4 w-4 mr-2" />
                    Investigate
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="border-slate-600 text-blue-600 hover:bg-slate-700"
                    onClick={handleMarkAsResolved}
                  >
                    <CheckCircle className="h-4 w-4 mr-2" />
                    Mark as Resolved
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="border-slate-600 text-blue-600 hover:bg-slate-700"
                    onClick={handleExportDetails}
                  >
                    <Download className="h-4 w-4 mr-2" />
                    Export Details
                  </Button>
                </div>
              </div>
            ) : (
              <div className="text-center text-slate-400 py-8">
                <Eye className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Select a threat indicator to view details</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Investigation Dialog */}
      <Dialog open={showInvestigateDialog} onOpenChange={setShowInvestigateDialog}>
        <DialogContent className="bg-slate-800 border-slate-700 text-white">
          <DialogHeader>
            <DialogTitle className="text-white">Start Investigation</DialogTitle>
            <DialogDescription className="text-slate-400">
              Begin investigating this threat. Provide details about the investigation process.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="assignedTo" className="text-slate-300">Assign To</Label>
              <Input
                id="assignedTo"
                placeholder="Enter analyst name or leave blank for self-assignment"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="bg-slate-700 border-slate-600 text-white"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="investigationNotes" className="text-slate-300">Investigation Notes</Label>
              <Textarea
                id="investigationNotes"
                placeholder="Enter initial investigation notes, observations, or action items..."
                value={investigationNotes}
                onChange={(e) => setInvestigationNotes(e.target.value)}
                className="bg-slate-700 border-slate-600 text-white min-h-[120px]"
              />
            </div>
            {selectedThreat && (
              <div className="p-3 bg-slate-700/50 rounded-lg border border-slate-600">
                <p className="text-sm text-slate-400 mb-1">Threat Type:</p>
                <p className="text-white font-medium">{selectedThreat.type}</p>
                <p className="text-sm text-slate-400 mt-2 mb-1">Severity:</p>
                <Badge className={getSeverityColor(selectedThreat.severity)}>
                  {selectedThreat.severity.toUpperCase()}
                </Badge>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setShowInvestigateDialog(false)}
              className="border-slate-600 text-slate-300 hover:bg-slate-700"
            >
              Cancel
            </Button>
            <Button 
              onClick={handleStartInvestigation}
              className="bg-blue-600 hover:bg-blue-700"
            >
              Start Investigation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resolution Dialog */}
      <Dialog open={showResolveDialog} onOpenChange={setShowResolveDialog}>
        <DialogContent className="bg-slate-800 border-slate-700 text-white">
          <DialogHeader>
            <DialogTitle className="text-white">Mark Threat as Resolved</DialogTitle>
            <DialogDescription className="text-slate-400">
              Confirm that this threat has been resolved. Provide resolution details.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="resolutionNotes" className="text-slate-300">Resolution Notes</Label>
              <Textarea
                id="resolutionNotes"
                placeholder="Describe how the threat was resolved, actions taken, and any follow-up required..."
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                className="bg-slate-700 border-slate-600 text-white min-h-[120px]"
              />
            </div>
            {selectedThreat && (
              <div className="p-3 bg-slate-700/50 rounded-lg border border-slate-600">
                <p className="text-sm text-slate-400 mb-1">Threat Type:</p>
                <p className="text-white font-medium">{selectedThreat.type}</p>
                <p className="text-sm text-slate-400 mt-2 mb-1">Description:</p>
                <p className="text-slate-300 text-sm">{selectedThreat.description}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setShowResolveDialog(false)}
              className="border-slate-600 text-slate-300 hover:bg-slate-700"
            >
              Cancel
            </Button>
            <Button 
              onClick={handleConfirmResolution}
              className="bg-green-600 hover:bg-green-700"
            >
              <CheckCircle className="h-4 w-4 mr-2" />
              Confirm Resolution
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};