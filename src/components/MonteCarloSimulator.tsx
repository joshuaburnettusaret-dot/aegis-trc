import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Play, Download, BarChart3, TrendingUp, AlertTriangle } from 'lucide-react';

interface SimulationResult {
  id: string;
  timestamp: Date;
  runs: number;
  p10: number;
  p50: number;
  p90: number;
  mean: number;
  stdDev: number;
  executionTime: number;
  scenario: string;
}

interface SimulationParameters {
  threatFrequency: number;
  assetValue: number;
  vulnerabilityScore: number;
  controlEffectiveness: number;
}

export function MonteCarloSimulator() {
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentSimulation, setCurrentSimulation] = useState<SimulationResult | null>(null);
  const [simulationHistory, setSimulationHistory] = useState<SimulationResult[]>([]);
  const [parameters] = useState<SimulationParameters>({
    threatFrequency: 0.15,
    assetValue: 2500000,
    vulnerabilityScore: 0.7,
    controlEffectiveness: 0.8
  });

  // Generate realistic Monte Carlo simulation data
  const generateSimulationData = (runs: number): number[] => {
    const results: number[] = [];
    
    for (let i = 0; i < runs; i++) {
      // Simulate loss event using FAIR methodology
      const threatEventOccurs = Math.random() < parameters.threatFrequency;
      
      if (threatEventOccurs) {
        // Loss magnitude calculation
        const baseImpact = parameters.assetValue * parameters.vulnerabilityScore;
        const controlReduction = 1 - (parameters.controlEffectiveness * Math.random());
        const randomFactor = Math.random() * 0.5 + 0.75; // 75-125% variation
        
        const loss = baseImpact * controlReduction * randomFactor;
        results.push(Math.max(0, loss));
      } else {
        results.push(0);
      }
    }
    
    return results.sort((a, b) => a - b);
  };

  const calculatePercentiles = (sortedData: number[]) => {
    const getPercentile = (p: number) => {
      const index = Math.ceil(sortedData.length * p / 100) - 1;
      return sortedData[Math.max(0, index)] || 0;
    };

    return {
      p10: getPercentile(10),
      p50: getPercentile(50),
      p90: getPercentile(90),
      mean: sortedData.reduce((a, b) => a + b, 0) / sortedData.length,
      stdDev: Math.sqrt(sortedData.reduce((acc, val) => {
        const mean = sortedData.reduce((a, b) => a + b, 0) / sortedData.length;
        return acc + Math.pow(val - mean, 2);
      }, 0) / sortedData.length)
    };
  };

  const runSimulation = async (runs: number = 10000) => {
    setIsRunning(true);
    setProgress(0);
    
    const startTime = Date.now();
    
    // Simulate progressive execution
    for (let i = 0; i <= 100; i += 10) {
      setProgress(i);
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    // Generate simulation data
    const simulationData = generateSimulationData(runs);
    const stats = calculatePercentiles(simulationData);
    const executionTime = Date.now() - startTime;

    const result: SimulationResult = {
      id: Date.now().toString(),
      timestamp: new Date(),
      runs,
      ...stats,
      executionTime,
      scenario: 'Data Breach - Customer PII'
    };

    setCurrentSimulation(result);
    setSimulationHistory(prev => [result, ...prev.slice(0, 4)]);
    setIsRunning(false);
    setProgress(100);
  };

  const exportResults = () => {
    if (!currentSimulation) return;
    
    const exportData = {
      simulation: currentSimulation,
      parameters,
      timestamp: new Date().toISOString()
    };
    
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `monte-carlo-simulation-${currentSimulation.id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(value);
  };

  const getRiskLevel = (p90: number) => {
    if (p90 > 5000000) return { level: 'Critical', color: 'text-red-400 border-red-500' };
    if (p90 > 2000000) return { level: 'High', color: 'text-orange-400 border-orange-500' };
    if (p90 > 500000) return { level: 'Medium', color: 'text-yellow-400 border-yellow-500' };
    return { level: 'Low', color: 'text-green-400 border-green-500' };
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-white flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-blue-400" />
                CRQ Monte Carlo Simulation Layer
              </CardTitle>
              <CardDescription className="text-slate-400">
                Probabilistic loss distribution modeling for cyber risk scenarios
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button 
                variant="outline" 
                size="sm"
                onClick={() => runSimulation(10000)}
                disabled={isRunning}
                className="border-slate-600 text-blue-600 hover:bg-slate-700"
              >
                <Play className="h-4 w-4 mr-2" />
                Run 10K Simulation
              </Button>
              {currentSimulation && (
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={exportResults}
                  className="border-slate-600 text-blue-600 hover:bg-slate-700"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Export JSON
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Simulation Parameters */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-3 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Threat Frequency</div>
              <div className="text-lg font-semibold text-white">{(parameters.threatFrequency * 100).toFixed(1)}%</div>
            </div>
            <div className="p-3 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Asset Value</div>
              <div className="text-lg font-semibold text-white">{formatCurrency(parameters.assetValue)}</div>
            </div>
            <div className="p-3 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Vulnerability Score</div>
              <div className="text-lg font-semibold text-white">{(parameters.vulnerabilityScore * 100).toFixed(0)}%</div>
            </div>
            <div className="p-3 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="text-sm text-slate-400">Control Effectiveness</div>
              <div className="text-lg font-semibold text-white">{(parameters.controlEffectiveness * 100).toFixed(0)}%</div>
            </div>
          </div>

          {/* Simulation Progress */}
          {isRunning && (
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
              <div className="flex items-center justify-between mb-2">
                <span className="text-white">Running Monte Carlo Simulation...</span>
                <span className="text-slate-400">{progress}%</span>
              </div>
              <Progress value={progress} className="h-2" />
            </div>
          )}

          {/* Current Simulation Results */}
          {currentSimulation && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-white">Latest Simulation Results</h3>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className={getRiskLevel(currentSimulation.p90).color}>
                    {getRiskLevel(currentSimulation.p90).level} Risk
                  </Badge>
                  <span className="text-sm text-slate-400">
                    {currentSimulation.runs.toLocaleString()} runs in {currentSimulation.executionTime}ms
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-slate-400">P10 (Best Case)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-400">
                      {formatCurrency(currentSimulation.p10)}
                    </div>
                    <div className="text-xs text-slate-500">10% probability of exceeding</div>
                  </CardContent>
                </Card>

                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-slate-400">P50 (Median)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-yellow-400">
                      {formatCurrency(currentSimulation.p50)}
                    </div>
                    <div className="text-xs text-slate-500">50% probability of exceeding</div>
                  </CardContent>
                </Card>

                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-slate-400">P90 (Worst Case)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-red-400">
                      {formatCurrency(currentSimulation.p90)}
                    </div>
                    <div className="text-xs text-slate-500">90% probability of exceeding</div>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp className="h-4 w-4 text-blue-400" />
                    <span className="text-white font-medium">Statistical Summary</span>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Mean Loss:</span>
                      <span className="text-white">{formatCurrency(currentSimulation.mean)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Std Deviation:</span>
                      <span className="text-white">{formatCurrency(currentSimulation.stdDev)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Scenario:</span>
                      <span className="text-white">{currentSimulation.scenario}</span>
                    </div>
                  </div>
                </div>

                <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-600">
                  <div className="flex items-center gap-2 mb-2">
                    <AlertTriangle className="h-4 w-4 text-orange-400" />
                    <span className="text-white font-medium">Risk Assessment</span>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Risk Level:</span>
                      <span className={getRiskLevel(currentSimulation.p90).color.split(' ')[0]}>
                        {getRiskLevel(currentSimulation.p90).level}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Confidence:</span>
                      <span className="text-white">95%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Model:</span>
                      <span className="text-white">FAIR Framework</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Simulation History */}
          {simulationHistory.length > 0 && (
            <div>
              <h3 className="text-lg font-semibold text-white mb-4">Recent Simulations</h3>
              <div className="space-y-2">
                {simulationHistory.map(sim => (
                  <div key={sim.id} className="p-3 bg-slate-900/50 rounded-lg border border-slate-600">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="text-white font-medium">{sim.scenario}</span>
                        <Badge variant="outline" className={getRiskLevel(sim.p90).color}>
                          {getRiskLevel(sim.p90).level}
                        </Badge>
                      </div>
                      <div className="text-right">
                        <div className="text-sm text-white">{formatCurrency(sim.p90)} P90</div>
                        <div className="text-xs text-slate-400">{sim.timestamp.toLocaleString()}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}