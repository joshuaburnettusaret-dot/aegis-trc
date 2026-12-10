import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { CheckCircle, Building2, Shield, Settings, ArrowRight, ArrowLeft } from 'lucide-react';
import { SecurityRequirementsManager } from '@/components/onboarding/SecurityRequirementsManager';
import { ServiceConfigurationManager } from '@/components/onboarding/ServiceConfigurationManager';
import { ReviewSubmitManager } from '@/components/onboarding/ReviewSubmitManager';

interface CustomerData {
  // Company Information
  companyName: string;
  industry: string;
  companySize: string;
  website: string;
  
  // Primary Contact
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  jobTitle: string;
  
  // Security Requirements
  complianceFrameworks: string[];
  securityConcerns: string[];
  currentSolutions: string;
  
  // Service Configuration
  selectedServices: string[];
  deploymentPreference: string;
  supportLevel: string;
  
  // Additional Information
  specialRequirements: string;
  expectedGoLiveDate: string;
}

const OnboardingStep = ({ 
  title, 
  description, 
  icon: Icon, 
  children, 
  isActive, 
  isCompleted 
}: {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  isActive: boolean;
  isCompleted: boolean;
}) => (
  <Card className={`transition-all duration-200 ${isActive ? 'ring-2 ring-blue-500' : ''}`}>
    <CardHeader>
      <div className="flex items-center space-x-3">
        <div className={`p-2 rounded-full ${isCompleted ? 'bg-green-100 text-green-600' : isActive ? 'bg-blue-100 text-blue-600' : 'bg-gray-100 text-gray-400'}`}>
          {isCompleted ? <CheckCircle className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
        </div>
        <div>
          <CardTitle className="text-lg">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {isCompleted && <Badge variant="secondary" className="ml-auto">Completed</Badge>}
      </div>
    </CardHeader>
    {isActive && (
      <CardContent>
        {children}
      </CardContent>
    )}
  </Card>
);

export default function CustomerOnboarding() {
  const [currentStep, setCurrentStep] = useState(0);
  const [selectedManager, setSelectedManager] = useState<string | null>(null);
  const [customerData, setCustomerData] = useState<CustomerData>({
    companyName: '',
    industry: '',
    companySize: '',
    website: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    jobTitle: '',
    complianceFrameworks: [],
    securityConcerns: [],
    currentSolutions: '',
    selectedServices: [],
    deploymentPreference: '',
    supportLevel: '',
    specialRequirements: '',
    expectedGoLiveDate: ''
  });

  const steps = [
    {
      title: 'Company Information',
      description: 'Basic company details and contact information',
      icon: Building2
    },
    {
      title: 'Security Requirements',
      description: 'Compliance frameworks and security needs',
      icon: Shield
    },
    {
      title: 'Service Configuration',
      description: 'Select services and deployment preferences',
      icon: Settings
    },
    {
      title: 'Review & Submit',
      description: 'Review information and complete onboarding',
      icon: CheckCircle
    }
  ];

  const updateCustomerData = (field: keyof CustomerData, value: any) => {
    setCustomerData(prev => ({ ...prev, [field]: value }));
  };

  const handleArrayToggle = (field: keyof CustomerData, value: string) => {
    const currentArray = customerData[field] as string[];
    const newArray = currentArray.includes(value)
      ? currentArray.filter(item => item !== value)
      : [...currentArray, value];
    updateCustomerData(field, newArray);
  };

  const nextStep = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep(currentStep + 1);
    }
  };

  const prevStep = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleSubmit = () => {
    // Here you would typically send the data to your backend
    console.log('Customer onboarding data:', customerData);
    alert('Customer onboarding completed successfully!');
  };

  const handleManagerClick = (managerType: string) => {
    setSelectedManager(managerType);
  };

  const handleBackFromManager = () => {
    setSelectedManager(null);
  };

  // If a manager is selected, show the respective manager component
  if (selectedManager === 'security') {
    return <SecurityRequirementsManager onBack={handleBackFromManager} />;
  }
  if (selectedManager === 'service') {
    return <ServiceConfigurationManager onBack={handleBackFromManager} />;
  }
  if (selectedManager === 'review') {
    return <ReviewSubmitManager onBack={handleBackFromManager} />;
  }

  const progress = ((currentStep + 1) / steps.length) * 100;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Customer Onboarding</h1>
        <p className="text-muted-foreground">
          Welcome new customers to Aegis TRC with a comprehensive onboarding process
        </p>
      </div>

      <div className="mb-8">
        <div className="flex justify-between text-sm text-muted-foreground mb-2">
          <span>Progress</span>
          <span>{Math.round(progress)}% Complete</span>
        </div>
        <Progress value={progress} className="h-2" />
      </div>

      <div className="space-y-4">
        {steps.map((step, index) => (
          <OnboardingStep
            key={index}
            title={step.title}
            description={step.description}
            icon={step.icon}
            isActive={currentStep === index}
            isCompleted={currentStep > index}
          >
            {/* Step 0: Company Information */}
            {index === 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="companyName">Company Name *</Label>
                  <Input
                    id="companyName"
                    value={customerData.companyName}
                    onChange={(e) => updateCustomerData('companyName', e.target.value)}
                    placeholder="Enter company name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="industry">Industry *</Label>
                  <Select value={customerData.industry} onValueChange={(value) => updateCustomerData('industry', value)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select industry" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="financial">Financial Services</SelectItem>
                      <SelectItem value="healthcare">Healthcare</SelectItem>
                      <SelectItem value="technology">Technology</SelectItem>
                      <SelectItem value="manufacturing">Manufacturing</SelectItem>
                      <SelectItem value="retail">Retail</SelectItem>
                      <SelectItem value="government">Government</SelectItem>
                      <SelectItem value="other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="companySize">Company Size *</Label>
                  <Select value={customerData.companySize} onValueChange={(value) => updateCustomerData('companySize', value)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select company size" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="startup">Startup (1-10 employees)</SelectItem>
                      <SelectItem value="small">Small (11-50 employees)</SelectItem>
                      <SelectItem value="medium">Medium (51-200 employees)</SelectItem>
                      <SelectItem value="large">Large (201-1000 employees)</SelectItem>
                      <SelectItem value="enterprise">Enterprise (1000+ employees)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="website">Website</Label>
                  <Input
                    id="website"
                    value={customerData.website}
                    onChange={(e) => updateCustomerData('website', e.target.value)}
                    placeholder="https://company.com"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contactName">Primary Contact Name *</Label>
                  <Input
                    id="contactName"
                    value={customerData.contactName}
                    onChange={(e) => updateCustomerData('contactName', e.target.value)}
                    placeholder="Enter contact name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contactEmail">Email Address *</Label>
                  <Input
                    id="contactEmail"
                    type="email"
                    value={customerData.contactEmail}
                    onChange={(e) => updateCustomerData('contactEmail', e.target.value)}
                    placeholder="contact@company.com"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contactPhone">Phone Number</Label>
                  <Input
                    id="contactPhone"
                    value={customerData.contactPhone}
                    onChange={(e) => updateCustomerData('contactPhone', e.target.value)}
                    placeholder="+1 (555) 123-4567"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="jobTitle">Job Title *</Label>
                  <Input
                    id="jobTitle"
                    value={customerData.jobTitle}
                    onChange={(e) => updateCustomerData('jobTitle', e.target.value)}
                    placeholder="e.g., CISO, IT Director"
                  />
                </div>
              </div>
            )}

            {/* Step 1: Security Requirements */}
            {index === 1 && (
              <div className="space-y-6">
                <div>
                  <Label className="text-base font-medium">Compliance Frameworks</Label>
                  <p className="text-sm text-muted-foreground mb-3">Select all applicable compliance frameworks</p>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {['SOC 2', 'ISO 27001', 'HIPAA', 'PCI DSS', 'GDPR', 'NIST', 'FedRAMP', 'FISMA'].map((framework) => (
                      <div key={framework} className="flex items-center space-x-2">
                        <Checkbox
                          id={framework}
                          checked={customerData.complianceFrameworks.includes(framework)}
                          onCheckedChange={() => handleArrayToggle('complianceFrameworks', framework)}
                        />
                        <Label htmlFor={framework} className="text-sm">{framework}</Label>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <Label className="text-base font-medium">Primary Security Concerns</Label>
                  <p className="text-sm text-muted-foreground mb-3">What are your main security challenges?</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {[
                      'Data Breach Prevention',
                      'Incident Response',
                      'Vulnerability Management',
                      'Access Control',
                      'Threat Detection',
                      'Compliance Reporting',
                      'Security Awareness Training',
                      'Third-party Risk Management'
                    ].map((concern) => (
                      <div key={concern} className="flex items-center space-x-2">
                        <Checkbox
                          id={concern}
                          checked={customerData.securityConcerns.includes(concern)}
                          onCheckedChange={() => handleArrayToggle('securityConcerns', concern)}
                        />
                        <Label htmlFor={concern} className="text-sm">{concern}</Label>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="currentSolutions">Current Security Solutions</Label>
                  <Textarea
                    id="currentSolutions"
                    value={customerData.currentSolutions}
                    onChange={(e) => updateCustomerData('currentSolutions', e.target.value)}
                    placeholder="Describe your current security tools and solutions..."
                    rows={3}
                  />
                </div>

                <div className="mt-4">
                  <Button 
                    variant="outline" 
                    onClick={() => handleManagerClick('security')}
                    className="w-full"
                  >
                    Open Security Requirements Manager
                  </Button>
                </div>
              </div>
            )}

            {/* Step 2: Service Configuration */}
            {index === 2 && (
              <div className="space-y-6">
                <div>
                  <Label className="text-base font-medium">Aegis TRC Services</Label>
                  <p className="text-sm text-muted-foreground mb-3">Select the services you need</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {[
                      'Threat Intelligence',
                      'Incident Response',
                      'Vulnerability Assessment',
                      'Compliance Management',
                      'Security Monitoring',
                      'Risk Assessment',
                      'Security Training',
                      'Penetration Testing'
                    ].map((service) => (
                      <div key={service} className="flex items-center space-x-2">
                        <Checkbox
                          id={service}
                          checked={customerData.selectedServices.includes(service)}
                          onCheckedChange={() => handleArrayToggle('selectedServices', service)}
                        />
                        <Label htmlFor={service} className="text-sm">{service}</Label>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="deploymentPreference">Deployment Preference</Label>
                    <Select value={customerData.deploymentPreference} onValueChange={(value) => updateCustomerData('deploymentPreference', value)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select deployment type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cloud">Cloud-based</SelectItem>
                        <SelectItem value="onpremise">On-premise</SelectItem>
                        <SelectItem value="hybrid">Hybrid</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="supportLevel">Support Level</Label>
                    <Select value={customerData.supportLevel} onValueChange={(value) => updateCustomerData('supportLevel', value)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select support level" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="basic">Basic (Business Hours)</SelectItem>
                        <SelectItem value="premium">Premium (24/7)</SelectItem>
                        <SelectItem value="enterprise">Enterprise (Dedicated)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="expectedGoLiveDate">Expected Go-Live Date</Label>
                  <Input
                    id="expectedGoLiveDate"
                    type="date"
                    value={customerData.expectedGoLiveDate}
                    onChange={(e) => updateCustomerData('expectedGoLiveDate', e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="specialRequirements">Special Requirements</Label>
                  <Textarea
                    id="specialRequirements"
                    value={customerData.specialRequirements}
                    onChange={(e) => updateCustomerData('specialRequirements', e.target.value)}
                    placeholder="Any special requirements or customizations needed..."
                    rows={3}
                  />
                </div>

                <div className="mt-4">
                  <Button 
                    variant="outline" 
                    onClick={() => handleManagerClick('service')}
                    className="w-full"
                  >
                    Open Service Configuration Manager
                  </Button>
                </div>
              </div>
            )}

            {/* Step 3: Review & Submit */}
            {index === 3 && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Company Information</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div><strong>Company:</strong> {customerData.companyName}</div>
                      <div><strong>Industry:</strong> {customerData.industry}</div>
                      <div><strong>Size:</strong> {customerData.companySize}</div>
                      <div><strong>Contact:</strong> {customerData.contactName}</div>
                      <div><strong>Email:</strong> {customerData.contactEmail}</div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Security Requirements</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div><strong>Compliance:</strong> {customerData.complianceFrameworks.join(', ') || 'None selected'}</div>
                      <div><strong>Concerns:</strong> {customerData.securityConcerns.join(', ') || 'None selected'}</div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Service Configuration</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div><strong>Services:</strong> {customerData.selectedServices.join(', ') || 'None selected'}</div>
                      <div><strong>Deployment:</strong> {customerData.deploymentPreference}</div>
                      <div><strong>Support:</strong> {customerData.supportLevel}</div>
                      <div><strong>Go-Live:</strong> {customerData.expectedGoLiveDate}</div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Next Steps</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ul className="space-y-1 text-sm">
                        <li>• Account provisioning will begin within 24 hours</li>
                        <li>• You'll receive login credentials via email</li>
                        <li>• Initial configuration call will be scheduled</li>
                        <li>• Training materials will be provided</li>
                      </ul>
                    </CardContent>
                  </Card>
                </div>

                <div className="mt-4">
                  <Button 
                    variant="outline" 
                    onClick={() => handleManagerClick('review')}
                    className="w-full"
                  >
                    Open Review & Submit Manager
                  </Button>
                </div>
              </div>
            )}
          </OnboardingStep>
        ))}
      </div>

      <div className="flex justify-between pt-6">
        <Button
          variant="outline"
          onClick={prevStep}
          disabled={currentStep === 0}
          className="flex items-center space-x-2"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Previous</span>
        </Button>

        {currentStep < steps.length - 1 ? (
          <Button
            onClick={nextStep}
            className="flex items-center space-x-2"
          >
            <span>Next</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            onClick={handleSubmit}
            className="flex items-center space-x-2"
          >
            <CheckCircle className="h-4 w-4" />
            <span>Complete Onboarding</span>
          </Button>
        )}
      </div>
    </div>
  );
}