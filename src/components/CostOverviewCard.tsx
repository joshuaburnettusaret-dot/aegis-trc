import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { DollarSign, TrendingUp, Shield } from 'lucide-react';

export function CostOverviewCard() {
  const costData = {
    totalBudget: 2500000,
    spent: 1875000,
    categories: [
      { name: 'Security Tools', budget: 800000, spent: 720000, color: 'bg-blue-500' },
      { name: 'Personnel', budget: 1200000, spent: 950000, color: 'bg-green-500' },
      { name: 'Training', budget: 200000, spent: 85000, color: 'bg-yellow-500' },
      { name: 'Compliance', budget: 300000, spent: 120000, color: 'bg-purple-500' }
    ],
    roi: {
      incidentsPrevented: 23,
      costSavings: 450000,
      efficiency: 87
    }
  };

  const spentPercentage = (costData.spent / costData.totalBudget) * 100;

  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white flex items-center">
          <DollarSign className="h-5 w-5 mr-2" />
          Security Investment Overview
        </CardTitle>
        <CardDescription className="text-slate-400">
          Budget allocation and ROI analysis
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Total Budget Progress */}
        <div>
          <div className="flex justify-between items-center mb-2">
            <span className="text-sm text-blue-600">Total Budget Utilization</span>
            <span className="text-sm text-white font-medium">
              ${costData.spent.toLocaleString()} / ${costData.totalBudget.toLocaleString()}
            </span>
          </div>
          <Progress value={spentPercentage} className="h-3" />
          <div className="flex justify-between text-xs text-slate-400 mt-1">
            <span>75% utilized</span>
            <span>${(costData.totalBudget - costData.spent).toLocaleString()} remaining</span>
          </div>
        </div>

        {/* Category Breakdown */}
        <div className="space-y-3">
          <h4 className="text-sm font-medium text-white">Budget by Category</h4>
          {costData.categories.map((category, index) => {
            const categoryPercentage = (category.spent / category.budget) * 100;
            return (
              <div key={index} className="space-y-2">
                <div className="flex justify-between items-center">
                  <div className="flex items-center space-x-2">
                    <div className={`w-3 h-3 rounded-full ${category.color}`} />
                    <span className="text-sm text-blue-600">{category.name}</span>
                  </div>
                  <span className="text-xs text-slate-400">
                    ${category.spent.toLocaleString()} / ${category.budget.toLocaleString()}
                  </span>
                </div>
                <Progress value={categoryPercentage} className="h-2" />
              </div>
            );
          })}
        </div>

        {/* ROI Metrics */}
        <div className="pt-4 border-t border-slate-600">
          <h4 className="text-sm font-medium text-white mb-3">Security ROI</h4>
          <div className="grid grid-cols-1 gap-3">
            <div className="flex items-center justify-between p-3 bg-slate-700/50 rounded-lg">
              <div className="flex items-center space-x-2">
                <Shield className="h-4 w-4 text-green-400" />
                <span className="text-sm text-blue-600">Incidents Prevented</span>
              </div>
              <Badge className="bg-green-500/20 text-green-400 border-green-500/30">
                {costData.roi.incidentsPrevented}
              </Badge>
            </div>
            
            <div className="flex items-center justify-between p-3 bg-slate-700/50 rounded-lg">
              <div className="flex items-center space-x-2">
                <TrendingUp className="h-4 w-4 text-blue-400" />
                <span className="text-sm text-blue-600">Cost Savings</span>
              </div>
              <span className="text-sm font-medium text-white">
                ${costData.roi.costSavings.toLocaleString()}
              </span>
            </div>
            
            <div className="flex items-center justify-between p-3 bg-slate-700/50 rounded-lg">
              <div className="flex items-center space-x-2">
                <TrendingUp className="h-4 w-4 text-yellow-400" />
                <span className="text-sm text-blue-600">Efficiency Score</span>
              </div>
              <span className="text-sm font-medium text-white">
                {costData.roi.efficiency}%
              </span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}