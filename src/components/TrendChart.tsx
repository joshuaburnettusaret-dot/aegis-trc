import { XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Area, AreaChart } from 'recharts';

const data = [
  { date: '10/14', threats: 12, incidents: 3, vulnerabilities: 8 },
  { date: '10/15', threats: 15, incidents: 5, vulnerabilities: 6 },
  { date: '10/16', threats: 8, incidents: 2, vulnerabilities: 12 },
  { date: '10/17', threats: 22, incidents: 7, vulnerabilities: 4 },
  { date: '10/18', threats: 18, incidents: 4, vulnerabilities: 9 },
  { date: '10/19', threats: 14, incidents: 6, vulnerabilities: 7 },
  { date: '10/20', threats: 11, incidents: 2, vulnerabilities: 5 }
];

export function TrendChart() {
  return (
    <div className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
          <defs>
            <linearGradient id="threatsGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3}/>
              <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
            </linearGradient>
            <linearGradient id="incidentsGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#f97316" stopOpacity={0.3}/>
              <stop offset="95%" stopColor="#f97316" stopOpacity={0}/>
            </linearGradient>
            <linearGradient id="vulnerabilitiesGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#eab308" stopOpacity={0.3}/>
              <stop offset="95%" stopColor="#eab308" stopOpacity={0}/>
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#475569" />
          <XAxis 
            dataKey="date" 
            stroke="#94a3b8"
            fontSize={12}
          />
          <YAxis 
            stroke="#94a3b8"
            fontSize={12}
          />
          <Tooltip 
            contentStyle={{ 
              backgroundColor: '#1e293b', 
              border: '1px solid #475569',
              borderRadius: '8px',
              color: '#f1f5f9'
            }}
            labelStyle={{ color: '#94a3b8' }}
          />
          <Area
            type="monotone"
            dataKey="threats"
            stroke="#ef4444"
            fillOpacity={1}
            fill="url(#threatsGradient)"
            strokeWidth={2}
            name="Threats"
          />
          <Area
            type="monotone"
            dataKey="incidents"
            stroke="#f97316"
            fillOpacity={1}
            fill="url(#incidentsGradient)"
            strokeWidth={2}
            name="Incidents"
          />
          <Area
            type="monotone"
            dataKey="vulnerabilities"
            stroke="#eab308"
            fillOpacity={1}
            fill="url(#vulnerabilitiesGradient)"
            strokeWidth={2}
            name="Vulnerabilities"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}