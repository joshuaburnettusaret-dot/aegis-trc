import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from './card';
import { Badge } from './badge';
import { LucideIcon } from 'lucide-react';

interface SecurityMetricProps {
  title: string;
  value: string;
  description: string;
  icon: LucideIcon;
  trend?: 'up' | 'down' | 'stable';
  trendValue?: string;
  status?: 'excellent' | 'good' | 'warning';
}

const statusColors = {
  excellent: 'bg-green-100 text-green-800 border-green-200',
  good: 'bg-blue-100 text-blue-800 border-blue-200',
  warning: 'bg-yellow-100 text-yellow-800 border-yellow-200'
};

export const SecurityMetric: React.FC<SecurityMetricProps> = ({
  title,
  value,
  description,
  icon: Icon,
  trend,
  trendValue,
  status = 'good'
}) => {
  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between">
          <div className="text-2xl font-bold">{value}</div>
          {status && (
            <Badge className={statusColors[status]}>
              {status}
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          {description}
        </p>
        {trend && trendValue && (
          <div className="flex items-center mt-2">
            <span className={`text-xs ${
              trend === 'up' ? 'text-green-600' : 
              trend === 'down' ? 'text-red-600' : 'text-gray-600'
            }`}>
              {trend === 'up' ? '↗' : trend === 'down' ? '↘' : '→'} {trendValue}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
};