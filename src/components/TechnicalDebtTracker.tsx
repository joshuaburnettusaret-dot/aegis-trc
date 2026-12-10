import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { Code, AlertTriangle, Clock, DollarSign, Calendar, CheckCircle } from 'lucide-react';
import { TechnicalDebtDetailView } from '@/components/TechnicalDebtDetailView';

export function TechnicalDebtTracker() {
  const [selectedTimeframe, setSelectedTimeframe] = useState('6months');
  const [selectedDebtId, setSelectedDebtId] = useState<number | null>(null);

  const debtItems = [
    {
      id: 1,
      title: 'Legacy Authentication System',
      category: 'Security',
      severity: 'critical',
      estimatedCost: 45000,
      timeToFix: '3 months',
      impact: 'High security risk, performance bottleneck',
      status: 'planned',
      createdDate: '2024-08-15',
      dueDate: '2024-12-31'
    },
    {
      id: 2,
      title: 'Outdated SSL Certificates',
      category: 'Infrastructure',
      severity: 'high',
      estimatedCost: 8000,
      timeToFix: '2 weeks',
      impact: 'Compliance issues, browser warnings',
      status: 'in_progress',
      createdDate: '2024-09-01',
      dueDate: '2024-11-15'
    },
    {
      id: 3,
      title: 'Deprecated API Endpoints',
      category: 'API',
      severity: 'medium',
      estimatedCost: 25000,
      timeToFix: '6 weeks',
      impact: 'Integration failures, maintenance overhead',
      status: 'backlog',
      createdDate: '2024-07-20',
      dueDate: '2025-02-28'
    },
    {
      id: 4,
      title: 'Unencrypted Database Connections',
      category: 'Security',
      severity: 'critical',
      estimatedCost: 15000,
      timeToFix: '1 month',
      impact: 'Data breach risk, compliance violation',
      status: 'completed',
      createdDate: '2024-06-10',
      dueDate: '2024-10-01'
    },
    {
      id: 5,
      title: 'Monolithic Architecture Refactoring',
      category: 'Architecture',
      severity: 'medium',
      estimatedCost: 120000,
      timeToFix: '8 months',
      impact: 'Scalability issues, deployment complexity',
      status: 'planned',
      createdDate: '2024-05-15',
      dueDate: '2025-06-30'
    }
  ];

  const trendData = [
    { month: 'May', created: 8, resolved: 3, total: 23 },
    { month: 'Jun', created: 12, resolved: 5, total: 30 },
    { month: 'Jul', created: 15, resolved: 7, total: 38 },
    { month: 'Aug', created: 10, resolved: 12, total: 36 },
    { month: 'Sep', created: 18, resolved: 8, total: 46 },
    { month: 'Oct', created: 14, resolved: 15, total: 45 }
  ];

  const costProjection = [
    { quarter: 'Q4 2024', projected: 68000, actual: 45000 },
    { quarter: 'Q1 2025', projected: 85000, actual: null },
    { quarter: 'Q2 2025', projected: 120000, actual: null },
    { quarter: 'Q3 2025', projected: 95000, actual: null }
  ];

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'critical':
        return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'high':
        return 'bg-orange-500/20 text-orange-400 border-orange-500/30';
      case 'medium':
        return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      case 'low':
        return 'bg-green-500/20 text-green-400 border-green-500/30';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'bg-green-500/20 text-green-400 border-green-500/30';
      case 'in_progress':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'planned':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      case 'backlog':
        return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle className="h-4 w-4" />;
      case 'in_progress':
        return <Clock className="h-4 w-4" />;
      case 'planned':
        return <Calendar className="h-4 w-4" />;
      case 'backlog':
        return <AlertTriangle className="h-4 w-4" />;
      default:
        return <Code className="h-4 w-4" />;
    }
  };

  const handleViewDetails = (debtId: number) => {
    setSelectedDebtId(debtId);
  };

  const handleCloseDetails = () => {
    setSelectedDebtId(null);
  };

  const totalDebt = debtItems.reduce((sum, item) => sum + item.estimatedCost, 0);
  const completedDebt = debtItems.filter(item => item.status === 'completed').reduce((sum, item) => sum + item.estimatedCost, 0);
  const remainingDebt = totalDebt - completedDebt;

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white flex items-center">
            <Code className="h-5 w-5 mr-2" />
            Technical Debt Tracker
          </CardTitle>
          <CardDescription className="text-slate-400">
            Monitor, prioritize, and forecast technical debt resolution
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-slate-700/50 border-slate-600">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">Total Debt</p>
                <p className="text-2xl font-bold text-white">${totalDebt.toLocaleString()}</p>
              </div>
              <DollarSign className="h-8 w-8 text-red-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-700/50 border-slate-600">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">Remaining</p>
                <p className="text-2xl font-bold text-white">${remainingDebt.toLocaleString()}</p>
              </div>
              <AlertTriangle className="h-8 w-8 text-orange-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-700/50 border-slate-600">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">Items</p>
                <p className="text-2xl font-bold text-white">{debtItems.length}</p>
              </div>
              <Code className="h-8 w-8 text-blue-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-700/50 border-slate-600">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-400">Completed</p>
                <p className="text-2xl font-bold text-white">
                  {debtItems.filter(item => item.status === 'completed').length}
                </p>
              </div>
              <CheckCircle className="h-8 w-8 text-green-400" />
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="items" className="space-y-6">
        <TabsList className="grid w-full grid-cols-3 bg-slate-800/50 border border-slate-700">
          <TabsTrigger value="items" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Debt Items
          </TabsTrigger>
          <TabsTrigger value="trends" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Trends & Analytics
          </TabsTrigger>
          <TabsTrigger value="forecast" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Cost Forecast
          </TabsTrigger>
        </TabsList>

        <TabsContent value="items" className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-medium text-white">Technical Debt Items</h3>
            <Select defaultValue="all">
              <SelectTrigger className="w-48 bg-slate-700 border-slate-600 text-white">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent className="bg-slate-700 border-slate-600">
                <SelectItem value="all">All Items</SelectItem>
                <SelectItem value="critical">Critical Only</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="planned">Planned</SelectItem>
                <SelectItem value="backlog">Backlog</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-4">
            {debtItems.map((item) => (
              <Card key={item.id} className="bg-slate-700/50 border-slate-600">
                <CardContent className="p-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex-1">
                      <div className="flex items-center space-x-3 mb-2">
                        <h3 className="text-lg font-medium text-white">{item.title}</h3>
                        <Badge className={getSeverityColor(item.severity)}>
                          {item.severity.toUpperCase()}
                        </Badge>
                        <Badge className={getStatusColor(item.status)}>
                          {getStatusIcon(item.status)}
                          <span className="ml-1">{item.status.replace('_', ' ').toUpperCase()}</span>
                        </Badge>
                      </div>
                      
                      <p className="text-blue-600 mb-3">{item.impact}</p>
                      
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                        <div>
                          <span className="text-slate-400">Category</span>
                          <div className="text-white font-medium">{item.category}</div>
                        </div>
                        <div>
                          <span className="text-slate-400">Estimated Cost</span>
                          <div className="text-white font-medium">${item.estimatedCost.toLocaleString()}</div>
                        </div>
                        <div>
                          <span className="text-slate-400">Time to Fix</span>
                          <div className="text-white font-medium">{item.timeToFix}</div>
                        </div>
                        <div>
                          <span className="text-slate-400">Due Date</span>
                          <div className="text-white font-medium">{new Date(item.dueDate).toLocaleDateString()}</div>
                        </div>
                      </div>
                    </div>
                    
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => handleViewDetails(item.id)}
                      className="border-slate-600 text-blue-600 ml-4"
                    >
                      View Details
                    </Button>
                  </div>
                  
                  {item.status !== 'completed' && (
                    <div className="mt-4">
                      <div className="flex justify-between text-sm mb-1">
                        <span className="text-slate-400">Progress</span>
                        <span className="text-slate-400">
                          {item.status === 'in_progress' ? '45%' : '0%'}
                        </span>
                      </div>
                      <Progress value={item.status === 'in_progress' ? 45 : 0} className="h-2" />
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="trends" className="space-y-6">
          <Card className="bg-slate-700/50 border-slate-600">
            <CardHeader>
              <CardTitle className="text-white">Debt Trend Analysis</CardTitle>
              <CardDescription className="text-slate-400">
                Monthly creation vs resolution trends
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#475569" />
                    <XAxis dataKey="month" stroke="#94a3b8" />
                    <YAxis stroke="#94a3b8" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#1e293b',
                        border: '1px solid #475569',
                        borderRadius: '8px',
                        color: '#f1f5f9'
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="created"
                      stroke="#ef4444"
                      strokeWidth={2}
                      name="Created"
                    />
                    <Line
                      type="monotone"
                      dataKey="resolved"
                      stroke="#22c55e"
                      strokeWidth={2}
                      name="Resolved"
                    />
                    <Line
                      type="monotone"
                      dataKey="total"
                      stroke="#3b82f6"
                      strokeWidth={2}
                      name="Total Outstanding"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="bg-slate-700/50 border-slate-600">
              <CardHeader>
                <CardTitle className="text-white">Debt by Category</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {['Security', 'Infrastructure', 'API', 'Architecture'].map((category) => {
                    const categoryItems = debtItems.filter(item => item.category === category);
                    const categoryTotal = categoryItems.reduce((sum, item) => sum + item.estimatedCost, 0);
                    const percentage = (categoryTotal / totalDebt) * 100;
                    
                    return (
                      <div key={category}>
                        <div className="flex justify-between text-sm mb-1">
                          <span className="text-blue-600">{category}</span>
                          <span className="text-blue-600">${categoryTotal.toLocaleString()}</span>
                        </div>
                        <Progress value={percentage} className="h-2" />
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-slate-700/50 border-slate-600">
              <CardHeader>
                <CardTitle className="text-white">Resolution Velocity</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex justify-between items-center p-3 bg-slate-800/50 rounded-lg">
                    <span className="text-blue-600">Items per Month</span>
                    <span className="text-white font-medium">2.3</span>
                  </div>
                  <div className="flex justify-between items-center p-3 bg-slate-800/50 rounded-lg">
                    <span className="text-blue-600">Avg Resolution Time</span>
                    <span className="text-white font-medium">6.2 weeks</span>
                  </div>
                  <div className="flex justify-between items-center p-3 bg-slate-800/50 rounded-lg">
                    <span className="text-blue-600">Cost per Month</span>
                    <span className="text-white font-medium">$18.5K</span>
                  </div>
                  <div className="flex justify-between items-center p-3 bg-slate-800/50 rounded-lg">
                    <span className="text-blue-600">Completion Rate</span>
                    <span className="text-green-400 font-medium">73%</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="forecast" className="space-y-6">
          <Card className="bg-slate-700/50 border-slate-600">
            <CardHeader>
              <div className="flex justify-between items-center">
                <div>
                  <CardTitle className="text-white">Cost Projection</CardTitle>
                  <CardDescription className="text-slate-400">
                    Quarterly debt resolution cost forecast
                  </CardDescription>
                </div>
                <Select value={selectedTimeframe} onValueChange={setSelectedTimeframe}>
                  <SelectTrigger className="w-32 bg-slate-700 border-slate-600 text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-700 border-slate-600">
                    <SelectItem value="6months">6 Months</SelectItem>
                    <SelectItem value="1year">1 Year</SelectItem>
                    <SelectItem value="2years">2 Years</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={costProjection}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#475569" />
                    <XAxis dataKey="quarter" stroke="#94a3b8" />
                    <YAxis stroke="#94a3b8" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#1e293b',
                        border: '1px solid #475569',
                        borderRadius: '8px',
                        color: '#f1f5f9'
                      }}
                      formatter={(value) => [`$${Number(value).toLocaleString()}`, '']}
                    />
                    <Bar dataKey="projected" fill="#3b82f6" name="Projected" />
                    <Bar dataKey="actual" fill="#22c55e" name="Actual" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="bg-slate-700/50 border-slate-600">
              <CardHeader>
                <CardTitle className="text-white">Budget Impact</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex justify-between items-center">
                  <span className="text-blue-600">Annual Budget</span>
                  <span className="text-white font-medium">$500K</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-blue-600">Debt Resolution</span>
                  <span className="text-white font-medium">$368K</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-blue-600">Budget Utilization</span>
                  <span className="text-yellow-400 font-medium">73.6%</span>
                </div>
                <Progress value={73.6} className="h-2" />
              </CardContent>
            </Card>

            <Card className="bg-slate-700/50 border-slate-600">
              <CardHeader>
                <CardTitle className="text-white">Risk Assessment</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex justify-between items-center">
                  <span className="text-blue-600">Critical Items</span>
                  <Badge className="bg-red-500/20 text-red-400 border-red-500/30">
                    {debtItems.filter(item => item.severity === 'critical').length}
                  </Badge>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-blue-600">Overdue Items</span>
                  <Badge className="bg-orange-500/20 text-orange-400 border-orange-500/30">
                    2
                  </Badge>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-blue-600">Risk Score</span>
                  <span className="text-red-400 font-medium">High</span>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-slate-700/50 border-slate-600">
              <CardHeader>
                <CardTitle className="text-white">Recommendations</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="p-3 bg-slate-800/50 rounded-lg">
                  <p className="text-sm text-blue-600">Prioritize security-related debt items</p>
                </div>
                <div className="p-3 bg-slate-800/50 rounded-lg">
                  <p className="text-sm text-blue-600">Increase team capacity by 25%</p>
                </div>
                <div className="p-3 bg-slate-800/50 rounded-lg">
                  <p className="text-sm text-blue-600">Implement automated testing</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Technical Debt Detail Modal */}
      {selectedDebtId && (
        <TechnicalDebtDetailView
          debtId={selectedDebtId}
          onClose={handleCloseDetails}
        />
      )}
    </div>
  );
}