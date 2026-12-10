import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './card';
import { Badge } from './badge';
import { CheckCircle, Clock, AlertCircle } from 'lucide-react';

interface ComplianceCardProps {
  title: string;
  description: string;
  status: 'completed' | 'in-progress' | 'planned';
  date?: string;
  certificationBody?: string;
  validUntil?: string;
  icon?: string;
}

const statusConfig = {
  completed: {
    icon: CheckCircle,
    color: 'bg-green-100 text-green-800 border-green-200',
    iconColor: 'text-green-600'
  },
  'in-progress': {
    icon: Clock,
    color: 'bg-yellow-100 text-yellow-800 border-yellow-200',
    iconColor: 'text-yellow-600'
  },
  planned: {
    icon: AlertCircle,
    color: 'bg-blue-100 text-blue-800 border-blue-200',
    iconColor: 'text-blue-600'
  }
};

export const ComplianceCard: React.FC<ComplianceCardProps> = ({
  title,
  description,
  status,
  date,
  certificationBody,
  validUntil,
  icon
}) => {
  const StatusIcon = statusConfig[status].icon;

  return (
    <Card className="h-full transition-shadow hover:shadow-lg">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between">
          <div className="flex items-center space-x-3">
            {icon && (
              <img 
                src={`/assets/${icon}`} 
                alt={title} 
                className="w-8 h-8 object-contain"
              />
            )}
            <div>
              <CardTitle className="text-lg">{title}</CardTitle>
              {certificationBody && (
                <p className="text-sm text-muted-foreground mt-1">
                  {certificationBody}
                </p>
              )}
            </div>
          </div>
          <Badge className={statusConfig[status].color}>
            <StatusIcon className={`w-3 h-3 mr-1 ${statusConfig[status].iconColor}`} />
            {status.replace('-', ' ')}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <CardDescription className="text-sm leading-relaxed mb-4">
          {description}
        </CardDescription>
        <div className="space-y-2 text-sm">
          {date && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {status === 'completed' ? 'Certified:' : 'Target Date:'}
              </span>
              <span className="font-medium">{date}</span>
            </div>
          )}
          {validUntil && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Valid Until:</span>
              <span className="font-medium">{validUntil}</span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};