import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ComplianceCard } from '../ui/ComplianceCard';
import { SecurityMetric } from '../ui/SecurityMetric';
import { 
  Shield, 
  Lock, 
  Users, 
  FileText, 
  Calendar, 
  Download,
  ExternalLink,
  Key,
  Database,
  Globe,
  CheckCircle,
  Clock,
  AlertTriangle,
  ArrowLeft
} from 'lucide-react';

export const TrustPage: React.FC = () => {
  const navigate = useNavigate();

  const handleClose = () => {
    navigate('/');
  };

  const encryptionDetails = [
    {
      title: 'Data at Rest',
      description: 'AES-256 encryption for all stored data',
      implementation: 'PostgreSQL TDE with customer-managed keys'
    },
    {
      title: 'Data in Transit',
      description: 'TLS 1.3 for all communications',
      implementation: 'End-to-end encryption with perfect forward secrecy'
    },
    {
      title: 'Key Management',
      description: 'Hardware Security Modules (HSM)',
      implementation: 'FIPS 140-2 Level 3 certified key storage'
    },
    {
      title: 'Application Layer',
      description: 'Field-level encryption for PII',
      implementation: 'Zero-knowledge architecture for sensitive data'
    }
  ];

  const subProcessors = [
    {
      name: 'Amazon Web Services (AWS)',
      purpose: 'Cloud Infrastructure & Hosting',
      location: 'United States',
      certifications: ['SOC 2', 'ISO 27001', 'FedRAMP']
    },
    {
      name: 'Supabase',
      purpose: 'Database & Authentication Services',
      location: 'United States',
      certifications: ['SOC 2', 'ISO 27001']
    },
    {
      name: 'Stripe',
      purpose: 'Payment Processing',
      location: 'United States',
      certifications: ['PCI DSS Level 1', 'SOC 2']
    },
    {
      name: 'SendGrid',
      purpose: 'Email Communications',
      location: 'United States',
      certifications: ['SOC 2', 'ISO 27001']
    }
  ];

  const complianceRoadmap = [
    {
      title: 'SOC 2 Type II',
      description: 'Comprehensive security, availability, and confidentiality audit covering our entire infrastructure and operations.',
      status: 'completed' as const,
      date: 'March 2024',
      certificationBody: 'Deloitte & Touche LLP',
      validUntil: 'March 2025',
      icon: 'soc2-badge.png'
    },
    {
      title: 'ISO 27001',
      description: 'International standard for information security management systems, demonstrating systematic approach to managing sensitive information.',
      status: 'in-progress' as const,
      date: 'Q2 2024',
      certificationBody: 'BSI Group',
      icon: 'iso27001-badge.png'
    },
    {
      title: 'GDPR Compliance',
      description: 'Full compliance with European General Data Protection Regulation for handling EU citizen data.',
      status: 'completed' as const,
      date: 'January 2024',
      certificationBody: 'Internal Assessment'
    },
    {
      title: 'HIPAA Compliance',
      description: 'Healthcare data protection standards for organizations handling protected health information.',
      status: 'planned' as const,
      date: 'Q4 2024',
      certificationBody: 'TBD'
    }
  ];

  const securityMetrics = [
    {
      title: 'Uptime SLA',
      value: '99.9%',
      description: 'Guaranteed service availability',
      icon: Globe,
      status: 'excellent' as const
    },
    {
      title: 'Incident Response',
      value: '<15min',
      description: 'Mean time to detection',
      icon: AlertTriangle,
      status: 'excellent' as const
    },
    {
      title: 'Data Retention',
      value: '7 years',
      description: 'Compliance audit trail',
      icon: Database,
      status: 'good' as const
    },
    {
      title: 'Key Rotation',
      value: '90 days',
      description: 'Automated encryption key rotation',
      icon: Key,
      status: 'excellent' as const
    }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 relative">
      {/* Close Button */}
      <div className="fixed top-4 right-4 z-50">
        <Button
          onClick={handleClose}
          variant="outline"
          size="sm"
          className="bg-white/80 backdrop-blur-sm border-gray-300 hover:bg-white"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Login
        </Button>
      </div>

      {/* Hero Section */}
      <section className="relative py-20 px-4">
        <div className="max-w-6xl mx-auto text-center">
          <div className="flex justify-center mb-6">
            <img 
              src="/assets/security-shield.png" 
              alt="Security Shield" 
              className="w-16 h-16"
            />
          </div>
          <h1 className="text-4xl md:text-6xl font-bold text-gray-900 mb-6">
            Trust & Compliance
          </h1>
          <p className="text-xl text-gray-600 max-w-3xl mx-auto mb-8">
            Aegis is built with security-first principles and enterprise-grade compliance. 
            We provide complete transparency into our security practices, certifications, 
            and data protection measures.
          </p>
          <div className="flex flex-wrap justify-center gap-4">
            <Button size="lg" className="bg-blue-600 hover:bg-blue-700">
              <Download className="w-4 h-4 mr-2" />
              Download Security Whitepaper
            </Button>
            <Button variant="outline" size="lg">
              <ExternalLink className="w-4 h-4 mr-2" />
              View Penetration Test Results
            </Button>
          </div>
        </div>
      </section>

      {/* Security Metrics */}
      <section className="py-16 px-4">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">Security at a Glance</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {securityMetrics.map((metric, index) => (
              <SecurityMetric key={index} {...metric} />
            ))}
          </div>
        </div>
      </section>

      {/* Encryption & Security */}
      <section className="py-16 px-4 bg-white">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold mb-4">Encryption & Data Security</h2>
            <p className="text-gray-600 max-w-2xl mx-auto">
              We implement military-grade encryption and security measures to protect your data 
              at every layer of our infrastructure.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {encryptionDetails.map((detail, index) => (
              <Card key={index} className="transition-shadow hover:shadow-lg">
                <CardHeader>
                  <div className="flex items-center space-x-3">
                    <Lock className="w-6 h-6 text-blue-600" />
                    <CardTitle>{detail.title}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <CardDescription className="mb-3">
                    {detail.description}
                  </CardDescription>
                  <div className="bg-gray-50 p-3 rounded-lg">
                    <p className="text-sm font-medium text-gray-700">
                      Implementation: {detail.implementation}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Sub-processors */}
      <section className="py-16 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold mb-4">Sub-processors & Partners</h2>
            <p className="text-gray-600 max-w-2xl mx-auto">
              We carefully vet all third-party service providers to ensure they meet 
              our strict security and compliance standards.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {subProcessors.map((processor, index) => (
              <Card key={index} className="transition-shadow hover:shadow-lg">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center space-x-2">
                      <Users className="w-5 h-5 text-blue-600" />
                      <span>{processor.name}</span>
                    </CardTitle>
                    <Badge variant="outline">{processor.location}</Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-gray-600 mb-4">{processor.purpose}</p>
                  <div>
                    <p className="text-sm font-medium text-gray-700 mb-2">Certifications:</p>
                    <div className="flex flex-wrap gap-2">
                      {processor.certifications.map((cert, certIndex) => (
                        <Badge key={certIndex} className="bg-green-100 text-green-800">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          {cert}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Privacy Commitments */}
      <section className="py-16 px-4 bg-white">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold mb-4">Privacy Commitments</h2>
            <p className="text-gray-600 max-w-2xl mx-auto">
              Your data privacy is fundamental to our service. We commit to transparent 
              data practices and give you full control over your information.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <Card className="text-center">
              <CardHeader>
                <Shield className="w-12 h-12 text-blue-600 mx-auto mb-4" />
                <CardTitle>Data Minimization</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600">
                  We collect only the data necessary to provide our services and 
                  delete it when no longer needed.
                </p>
              </CardContent>
            </Card>
            <Card className="text-center">
              <CardHeader>
                <Users className="w-12 h-12 text-blue-600 mx-auto mb-4" />
                <CardTitle>User Rights</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600">
                  Full data portability, right to deletion, and transparent 
                  access to all data we store about you.
                </p>
              </CardContent>
            </Card>
            <Card className="text-center">
              <CardHeader>
                <Globe className="w-12 h-12 text-blue-600 mx-auto mb-4" />
                <CardTitle>Global Compliance</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600">
                  GDPR, CCPA, and other regional privacy laws compliance 
                  built into our platform architecture.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Compliance Roadmap */}
      <section className="py-16 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold mb-4">Compliance Roadmap</h2>
            <p className="text-gray-600 max-w-2xl mx-auto">
              Our commitment to security and compliance is ongoing. Here's our current 
              certification status and upcoming milestones.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {complianceRoadmap.map((item, index) => (
              <ComplianceCard key={index} {...item} />
            ))}
          </div>
        </div>
      </section>

      {/* Penetration Testing */}
      <section className="py-16 px-4 bg-white">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-3xl font-bold mb-6">Penetration Testing</h2>
          <p className="text-gray-600 mb-8">
            We conduct regular security assessments with leading cybersecurity firms 
            to identify and address potential vulnerabilities.
          </p>
          <Card className="text-left">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center space-x-2">
                  <Calendar className="w-5 h-5 text-blue-600" />
                  <span>Scheduled Security Assessment</span>
                </CardTitle>
                <Badge className="bg-blue-100 text-blue-800">
                  <Clock className="w-3 h-3 mr-1" />
                  Upcoming
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h4 className="font-semibold mb-2">Next Assessment</h4>
                  <p className="text-gray-600 mb-4">
                    Comprehensive penetration testing scheduled for Q2 2024 
                    with Rapid7 security experts.
                  </p>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Testing Firm:</span>
                      <span className="font-medium">Rapid7</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Scheduled Date:</span>
                      <span className="font-medium">June 15-30, 2024</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Scope:</span>
                      <span className="font-medium">Full Infrastructure</span>
                    </div>
                  </div>
                </div>
                <div>
                  <h4 className="font-semibold mb-2">Previous Results</h4>
                  <p className="text-gray-600 mb-4">
                    Our last assessment in December 2023 resulted in zero 
                    critical vulnerabilities and 100% remediation of findings.
                  </p>
                  <Button variant="outline" className="w-full">
                    <FileText className="w-4 h-4 mr-2" />
                    View Executive Summary
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Contact & Resources */}
      <section className="py-16 px-4 bg-gray-50">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-3xl font-bold mb-6">Security Resources</h2>
          <p className="text-gray-600 mb-8">
            Access our security documentation, policies, and contact our security team 
            for any questions or concerns.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Button variant="outline" size="lg" className="h-auto p-6 flex-col space-y-2">
              <Download className="w-6 h-6" />
              <span className="font-semibold">Security Whitepaper</span>
              <span className="text-sm text-gray-500">Detailed security architecture</span>
            </Button>
            <Button variant="outline" size="lg" className="h-auto p-6 flex-col space-y-2">
              <FileText className="w-6 h-6" />
              <span className="font-semibold">Privacy Policy</span>
              <span className="text-sm text-gray-500">Data handling practices</span>
            </Button>
            <Button variant="outline" size="lg" className="h-auto p-6 flex-col space-y-2">
              <ExternalLink className="w-6 h-6" />
              <span className="font-semibold">Security Contact</span>
              <span className="text-sm text-gray-500">security@aegis.com</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
};