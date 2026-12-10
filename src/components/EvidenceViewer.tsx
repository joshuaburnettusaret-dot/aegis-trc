import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { 
  FileText, 
  Download, 
  Upload, 
  Eye, 
  Tag,
  Hash,
  FileIcon,
  Image,
  Shield,
  AlertCircle
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { toast } from 'sonner';

interface ComplianceEvidence {
  id: string;
  control_id: string;
  evidence_type: 'document' | 'screenshot' | 'log_export' | 'policy' | 'procedure';
  file_name: string;
  file_hash: string;
  file_size_bytes: number;
  mime_type?: string;
  version: number;
  uploaded_by_name: string;
  uploaded_at: string;
  notes?: string;
  tags: string[];
  virus_scan_status: 'pending' | 'clean' | 'infected' | 'error';
  control_title: string;
  framework_name: string;
}

interface EvidenceVersion {
  id: string;
  version: number;
  file_hash: string;
  uploaded_by_name: string;
  uploaded_at: string;
  change_notes?: string;
}

interface ComplianceControl {
  id: string;
  control_id: string;
  title: string;
  family: string;
  framework_name: string;
}

interface EvidenceViewerProps {
  tenantId: string;
  controlId?: string;
  onEvidenceUploaded?: () => void;
}

export function EvidenceViewer({ tenantId, controlId, onEvidenceUploaded }: EvidenceViewerProps) {
  const [evidence, setEvidence] = useState<ComplianceEvidence[]>([]);
  const [controls, setControls] = useState<ComplianceControl[]>([]);
  const [selectedEvidence, setSelectedEvidence] = useState<ComplianceEvidence | null>(null);
  const [evidenceVersions, setEvidenceVersions] = useState<EvidenceVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [viewerDialogOpen, setViewerDialogOpen] = useState(false);
  const [versionsDialogOpen, setVersionsDialogOpen] = useState(false);

  // Upload form state
  const [uploadForm, setUploadForm] = useState({
    control_id: controlId || '',
    evidence_type: 'document' as ComplianceEvidence['evidence_type'],
    file: null as File | null,
    notes: '',
    tags: [] as string[],
  });

  const { user } = useAuth();

  useEffect(() => {
    loadData();
  }, [tenantId, controlId]);

  const loadData = async () => {
    try {
      setLoading(true);

      // Load evidence
      const evidenceUrl = controlId 
        ? `/api/compliance/evidence/${tenantId}?control_id=${controlId}`
        : `/api/compliance/evidence/${tenantId}`;
      
      const evidenceResponse = await fetch(evidenceUrl);
      const evidenceData = await evidenceResponse.json();
      if (evidenceData.success) {
        setEvidence(evidenceData.evidence);
      }

      // Load controls for dropdown
      const controlsResponse = await fetch('/api/compliance/controls');
      const controlsData = await controlsResponse.json();
      if (controlsData.success) {
        setControls(controlsData.controls);
      }

    } catch (error: any) {
      console.error('Failed to load evidence data:', error);
      toast.error('Failed to load evidence data');
    } finally {
      setLoading(false);
    }
  };

  const uploadEvidence = async () => {
    if (!uploadForm.file || !uploadForm.control_id) {
      toast.error('Please select a file and control');
      return;
    }

    try {
      setUploading(true);

      const formData = new FormData();
      formData.append('file', uploadForm.file);
      formData.append('control_id', uploadForm.control_id);
      formData.append('evidence_type', uploadForm.evidence_type);
      if (uploadForm.notes) formData.append('notes', uploadForm.notes);
      if (uploadForm.tags.length > 0) formData.append('tags', JSON.stringify(uploadForm.tags));

      const response = await fetch(`/api/compliance/evidence/${tenantId}`, {
        method: 'POST',
        headers: {
          'x-user-id': (user as any)?.id || 'demo-user',
        },
        body: formData,
      });

      const result = await response.json();
      if (result.success) {
        toast.success('Evidence uploaded successfully');
        setUploadDialogOpen(false);
        setUploadForm({
          control_id: controlId || '',
          evidence_type: 'document',
          file: null,
          notes: '',
          tags: [],
        });
        await loadData();
        onEvidenceUploaded?.();
      } else {
        throw new Error(result.message || 'Failed to upload evidence');
      }
    } catch (error: any) {
      console.error('Failed to upload evidence:', error);
      toast.error('Failed to upload evidence');
    } finally {
      setUploading(false);
    }
  };

  const downloadEvidence = async (evidenceId: string, fileName: string) => {
    try {
      const response = await fetch(`/api/compliance/evidence/${tenantId}/${evidenceId}/download`);
      
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
        
        toast.success('Evidence downloaded successfully');
      } else {
        throw new Error('Failed to download evidence');
      }
    } catch (error: any) {
      console.error('Failed to download evidence:', error);
      toast.error('Failed to download evidence');
    }
  };

  const viewEvidenceDetails = (evidence: ComplianceEvidence) => {
    setSelectedEvidence(evidence);
    setViewerDialogOpen(true);
  };

  const viewEvidenceVersions = async (evidence: ComplianceEvidence) => {
    try {
      // Mock versions data - in real implementation, fetch from API
      const mockVersions: EvidenceVersion[] = [
        {
          id: evidence.id,
          version: evidence.version,
          file_hash: evidence.file_hash,
          uploaded_by_name: evidence.uploaded_by_name,
          uploaded_at: evidence.uploaded_at,
          change_notes: 'Current version'
        }
      ];
      
      setEvidenceVersions(mockVersions);
      setSelectedEvidence(evidence);
      setVersionsDialogOpen(true);
    } catch (error: any) {
      console.error('Failed to load evidence versions:', error);
      toast.error('Failed to load evidence versions');
    }
  };

  const getEvidenceTypeIcon = (type: string) => {
    switch (type) {
      case 'document':
        return <FileText className="h-4 w-4" />;
      case 'screenshot':
        return <Image className="h-4 w-4" />;
      case 'log_export':
        return <FileIcon className="h-4 w-4" />;
      case 'policy':
        return <Shield className="h-4 w-4" />;
      case 'procedure':
        return <FileText className="h-4 w-4" />;
      default:
        return <FileIcon className="h-4 w-4" />;
    }
  };

  const getVirusScanStatusColor = (status: string) => {
    switch (status) {
      case 'clean':
        return 'bg-green-500/20 text-green-400 border-green-500';
      case 'infected':
        return 'bg-red-500/20 text-red-400 border-red-500';
      case 'error':
        return 'bg-yellow-500/20 text-yellow-400 border-yellow-500';
      case 'pending':
        return 'bg-blue-500/20 text-blue-400 border-blue-500';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500';
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const addTag = (tag: string) => {
    if (tag && !uploadForm.tags.includes(tag)) {
      setUploadForm(prev => ({
        ...prev,
        tags: [...prev.tags, tag]
      }));
    }
  };

  const removeTag = (tagToRemove: string) => {
    setUploadForm(prev => ({
      ...prev,
      tags: prev.tags.filter(tag => tag !== tagToRemove)
    }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-slate-400">Loading evidence...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Evidence Repository</h2>
          <p className="text-slate-400">
            {controlId ? 'Evidence for specific control' : 'All compliance evidence'}
          </p>
        </div>
        <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
          <DialogTrigger asChild>
            <Button className="bg-blue-600 hover:bg-blue-700">
              <Upload className="h-4 w-4 mr-2" />
              Upload Evidence
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-slate-800 border-slate-700 max-w-2xl">
            <DialogHeader>
              <DialogTitle className="text-white">Upload Compliance Evidence</DialogTitle>
              <DialogDescription className="text-slate-400">
                Upload evidence files for compliance controls
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-blue-600">Control</Label>
                  <Select 
                    value={uploadForm.control_id} 
                    onValueChange={(value) => setUploadForm(prev => ({ ...prev, control_id: value }))}
                  >
                    <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                      <SelectValue placeholder="Select control" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      {controls.map(control => (
                        <SelectItem key={control.id} value={control.id}>
                          {control.control_id} - {control.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-blue-600">Evidence Type</Label>
                  <Select 
                    value={uploadForm.evidence_type} 
                    onValueChange={(value: ComplianceEvidence['evidence_type']) => 
                      setUploadForm(prev => ({ ...prev, evidence_type: value }))
                    }
                  >
                    <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      <SelectItem value="document">Document</SelectItem>
                      <SelectItem value="screenshot">Screenshot</SelectItem>
                      <SelectItem value="log_export">Log Export</SelectItem>
                      <SelectItem value="policy">Policy</SelectItem>
                      <SelectItem value="procedure">Procedure</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              
              <div>
                <Label className="text-blue-600">File</Label>
                <Input
                  type="file"
                  className="bg-slate-700/50 border-slate-600 text-white"
                  onChange={(e) => setUploadForm(prev => ({ ...prev, file: e.target.files?.[0] || null }))}
                />
              </div>

              <div>
                <Label className="text-blue-600">Notes</Label>
                <Textarea
                  value={uploadForm.notes}
                  onChange={(e) => setUploadForm(prev => ({ ...prev, notes: e.target.value }))}
                  className="bg-slate-700/50 border-slate-600 text-white"
                  placeholder="Optional notes about this evidence..."
                  rows={3}
                />
              </div>

              <div>
                <Label className="text-blue-600">Tags</Label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {uploadForm.tags.map(tag => (
                    <Badge 
                      key={tag} 
                      variant="outline" 
                      className="bg-blue-500/20 text-blue-400 border-blue-500"
                    >
                      {tag}
                      <button
                        onClick={() => removeTag(tag)}
                        className="ml-1 text-blue-300 hover:text-blue-100"
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
                <Input
                  className="bg-slate-700/50 border-slate-600 text-white"
                  placeholder="Add tag and press Enter"
                  onKeyPress={(e: React.KeyboardEvent<HTMLInputElement>) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addTag(e.currentTarget.value);
                      e.currentTarget.value = '';
                    }
                  }}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                onClick={() => setUploadDialogOpen(false)}
                variant="outline"
                className="border-slate-600 text-blue-600"
              >
                Cancel
              </Button>
              <Button
                onClick={uploadEvidence}
                disabled={uploading || !uploadForm.file || !uploadForm.control_id}
                className="bg-blue-600 hover:bg-blue-700"
              >
                {uploading ? 'Uploading...' : 'Upload Evidence'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Evidence Table */}
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">Evidence Files</CardTitle>
          <CardDescription className="text-slate-400">
            {evidence.length} evidence files found
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-slate-700">
                  <TableHead className="text-blue-600">File</TableHead>
                  <TableHead className="text-blue-600">Control</TableHead>
                  <TableHead className="text-blue-600">Type</TableHead>
                  <TableHead className="text-blue-600">Size</TableHead>
                  <TableHead className="text-blue-600">Version</TableHead>
                  <TableHead className="text-blue-600">Security</TableHead>
                  <TableHead className="text-blue-600">Uploaded</TableHead>
                  <TableHead className="text-blue-600">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {evidence.map((item) => (
                  <TableRow key={item.id} className="border-slate-700">
                    <TableCell className="text-blue-600">
                      <div className="flex items-center space-x-2">
                        {getEvidenceTypeIcon(item.evidence_type)}
                        <div>
                          <p className="font-medium">{item.file_name}</p>
                          {item.notes && (
                            <p className="text-xs text-slate-400 truncate max-w-xs">
                              {item.notes}
                            </p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-blue-600">
                      <div>
                        <p className="font-mono text-sm">{item.control_id}</p>
                        <p className="text-xs text-slate-400">{item.framework_name}</p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="bg-blue-500/20 text-blue-400 border-blue-500">
                        {getEvidenceTypeIcon(item.evidence_type)}
                        <span className="ml-1">{item.evidence_type}</span>
                      </Badge>
                    </TableCell>
                    <TableCell className="text-blue-600">
                      {formatFileSize(item.file_size_bytes)}
                    </TableCell>
                    <TableCell className="text-blue-600">
                      <Badge variant="outline" className="bg-purple-500/20 text-purple-400 border-purple-500">
                        v{item.version}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={getVirusScanStatusColor(item.virus_scan_status)}>
                        {item.virus_scan_status === 'clean' && <Shield className="h-3 w-3 mr-1" />}
                        {item.virus_scan_status === 'infected' && <AlertCircle className="h-3 w-3 mr-1" />}
                        {item.virus_scan_status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-blue-600">
                      <div>
                        <p className="text-sm">{item.uploaded_by_name}</p>
                        <p className="text-xs text-slate-400">
                          {new Date(item.uploaded_at).toLocaleDateString()}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex space-x-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-blue-600 text-blue-400 hover:bg-blue-900/20"
                          onClick={() => viewEvidenceDetails(item)}
                        >
                          <Eye className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-green-600 text-green-400 hover:bg-green-900/20"
                          onClick={() => downloadEvidence(item.id, item.file_name)}
                        >
                          <Download className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-purple-600 text-purple-400 hover:bg-purple-900/20"
                          onClick={() => viewEvidenceVersions(item)}
                        >
                          <Hash className="h-3 w-3" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {evidence.length === 0 && (
            <div className="text-center py-8">
              <FileText className="h-12 w-12 text-slate-600 mx-auto mb-4" />
              <p className="text-slate-400">No evidence files found</p>
              <p className="text-slate-500 text-sm">Upload evidence files to get started</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Evidence Details Dialog */}
      <Dialog open={viewerDialogOpen} onOpenChange={setViewerDialogOpen}>
        <DialogContent className="bg-slate-800 border-slate-700 max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-white">Evidence Details</DialogTitle>
          </DialogHeader>
          {selectedEvidence && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-blue-600">File Name</Label>
                  <p className="text-white">{selectedEvidence.file_name}</p>
                </div>
                <div>
                  <Label className="text-blue-600">Control</Label>
                  <p className="text-white font-mono">{selectedEvidence.control_id}</p>
                </div>
                <div>
                  <Label className="text-blue-600">Evidence Type</Label>
                  <Badge variant="outline" className="bg-blue-500/20 text-blue-400 border-blue-500">
                    {getEvidenceTypeIcon(selectedEvidence.evidence_type)}
                    <span className="ml-1">{selectedEvidence.evidence_type}</span>
                  </Badge>
                </div>
                <div>
                  <Label className="text-blue-600">File Size</Label>
                  <p className="text-white">{formatFileSize(selectedEvidence.file_size_bytes)}</p>
                </div>
                <div>
                  <Label className="text-blue-600">Version</Label>
                  <p className="text-white">v{selectedEvidence.version}</p>
                </div>
                <div>
                  <Label className="text-blue-600">Security Status</Label>
                  <Badge variant="outline" className={getVirusScanStatusColor(selectedEvidence.virus_scan_status)}>
                    {selectedEvidence.virus_scan_status}
                  </Badge>
                </div>
                <div>
                  <Label className="text-blue-600">Uploaded By</Label>
                  <p className="text-white">{selectedEvidence.uploaded_by_name}</p>
                </div>
                <div>
                  <Label className="text-blue-600">Upload Date</Label>
                  <p className="text-white">{new Date(selectedEvidence.uploaded_at).toLocaleString()}</p>
                </div>
              </div>
              
              <div>
                <Label className="text-blue-600">File Hash (SHA-256)</Label>
                <p className="text-slate-400 font-mono text-sm break-all">{selectedEvidence.file_hash}</p>
              </div>

              {selectedEvidence.tags.length > 0 && (
                <div>
                  <Label className="text-blue-600">Tags</Label>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {selectedEvidence.tags.map(tag => (
                      <Badge key={tag} variant="outline" className="bg-blue-500/20 text-blue-400 border-blue-500">
                        <Tag className="h-3 w-3 mr-1" />
                        {tag}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {selectedEvidence.notes && (
                <div>
                  <Label className="text-blue-600">Notes</Label>
                  <p className="text-white bg-slate-700/30 p-3 rounded-lg">{selectedEvidence.notes}</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              onClick={() => selectedEvidence && downloadEvidence(selectedEvidence.id, selectedEvidence.file_name)}
              className="bg-green-600 hover:bg-green-700"
            >
              <Download className="h-4 w-4 mr-2" />
              Download File
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Evidence Versions Dialog */}
      <Dialog open={versionsDialogOpen} onOpenChange={setVersionsDialogOpen}>
        <DialogContent className="bg-slate-800 border-slate-700 max-w-4xl">
          <DialogHeader>
            <DialogTitle className="text-white">Evidence Version History</DialogTitle>
            <DialogDescription className="text-slate-400">
              {selectedEvidence?.file_name} - Version history and changes
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Table>
              <TableHeader>
                <TableRow className="border-slate-700">
                  <TableHead className="text-blue-600">Version</TableHead>
                  <TableHead className="text-blue-600">File Hash</TableHead>
                  <TableHead className="text-blue-600">Uploaded By</TableHead>
                  <TableHead className="text-blue-600">Date</TableHead>
                  <TableHead className="text-blue-600">Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {evidenceVersions.map((version) => (
                  <TableRow key={version.id} className="border-slate-700">
                    <TableCell className="text-blue-600">
                      <Badge variant="outline" className="bg-purple-500/20 text-purple-400 border-purple-500">
                        v{version.version}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-slate-400 font-mono text-xs">
                      {version.file_hash.substring(0, 16)}...
                    </TableCell>
                    <TableCell className="text-blue-600">
                      {version.uploaded_by_name}
                    </TableCell>
                    <TableCell className="text-blue-600">
                      {new Date(version.uploaded_at).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-blue-600">
                      {version.change_notes || '-'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default EvidenceViewer;