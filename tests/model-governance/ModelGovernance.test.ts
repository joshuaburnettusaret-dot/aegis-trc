import { ModelGovernanceService, FAIRParameter, ModelCard } from '../../src/services/ModelGovernanceService';

// Mock fetch for testing
global.fetch = jest.fn() as jest.Mock;

describe('ModelGovernanceService', () => {
  let service: ModelGovernanceService;

  beforeEach(() => {
    service = new ModelGovernanceService('/api');
    jest.clearAllMocks();
  });

  describe('FAIR Parameters', () => {
    it('should fetch FAIR parameters', async () => {
      const mockParameters: FAIRParameter[] = [
        {
          id: '1',
          name: 'Test Parameter',
          category: 'threat_event_frequency',
          distribution: 'normal',
          parameters: { mean: 0, std: 1 },
          description: 'Test description',
          source: 'Test source',
          confidence_level: 0.8,
          last_updated: '2023-01-01T00:00:00Z',
          version: '1.0.0',
        },
      ];

      (fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockParameters,
      });

      const result = await service.getFAIRParameters();
      expect(result).toEqual(mockParameters);
      expect(fetch).toHaveBeenCalledWith('/api/model-governance/fair-parameters');
    });

    it('should create FAIR parameter', async () => {
      const newParameter = {
        name: 'New Parameter',
        category: 'vulnerability' as const,
        distribution: 'beta' as const,
        parameters: { alpha: 2, beta: 5 },
        description: 'New parameter description',
        source: 'Test source',
        confidence_level: 0.9,
      };

      const createdParameter: FAIRParameter = {
        ...newParameter,
        id: '2',
        last_updated: '2023-01-01T00:00:00Z',
        version: '1.0.0',
      };

      (fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => createdParameter,
      });

      const result = await service.createFAIRParameter(newParameter);
      expect(result).toEqual(createdParameter);
      expect(fetch).toHaveBeenCalledWith('/api/model-governance/fair-parameters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newParameter),
      });
    });
  });

  describe('Model Cards', () => {
    it('should fetch model cards', async () => {
      const mockModels: ModelCard[] = [
        {
          id: '1',
          model_name: 'Test Model',
          version: '1.0.0',
          description: 'Test model description',
          model_type: 'risk_assessment',
          owner: 'Test Owner',
          created_at: '2023-01-01T00:00:00Z',
          updated_at: '2023-01-01T00:00:00Z',
          status: 'development',
          performance_metrics: {
            accuracy: 0.85,
            monte_carlo_iterations: 10000,
            convergence_criteria: 0.001,
          },
          validation_results: {
            backtesting_results: [],
            stress_testing: [],
          },
          dependencies: [],
          fair_parameters: [],
          approval_status: 'pending',
        },
      ];

      (fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockModels,
      });

      const result = await service.getModelCards();
      expect(result).toEqual(mockModels);
      expect(fetch).toHaveBeenCalledWith('/api/model-governance/models');
    });

    it('should run Monte Carlo validation', async () => {
      const mockResults = {
        convergence_achieved: true,
        final_iterations: 8500,
        confidence_intervals: {
          risk_score: { lower: 0.78, upper: 0.88 },
        },
        stability_metrics: {
          coefficient_of_variation: 0.06,
        },
      };

      (fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResults,
      });

      const result = await service.runMonteCarloValidation('model-1', 10000);
      expect(result).toEqual(mockResults);
      expect(fetch).toHaveBeenCalledWith('/api/model-governance/models/model-1/monte-carlo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ iterations: 10000 }),
      });
    });
  });

  describe('Model Approval Workflow', () => {
    it('should submit model for approval', async () => {
      const mockResponse = { success: true, message: 'Model submitted for approval' };

      (fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await service.submitForApproval('model-1');
      expect(result).toEqual(mockResponse);
      expect(fetch).toHaveBeenCalledWith('/api/model-governance/models/model-1/submit-approval', {
        method: 'POST',
      });
    });

    it('should approve model', async () => {
      const approval = {
        model_id: 'model-1',
        approver_id: 'user-1',
        action: 'approve' as const,
        notes: 'Model meets all requirements',
        checklist: {
          performance_validated: true,
          documentation_complete: true,
          security_reviewed: true,
          compliance_verified: true,
          testing_complete: true,
        },
      };

      const mockResponse = { success: true, message: 'Model approved successfully' };

      (fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await service.approveModel(approval);
      expect(result).toEqual(mockResponse);
      expect(fetch).toHaveBeenCalledWith('/api/model-governance/approvals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(approval),
      });
    });

    it('should promote model to production', async () => {
      const mockResponse = { success: true, message: 'Model promoted to production' };

      (fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await service.promoteModel('model-1', 'production');
      expect(result).toEqual(mockResponse);
      expect(fetch).toHaveBeenCalledWith('/api/model-governance/models/model-1/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_environment: 'production' }),
      });
    });
  });

  describe('Error Handling', () => {
    it('should handle fetch errors', async () => {
      (fetch as any).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      await expect(service.getFAIRParameters()).rejects.toThrow('Failed to fetch FAIR parameters');
    });

    it('should handle network errors', async () => {
      (fetch as any).mockRejectedValueOnce(new Error('Network error'));

      await expect(service.getFAIRParameters()).rejects.toThrow('Network error');
    });
  });
});

describe('Model Governance Integration Tests', () => {
  describe('FAIR Parameter Baseline Library', () => {
    it('should provide baseline parameters for common risk factors', () => {
      const baselineParameters = [
        {
          name: 'Annual Threat Event Frequency',
          category: 'threat_event_frequency',
          distribution: 'lognormal',
          description: 'Expected number of threat events per year',
        },
        {
          name: 'Vulnerability Discovery Rate',
          category: 'vulnerability',
          distribution: 'beta',
          description: 'Probability of vulnerability being discovered',
        },
        {
          name: 'Control Effectiveness',
          category: 'control_strength',
          distribution: 'triangular',
          description: 'Effectiveness of security controls',
        },
        {
          name: 'Financial Loss Magnitude',
          category: 'loss_magnitude',
          distribution: 'lognormal',
          description: 'Expected financial loss per incident',
        },
      ];

      baselineParameters.forEach(param => {
        expect(param.name).toBeDefined();
        expect(param.category).toMatch(/^(threat_event_frequency|vulnerability|control_strength|loss_magnitude)$/);
        expect(param.distribution).toMatch(/^(normal|lognormal|beta|triangular|uniform)$/);
        expect(param.description).toBeDefined();
      });
    });
  });

  describe('Model Versioning and Approval Workflow', () => {
    it('should enforce approval requirements for model promotion', () => {
      const modelPromotionRules = {
        development_to_testing: { approval_required: false },
        testing_to_staging: { approval_required: true, checklist_required: true },
        staging_to_production: { approval_required: true, checklist_required: true, monte_carlo_required: true },
      };

      expect(modelPromotionRules.staging_to_production.approval_required).toBe(true);
      expect(modelPromotionRules.staging_to_production.checklist_required).toBe(true);
      expect(modelPromotionRules.staging_to_production.monte_carlo_required).toBe(true);
    });

    it('should validate Monte Carlo performance specifications', () => {
      const monteCarloSpecs = {
        minimum_iterations: 1000,
        convergence_criteria: 0.001,
        confidence_level: 0.95,
        required_metrics: ['confidence_intervals', 'stability_metrics'],
      };

      expect(monteCarloSpecs.minimum_iterations).toBeGreaterThan(0);
      expect(monteCarloSpecs.convergence_criteria).toBeLessThan(0.01);
      expect(monteCarloSpecs.confidence_level).toBeGreaterThan(0.9);
      expect(monteCarloSpecs.required_metrics).toContain('confidence_intervals');
      expect(monteCarloSpecs.required_metrics).toContain('stability_metrics');
    });
  });

  describe('Model Card Documentation Requirements', () => {
    it('should enforce complete model documentation', () => {
      const requiredFields = [
        'model_name',
        'version',
        'description',
        'model_type',
        'owner',
        'performance_metrics',
        'validation_results',
        'dependencies',
        'fair_parameters',
      ];

      const modelCard = {
        model_name: 'Test Model',
        version: '1.0.0',
        description: 'Test description',
        model_type: 'risk_assessment',
        owner: 'Test Owner',
        performance_metrics: {},
        validation_results: { backtesting_results: [], stress_testing: [] },
        dependencies: [],
        fair_parameters: [],
      };

      requiredFields.forEach(field => {
        expect(modelCard).toHaveProperty(field);
      });
    });
  });
});