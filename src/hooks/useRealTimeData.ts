import { useState, useEffect } from 'react';

export interface ThreatIndicator {
  id: string;
  type: 'malware' | 'phishing' | 'vulnerability' | 'suspicious_activity';
  severity: 'critical' | 'high' | 'medium' | 'low';
  source: string;
  indicator: string;
  description: string;
  timestamp: string;
  confidence: number;
  tags: string[];
  status: 'active' | 'resolved' | 'investigating';
  ioc?: string;
}

export interface AssetData {
  id: string;
  name: string;
  type: 'server' | 'workstation' | 'network_device' | 'application';
  riskScore: number;
  vulnerabilities: number;
  lastScan: string;
  status: 'online' | 'offline' | 'maintenance';
  ip: string;
}

export function useRealTimeData() {
  const [threatData, setThreatData] = useState<ThreatIndicator[]>([]);
  const [assetData, setAssetData] = useState<AssetData[]>([]);
  const [isConnected] = useState(true);

  useEffect(() => {
    // Initialize with mock data
    const mockThreats: ThreatIndicator[] = [
      {
        id: '1',
        type: 'malware',
        severity: 'critical',
        source: 'VirusTotal',
        indicator: '192.168.1.100',
        description: 'Suspicious network activity detected from internal host',
        timestamp: new Date().toISOString(),
        confidence: 95,
        tags: ['lateral_movement', 'command_control'],
        status: 'active',
        ioc: 'hash:abc123def456'
      },
      {
        id: '2',
        type: 'phishing',
        severity: 'high',
        source: 'Email Security',
        indicator: 'suspicious-email@example.com',
        description: 'Phishing attempt targeting finance department',
        timestamp: new Date(Date.now() - 300000).toISOString(),
        confidence: 87,
        tags: ['social_engineering', 'credential_theft'],
        status: 'investigating',
        ioc: 'domain:suspicious-site.com'
      },
      {
        id: '3',
        type: 'vulnerability',
        severity: 'medium',
        source: 'Vulnerability Scanner',
        indicator: 'CVE-2023-12345',
        description: 'Unpatched vulnerability in web server',
        timestamp: new Date(Date.now() - 600000).toISOString(),
        confidence: 92,
        tags: ['web_application', 'rce'],
        status: 'active'
      },
      {
        id: '4',
        type: 'suspicious_activity',
        severity: 'high',
        source: 'SIEM',
        indicator: 'user.admin@company.com',
        description: 'Unusual login pattern detected for privileged account',
        timestamp: new Date(Date.now() - 900000).toISOString(),
        confidence: 78,
        tags: ['privilege_escalation', 'anomalous_behavior'],
        status: 'investigating'
      },
      {
        id: '5',
        type: 'malware',
        severity: 'critical',
        source: 'Endpoint Detection',
        indicator: 'trojan.exe',
        description: 'Malicious executable detected on endpoint',
        timestamp: new Date(Date.now() - 1200000).toISOString(),
        confidence: 98,
        tags: ['malware', 'persistence'],
        status: 'active',
        ioc: 'file:trojan.exe'
      }
    ];

    const mockAssets: AssetData[] = [
      {
        id: '1',
        name: 'Web Server 01',
        type: 'server',
        ip: '10.0.1.100',
        riskScore: 85,
        vulnerabilities: 12,
        lastScan: new Date(Date.now() - 3600000).toISOString(),
        status: 'online'
      },
      {
        id: '2',
        name: 'Database Server',
        type: 'server',
        ip: '10.0.1.200',
        riskScore: 92,
        vulnerabilities: 8,
        lastScan: new Date(Date.now() - 7200000).toISOString(),
        status: 'online'
      },
      {
        id: '3',
        name: 'Admin Workstation',
        type: 'workstation',
        ip: '10.0.2.50',
        riskScore: 67,
        vulnerabilities: 5,
        lastScan: new Date(Date.now() - 1800000).toISOString(),
        status: 'online'
      },
      {
        id: '4',
        name: 'Core Router',
        type: 'network_device',
        ip: '10.0.0.1',
        riskScore: 45,
        vulnerabilities: 2,
        lastScan: new Date(Date.now() - 10800000).toISOString(),
        status: 'online'
      },
      {
        id: '5',
        name: 'Email Server',
        type: 'application',
        ip: '10.0.1.150',
        riskScore: 73,
        vulnerabilities: 7,
        lastScan: new Date(Date.now() - 5400000).toISOString(),
        status: 'maintenance'
      }
    ];

    setThreatData(mockThreats);
    setAssetData(mockAssets);

    // Simulate real-time updates
    const interval = setInterval(() => {
      // Randomly add new threats
      if (Math.random() > 0.7) {
        const threatTypes: ThreatIndicator['type'][] = ['malware', 'phishing', 'vulnerability', 'suspicious_activity'];
        const severityLevels: ThreatIndicator['severity'][] = ['critical', 'high', 'medium', 'low'];
        const statusOptions: ThreatIndicator['status'][] = ['active', 'investigating', 'resolved'];
        
        const newThreat: ThreatIndicator = {
          id: Date.now().toString(),
          type: threatTypes[Math.floor(Math.random() * threatTypes.length)],
          severity: severityLevels[Math.floor(Math.random() * severityLevels.length)],
          source: ['VirusTotal', 'MISP', 'SIEM', 'Endpoint Detection'][Math.floor(Math.random() * 4)],
          indicator: `192.168.1.${Math.floor(Math.random() * 255)}`,
          description: 'New threat indicator detected',
          timestamp: new Date().toISOString(),
          confidence: Math.floor(Math.random() * 40) + 60,
          tags: ['automated_detection'],
          status: statusOptions[Math.floor(Math.random() * statusOptions.length)]
        };

        setThreatData(prev => [newThreat, ...prev.slice(0, 19)]);
      }
    }, 15000);

    return () => clearInterval(interval);
  }, []);

  return {
    threatData,
    assetData,
    isConnected
  };
}