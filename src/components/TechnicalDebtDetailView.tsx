import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  X, 
  Code, 
  AlertTriangle, 
  DollarSign, 
  Clock, 
  Users, 
  Target,
  TrendingUp,
  Calendar,
  CheckCircle,
  GitBranch
} from 'lucide-react';

interface TechnicalDebtDetails {
  id: number;
  title: string;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  estimatedCost: number;
  timeToFix: string;
  impact: string;
  status: 'planned' | 'in_progress' | 'backlog' | 'completed';
  createdDate: string;
  dueDate: string;
  
  // Extended details
  description: string;
  businessImpact: string;
  technicalImpact: string;
  riskAssessment: string;
  
  // Cost breakdown
  developmentCost: number;
  testingCost: number;
  deploymentCost: number;
  maintenanceCost: number;
  
  // Resources
  assignedTeam: string;
  requiredSkills: string[];
  estimatedHours: number;
  
  // Dependencies
  blockedBy: string[];
  blocks: string[];
  relatedAssets: string[];
  
  // Progress tracking
  completionPercentage: number;
  milestones: Milestone[];
  
  // Risk metrics
  securityRisk: number;
  performanceRisk: number;
  complianceRisk: number;
  
  // Remediation plan
  remediationSteps: RemediationStep[];
  testingPlan: string;
  rollbackPlan: string;
}

interface Milestone {
  id: string;
  name: string;
  dueDate: Date;
  completed: boolean;
  completedDate?: Date;
}

interface RemediationStep {
  id: string;
  step: string;
  description: string;
  estimatedHours: number;
  assignee: string;
  completed: boolean;
  dependencies: string[];
}

interface TechnicalDebtDetailViewProps {
  debtId: number;
  onClose: () => void;
}

export function TechnicalDebtDetailView({ debtId, onClose }: TechnicalDebtDetailViewProps) {
  const [debtDetails, setDebtDetails] = useState<TechnicalDebtDetails | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Simulate API call to fetch detailed debt information
    const fetchDebtDetails = async () => {
      setLoading(true);
      
      // Simulate API delay
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Mock detailed debt data - in real implementation, this would come from API
      const mockDebtDetails: TechnicalDebtDetails = {
        id: debtId,
        title: 'Legacy Authentication System',
        category: 'Security',
        severity: 'critical',
        estimatedCost: 45000,
        timeToFix: '3 months',
        impact: 'High security risk, performance bottleneck',
        status: 'planned',
        createdDate: '2024-08-15',
        dueDate: '2024-12-31',
        
        description: 'The current authentication system uses deprecated OAuth 1.0 and lacks modern security features such as multi-factor authentication, rate limiting, and proper session management. This creates significant security vulnerabilities and compliance issues.',
        businessImpact: 'Potential data breaches could result in regulatory fines up to $2M, loss of customer trust, and business disruption. Current system cannot support planned expansion to European markets due to GDPR compliance requirements.',
        technicalImpact: 'Performance degradation during peak hours (>500ms response times), inability to integrate with modern SSO solutions, and blocking migration to cloud infrastructure. Technical debt is preventing adoption of microservices architecture.',
        riskAssessment: 'Critical security vulnerability with high probability of exploitation. Current system has known CVE vulnerabilities that are actively being targeted. Compliance audit scheduled for Q1 2025 will likely result in findings.',
        
        developmentCost: 28000,
        testingCost: 8000,
        deploymentCost: 5000,
        maintenanceCost: 4000,
        
        assignedTeam: 'Security & Platform Engineering',
        requiredSkills: ['OAuth 2.0/OIDC', 'Node.js', 'React', 'Security Testing', 'DevOps'],
        estimatedHours: 320,
        
        blockedBy: ['Database Migration Project', 'Security Audit Completion'],
        blocks: ['Mobile App SSO Integration', 'Third-party API Integrations', 'Cloud Migration Phase 2'],
        relatedAssets: ['User Database', 'API Gateway', 'Mobile Applications', 'Web Portal'],
        
        completionPercentage: 15,
        milestones: [
          { id: '1', name: 'Security Requirements Analysis', dueDate: new Date('2024-11-15'), completed: true, completedDate: new Date('2024-11-10') },
          { id: '2', name: 'OAuth 2.0 Implementation', dueDate: new Date('2024-12-01'), completed: false },
          { id: '3', name: 'MFA Integration', dueDate: new Date('2024-12-15'), completed: false },
          { id: '4', name: 'Security Testing & Audit', dueDate: new Date('2024-12-25'), completed: false },
          { id: '5', name: 'Production Deployment', dueDate: new Date('2024-12-31'), completed: false }
        ],
        
        securityRisk: 9.2,
        performanceRisk: 6.8,
        complianceRisk: 8.5,
        
        remediationSteps: [
          { id: '1', step: 'Requirements Gathering', description: 'Document current authentication flows and security requirements', estimatedHours: 24, assignee: 'Security Architect', completed: true, dependencies: [] },
          { id: '2', step: 'OAuth 2.0 Server Setup', description: 'Configure and deploy OAuth 2.0 authorization server', estimatedHours: 48, assignee: 'Backend Developer', completed: false, dependencies: ['1'] },
          { id: '3', step: 'Client Application Updates', description: 'Update all client applications to use new authentication flow', estimatedHours: 72, assignee: 'Frontend Team', completed: false, dependencies: ['2'] },
          { id: '4', step: 'MFA Implementation', description: 'Implement multi-factor authentication with TOTP and SMS', estimatedHours: 40, assignee: 'Security Engineer', completed: false, dependencies: ['2'] },
          { id: '5', step: 'Security Testing', description: 'Comprehensive security testing and penetration testing', estimatedHours: 32, assignee: 'Security Tester', completed: false, dependencies: ['3', '4'] },
          { id: '6', step: 'Performance Testing', description: 'Load testing and performance optimization', estimatedHours: 24, assignee: 'DevOps Engineer', completed: false, dependencies: ['3'] },
          { id: '7', step: 'Documentation & Training', description: 'Update documentation and train support teams', estimatedHours: 16, assignee: 'Technical Writer', completed: false, dependencies: ['5'] },
          { id: '8', step: 'Production Deployment', description: 'Phased rollout to production environment', estimatedHours: 32, assignee: 'DevOps Team', completed: false, dependencies: ['6', '7'] }
        ],
        
        testingPlan: 'Comprehensive testing strategy includes unit tests for authentication logic, integration tests for OAuth flows, security testing for vulnerability assessment, performance testing under load, and user acceptance testing with key stakeholders.',
        rollbackPlan: 'Maintain parallel legacy system for 30 days post-deployment. Automated rollback scripts prepared for immediate reversion if critical issues detected. Database migration scripts include rollback procedures. Feature flags implemented for gradual user migration.'
      };
      
      setDebtDetails(mockDebtDetails);
      setLoading(false);
    };

    fetchDebtDetails();
  }, [debtId]);

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'critical': return 'text-red-400 border-red-500';
      case 'high': return 'text-orange-400 border-orange-500';
      case 'medium': return 'text-yellow-400 border-yellow-500';
      default: return 'text-green-400 border-green-500';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return 'text-green-400 border-green-500';
      case 'in_progress': return 'text-blue-400 border-blue-500';
      case 'planned': return 'text-purple-400 border-purple-500';
      default: return 'text-slate-400 border-slate-500';
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0
    }).format(amount);
  };

  const getRiskColor = (risk: number) => {
    if (risk >= 8) return 'text-red-400';
    if (risk >= 6) return 'text-orange-400';
    if (risk >= 4) return 'text-yellow-400';
    return 'text-green-400';
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <Card className="w-full max-w-md bg-slate-800 border-slate-700">
          <CardContent className="p-6 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-400 mx-auto mb-4"></div>
            <p className="text-white">Loading technical debt details...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!debtDetails) {
    return null;
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-7xl max-h-[90vh] overflow-hidden bg-slate-800 border-slate-700">
        <CardHeader className="border-b border-slate-700">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Code className="h-6 w-6 text-blue-400" />
              <div>
                <CardTitle className="text-xl text-white">{debtDetails.title}</CardTitle>
                <CardDescription className="text-slate-400">
                  {debtDetails.category} • Created {new Date(debtDetails.createdDate).toLocaleDateString()}
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={getSeverityColor(debtDetails.severity)}>
                {debtDetails.severity.toUpperCase()}
              </Badge>
              <Badge variant="outline" className={getStatusColor(debtDetails.status)}>
                {debtDetails.status.replace('_', ' ').toUpperCase()}
              </Badge>
              <Button variant="ghost" size="sm" onClick={onClose} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardHeader>
        
        <div className="overflow-y-auto max-h-[calc(90vh-120px)]">
          <CardContent className="p-6">
            <Tabs defaultValue="overview" className="space-y-6">
              <TabsList className="grid w-full grid-cols-6 bg-slate-900/50">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="impact">Impact Analysis</TabsTrigger>
                <TabsTrigger value="costs">Cost Breakdown</TabsTrigger>
                <TabsTrigger value="resources">Resources</TabsTrigger>
                <TabsTrigger value="remediation">Remediation</TabsTrigger>
                <TabsTrigger value="progress">Progress</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {/* Key Metrics */}
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Target className="h-5 w-5 text-blue-400" />
                        Key Metrics
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Estimated Cost:</span>
                          <span className="text-white font-bold">{formatCurrency(debtDetails.estimatedCost)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Time to Fix:</span>
                          <span className="text-white">{debtDetails.timeToFix}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Due Date:</span>
                          <span className="text-white">{new Date(debtDetails.dueDate).toLocaleDateString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Estimated Hours:</span>
                          <span className="text-white">{debtDetails.estimatedHours}h</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Risk Assessment */}
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <AlertTriangle className="h-5 w-5 text-red-400" />
                        Risk Assessment
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-3">
                        <div>
                          <div className="flex justify-between text-sm mb-1">
                            <span className="text-slate-400">Security Risk</span>
                            <span className={getRiskColor(debtDetails.securityRisk)}>{debtDetails.securityRisk}/10</span>
                          </div>
                          <Progress value={debtDetails.securityRisk * 10} className="h-2" />
                        </div>
                        <div>
                          <div className="flex justify-between text-sm mb-1">
                            <span className="text-slate-400">Performance Risk</span>
                            <span className={getRiskColor(debtDetails.performanceRisk)}>{debtDetails.performanceRisk}/10</span>
                          </div>
                          <Progress value={debtDetails.performanceRisk * 10} className="h-2" />
                        </div>
                        <div>
                          <div className="flex justify-between text-sm mb-1">
                            <span className="text-slate-400">Compliance Risk</span>
                            <span className={getRiskColor(debtDetails.complianceRisk)}>{debtDetails.complianceRisk}/10</span>
                          </div>
                          <Progress value={debtDetails.complianceRisk * 10} className="h-2" />
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Progress Overview */}
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <TrendingUp className="h-5 w-5 text-green-400" />
                        Progress Overview
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="text-center">
                        <div className="text-3xl font-bold text-white mb-2">{debtDetails.completionPercentage}%</div>
                        <Progress value={debtDetails.completionPercentage} className="h-3 mb-3" />
                        <div className="text-sm text-slate-400">
                          {debtDetails.milestones.filter(m => m.completed).length} of {debtDetails.milestones.length} milestones completed
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Description */}
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white">Description</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-blue-600 leading-relaxed">{debtDetails.description}</p>
                  </CardContent>
                </Card>

                {/* Dependencies */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <GitBranch className="h-5 w-5 text-orange-400" />
                        Blocked By
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2">
                        {debtDetails.blockedBy.map((item, index) => (
                          <div key={index} className="p-2 bg-slate-800/50 rounded text-sm text-white">
                            {item}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <GitBranch className="h-5 w-5 text-blue-400" />
                        Blocks
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2">
                        {debtDetails.blocks.map((item, index) => (
                          <div key={index} className="p-2 bg-slate-800/50 rounded text-sm text-white">
                            {item}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="impact" className="space-y-6">
                <div className="grid grid-cols-1 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Business Impact</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-blue-600 leading-relaxed">{debtDetails.businessImpact}</p>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Technical Impact</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-blue-600 leading-relaxed">{debtDetails.technicalImpact}</p>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Risk Assessment</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-blue-600 leading-relaxed">{debtDetails.riskAssessment}</p>
                    </CardContent>
                  </Card>
                </div>

                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white">Related Assets</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      {debtDetails.relatedAssets.map((asset, index) => (
                        <div key={index} className="p-3 bg-slate-800/50 rounded border border-slate-700">
                          <div className="text-white text-sm">{asset}</div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="costs" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <DollarSign className="h-5 w-5 text-green-400" />
                        Cost Breakdown
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400">Development</span>
                          <span className="text-white font-medium">{formatCurrency(debtDetails.developmentCost)}</span>
                        </div>
                        <Progress value={(debtDetails.developmentCost / debtDetails.estimatedCost) * 100} className="h-2" />
                        
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400">Testing</span>
                          <span className="text-white font-medium">{formatCurrency(debtDetails.testingCost)}</span>
                        </div>
                        <Progress value={(debtDetails.testingCost / debtDetails.estimatedCost) * 100} className="h-2" />
                        
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400">Deployment</span>
                          <span className="text-white font-medium">{formatCurrency(debtDetails.deploymentCost)}</span>
                        </div>
                        <Progress value={(debtDetails.deploymentCost / debtDetails.estimatedCost) * 100} className="h-2" />
                        
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400">Maintenance</span>
                          <span className="text-white font-medium">{formatCurrency(debtDetails.maintenanceCost)}</span>
                        </div>
                        <Progress value={(debtDetails.maintenanceCost / debtDetails.estimatedCost) * 100} className="h-2" />
                      </div>
                      
                      <div className="border-t border-slate-700 pt-3">
                        <div className="flex justify-between items-center text-lg font-bold">
                          <span className="text-white">Total Cost</span>
                          <span className="text-white">{formatCurrency(debtDetails.estimatedCost)}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Cost Analysis</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="p-4 bg-slate-800/50 rounded-lg">
                        <div className="text-sm text-slate-400 mb-1">Cost per Hour</div>
                        <div className="text-xl font-bold text-white">
                          {formatCurrency(debtDetails.estimatedCost / debtDetails.estimatedHours)}
                        </div>
                      </div>
                      
                      <div className="p-4 bg-slate-800/50 rounded-lg">
                        <div className="text-sm text-slate-400 mb-1">Monthly Impact</div>
                        <div className="text-xl font-bold text-red-400">
                          {formatCurrency(debtDetails.estimatedCost / 12)}
                        </div>
                      </div>
                      
                      <div className="p-4 bg-slate-800/50 rounded-lg">
                        <div className="text-sm text-slate-400 mb-1">ROI Timeline</div>
                        <div className="text-xl font-bold text-green-400">6 months</div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="resources" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Users className="h-5 w-5 text-blue-400" />
                        Team Assignment
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="p-3 bg-slate-800/50 rounded-lg">
                        <div className="text-white font-medium">{debtDetails.assignedTeam}</div>
                        <div className="text-sm text-slate-400">Primary Team</div>
                      </div>
                      <div className="text-sm text-slate-400 mb-2">Estimated Effort: {debtDetails.estimatedHours} hours</div>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Required Skills</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="flex flex-wrap gap-2">
                        {debtDetails.requiredSkills.map((skill, index) => (
                          <Badge key={index} variant="outline" className="border-blue-500 text-blue-400">
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="remediation" className="space-y-6">
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white">Remediation Steps</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {debtDetails.remediationSteps.map((step, stepIndex) => (
                        <div key={step.id} className="p-4 bg-slate-800/50 rounded border border-slate-700">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                                step.completed ? 'bg-green-500 text-white' : 'bg-slate-600 text-slate-300'
                              }`}>
                                {step.completed ? '✓' : stepIndex + 1}
                              </div>
                              <span className="text-white font-medium">{step.step}</span>
                            </div>
                            <div className="text-right text-sm">
                              <div className="text-white">{step.estimatedHours}h</div>
                              <div className="text-slate-400">{step.assignee}</div>
                            </div>
                          </div>
                          <div className="text-blue-600 text-sm mb-2 ml-8">{step.description}</div>
                          {step.dependencies.length > 0 && (
                            <div className="text-xs text-slate-400 ml-8">
                              Dependencies: {step.dependencies.join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Testing Plan</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-blue-600 text-sm leading-relaxed">{debtDetails.testingPlan}</p>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Rollback Plan</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-blue-600 text-sm leading-relaxed">{debtDetails.rollbackPlan}</p>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="progress" className="space-y-6">
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center gap-2">
                      <Calendar className="h-5 w-5 text-purple-400" />
                      Milestones
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {debtDetails.milestones.map((milestone) => (
                        <div key={milestone.id} className="flex items-center justify-between p-3 bg-slate-800/50 rounded border border-slate-700">
                          <div className="flex items-center gap-3">
                            {milestone.completed ? (
                              <CheckCircle className="h-5 w-5 text-green-400" />
                            ) : (
                              <Clock className="h-5 w-5 text-slate-400" />
                            )}
                            <div>
                              <div className="text-white font-medium">{milestone.name}</div>
                              <div className="text-sm text-slate-400">
                                Due: {milestone.dueDate.toLocaleDateString()}
                                {milestone.completed && milestone.completedDate && (
                                  <span className="ml-2 text-green-400">
                                    (Completed: {milestone.completedDate.toLocaleDateString()})
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <Badge variant="outline" className={milestone.completed ? 'border-green-500 text-green-400' : 'border-slate-500 text-slate-400'}>
                            {milestone.completed ? 'Completed' : 'Pending'}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </CardContent>
        </div>
      </Card>
    </div>
  );
}