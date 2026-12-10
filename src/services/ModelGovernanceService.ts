import { z } from 'zod';

// FAIR (Factor Analysis of Information Risk) Parameter Schema
export const FAIRParameterSchema = z.object({
  id: z.string().guid(),
  name: z.string().min(1),
  category: z.enum(['threat_event_frequency', 'vulnerability', 'loss_magnitude', 'control_strength']),
  distribution: z.enum(['normal', 'lognormal', 'beta', 'triangular', 'uniform']),
  parameters: z.record(z.string(), z.number()),
  description: z.string(),
  source: z.string(),
  confidence_level: z.number().min(0).max(1),
  last_updated: z.string().datetime(),
  version: z.string(),
  tags: z.array(z.string()).optional(),
});

export const ModelCardSchema = z.object({
  id: z.string().guid(),
  model_name: z.string().min(1),
  version: z.string(),
  description: z.string(),
  model_type: z.enum(['risk_assessment', 'threat_detection', 'compliance_scoring', 'vulnerability_assessment']),
  owner: z.string(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  status: z.enum(['development', 'testing', 'staging', 'production', 'deprecated']),
  performance_metrics: z.object({
    accuracy: z.number().optional(),
    precision: z.number().optional(),
    recall: z.number().optional(),
    f1_score: z.number().optional(),
    auc_roc: z.number().optional(),
    monte_carlo_iterations: z.number().optional(),
    convergence_criteria: z.number().optional(),
  }),
  validation_results: z.object({
    backtesting_results: z.array(z.object({
      test_date: z.string().datetime(),
      metric: z.string(),
      value: z.number(),
      threshold: z.number(),
      passed: z.boolean(),
    })),
    stress_testing: z.array(z.object({
      scenario: z.string(),
      result: z.number(),
      expected_range: z.object({
        min: z.number(),
        max: z.number(),
      }),
      passed: z.boolean(),
    })),
  }),
  dependencies: z.array(z.string()),
  fair_parameters: z.array(z.string().guid()),
  approval_status: z.enum(['pending', 'approved', 'rejected']),
  approver: z.string().optional(),
  approval_date: z.string().datetime().optional(),
  approval_notes: z.string().optional(),
});

export const ModelApprovalSchema = z.object({
  model_id: z.string().guid(),
  approver_id: z.string().guid(),
  action: z.enum(['approve', 'reject', 'request_changes']),
  notes: z.string(),
  checklist: z.object({
    performance_validated: z.boolean(),
    documentation_complete: z.boolean(),
    security_reviewed: z.boolean(),
    compliance_verified: z.boolean(),
    testing_complete: z.boolean(),
  }),
});

export type FAIRParameter = z.infer<typeof FAIRParameterSchema>;
export type ModelCard = z.infer<typeof ModelCardSchema>;
export type ModelApproval = z.infer<typeof ModelApprovalSchema>;

export class ModelGovernanceService {
  private baseUrl: string;

  constructor(baseUrl: string = '/api') {
    this.baseUrl = baseUrl;
  }

  // FAIR Parameter Library Management
  async getFAIRParameters(category?: string): Promise<FAIRParameter[]> {
    const url = category 
      ? `${this.baseUrl}/model-governance/fair-parameters?category=${category}`
      : `${this.baseUrl}/model-governance/fair-parameters`;
    
    const response = await fetch(url);
    if (!response.ok) throw new Error('Failed to fetch FAIR parameters');
    return response.json();
  }

  async createFAIRParameter(parameter: Omit<FAIRParameter, 'id' | 'last_updated' | 'version'>): Promise<FAIRParameter> {
    const response = await fetch(`${this.baseUrl}/model-governance/fair-parameters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parameter),
    });
    if (!response.ok) throw new Error('Failed to create FAIR parameter');
    return response.json();
  }

  async updateFAIRParameter(id: string, updates: Partial<FAIRParameter>): Promise<FAIRParameter> {
    const response = await fetch(`${this.baseUrl}/model-governance/fair-parameters/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!response.ok) throw new Error('Failed to update FAIR parameter');
    return response.json();
  }

  // Model Card Management
  async getModelCards(status?: string): Promise<ModelCard[]> {
    const url = status 
      ? `${this.baseUrl}/model-governance/models?status=${status}`
      : `${this.baseUrl}/model-governance/models`;
    
    const response = await fetch(url);
    if (!response.ok) throw new Error('Failed to fetch model cards');
    return response.json();
  }

  async getModelCard(id: string): Promise<ModelCard> {
    const response = await fetch(`${this.baseUrl}/model-governance/models/${id}`);
    if (!response.ok) throw new Error('Failed to fetch model card');
    return response.json();
  }

  async createModelCard(model: Omit<ModelCard, 'id' | 'created_at' | 'updated_at'>): Promise<ModelCard> {
    const response = await fetch(`${this.baseUrl}/model-governance/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(model),
    });
    if (!response.ok) throw new Error('Failed to create model card');
    return response.json();
  }

  async updateModelCard(id: string, updates: Partial<ModelCard>): Promise<ModelCard> {
    const response = await fetch(`${this.baseUrl}/model-governance/models/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!response.ok) throw new Error('Failed to update model card');
    return response.json();
  }

  // Model Versioning
  async getModelVersions(modelId: string): Promise<ModelCard[]> {
    const response = await fetch(`${this.baseUrl}/model-governance/models/${modelId}/versions`);
    if (!response.ok) throw new Error('Failed to fetch model versions');
    return response.json();
  }

  async promoteModel(modelId: string, targetEnvironment: string): Promise<{ success: boolean; message: string }> {
    const response = await fetch(`${this.baseUrl}/model-governance/models/${modelId}/promote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_environment: targetEnvironment }),
    });
    if (!response.ok) throw new Error('Failed to promote model');
    return response.json();
  }

  // Model Approval Workflow
  async submitForApproval(modelId: string): Promise<{ success: boolean; message: string }> {
    const response = await fetch(`${this.baseUrl}/model-governance/models/${modelId}/submit-approval`, {
      method: 'POST',
    });
    if (!response.ok) throw new Error('Failed to submit for approval');
    return response.json();
  }

  async approveModel(approval: ModelApproval): Promise<{ success: boolean; message: string }> {
    const response = await fetch(`${this.baseUrl}/model-governance/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(approval),
    });
    if (!response.ok) throw new Error('Failed to process approval');
    return response.json();
  }

  async getPendingApprovals(): Promise<ModelCard[]> {
    const response = await fetch(`${this.baseUrl}/model-governance/approvals/pending`);
    if (!response.ok) throw new Error('Failed to fetch pending approvals');
    return response.json();
  }

  // Monte Carlo Performance Specifications
  async runMonteCarloValidation(modelId: string, iterations: number = 10000): Promise<{
    convergence_achieved: boolean;
    final_iterations: number;
    confidence_intervals: Record<string, { lower: number; upper: number }>;
    stability_metrics: Record<string, number>;
  }> {
    const response = await fetch(`${this.baseUrl}/model-governance/models/${modelId}/monte-carlo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ iterations }),
    });
    if (!response.ok) throw new Error('Failed to run Monte Carlo validation');
    return response.json();
  }
}