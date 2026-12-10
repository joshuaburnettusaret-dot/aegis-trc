import React, { useState, useEffect } from 'react';
import { ModelGovernanceService, ModelCard as ModelCardType } from '../../services/ModelGovernanceService';

interface ModelCardProps {
  modelId?: string;
  onSave?: (model: ModelCardType) => void;
  readOnly?: boolean;
}

export const ModelCard: React.FC<ModelCardProps> = ({ modelId, onSave, readOnly = false }) => {
  const [model, setModel] = useState<Partial<ModelCardType>>({
    model_name: '',
    version: '1.0.0',
    description: '',
    model_type: 'risk_assessment',
    owner: '',
    status: 'development',
    performance_metrics: {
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
  });
  const [loading, setLoading] = useState(false);
  const [monteCarloResults, setMonteCarloResults] = useState<any>(null);
  const [runningMonteCarlo, setRunningMonteCarlo] = useState(false);

  const modelGovernance = new ModelGovernanceService();

  useEffect(() => {
    if (modelId) {
      loadModel();
    }
  }, [modelId]);

  const loadModel = async () => {
    if (!modelId) return;
    try {
      setLoading(true);
      const modelData = await modelGovernance.getModelCard(modelId);
      setModel(modelData);
    } catch (error) {
      console.error('Failed to load model:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      setLoading(true);
      let savedModel: ModelCardType;
      if (modelId) {
        savedModel = await modelGovernance.updateModelCard(modelId, model);
      } else {
        savedModel = await modelGovernance.createModelCard(model as any);
      }
      setModel(savedModel);
      onSave?.(savedModel);
    } catch (error) {
      console.error('Failed to save model:', error);
    } finally {
      setLoading(false);
    }
  };

  const runMonteCarloValidation = async () => {
    if (!modelId) return;
    try {
      setRunningMonteCarlo(true);
      const results = await modelGovernance.runMonteCarloValidation(
        modelId, 
        model.performance_metrics?.monte_carlo_iterations || 10000
      );
      setMonteCarloResults(results);
    } catch (error) {
      console.error('Failed to run Monte Carlo validation:', error);
    } finally {
      setRunningMonteCarlo(false);
    }
  };

  const submitForApproval = async () => {
    if (!modelId) return;
    try {
      await modelGovernance.submitForApproval(modelId);
      setModel({ ...model, approval_status: 'pending' });
    } catch (error) {
      console.error('Failed to submit for approval:', error);
    }
  };

  const modelTypes = [
    { value: 'risk_assessment', label: 'Risk Assessment' },
    { value: 'threat_detection', label: 'Threat Detection' },
    { value: 'compliance_scoring', label: 'Compliance Scoring' },
    { value: 'vulnerability_assessment', label: 'Vulnerability Assessment' },
  ];

  const statusOptions = [
    { value: 'development', label: 'Development' },
    { value: 'testing', label: 'Testing' },
    { value: 'staging', label: 'Staging' },
    { value: 'production', label: 'Production' },
    { value: 'deprecated', label: 'Deprecated' },
  ];

  if (loading && modelId) {
    return <div className="text-center py-8">Loading model card...</div>;
  }

  return (
    <div className="bg-white rounded-lg shadow-sm border p-6">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-xl font-semibold text-gray-900">
          {modelId ? 'Model Card' : 'Create Model Card'}
        </h2>
        <div className="flex space-x-2">
          {modelId && model.status === 'testing' && (
            <button
              onClick={runMonteCarloValidation}
              disabled={runningMonteCarlo}
              className="bg-purple-600 text-white px-4 py-2 rounded-md hover:bg-purple-700 disabled:opacity-50"
            >
              {runningMonteCarlo ? 'Running...' : 'Run Monte Carlo'}
            </button>
          )}
          {modelId && model.approval_status === 'pending' && (
            <button
              onClick={submitForApproval}
              className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700"
            >
              Submit for Approval
            </button>
          )}
          {!readOnly && (
            <button
              onClick={handleSave}
              disabled={loading}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? 'Saving...' : 'Save'}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Basic Information */}
        <div className="space-y-4">
          <h3 className="text-lg font-medium text-gray-900">Basic Information</h3>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Model Name</label>
            <input
              type="text"
              value={model.model_name}
              onChange={(e) => setModel({ ...model, model_name: e.target.value })}
              disabled={readOnly}
              className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Version</label>
            <input
              type="text"
              value={model.version}
              onChange={(e) => setModel({ ...model, version: e.target.value })}
              disabled={readOnly}
              className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Model Type</label>
            <select
              value={model.model_type}
              onChange={(e) => setModel({ ...model, model_type: e.target.value as any })}
              disabled={readOnly}
              className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
            >
              {modelTypes.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Owner</label>
            <input
              type="text"
              value={model.owner}
              onChange={(e) => setModel({ ...model, owner: e.target.value })}
              disabled={readOnly}
              className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
            <select
              value={model.status}
              onChange={(e) => setModel({ ...model, status: e.target.value as any })}
              disabled={readOnly}
              className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
            >
              {statusOptions.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
            <textarea
              value={model.description}
              onChange={(e) => setModel({ ...model, description: e.target.value })}
              disabled={readOnly}
              className="w-full border border-gray-300 rounded-md px-3 py-2 h-24 disabled:bg-gray-50"
            />
          </div>
        </div>

        {/* Performance Metrics */}
        <div className="space-y-4">
          <h3 className="text-lg font-medium text-gray-900">Performance Metrics</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Accuracy</label>
              <input
                type="number"
                step="0.001"
                value={model.performance_metrics?.accuracy || ''}
                onChange={(e) => setModel({
                  ...model,
                  performance_metrics: {
                    ...model.performance_metrics,
                    accuracy: parseFloat(e.target.value) || undefined,
                  },
                })}
                disabled={readOnly}
                className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Precision</label>
              <input
                type="number"
                step="0.001"
                value={model.performance_metrics?.precision || ''}
                onChange={(e) => setModel({
                  ...model,
                  performance_metrics: {
                    ...model.performance_metrics,
                    precision: parseFloat(e.target.value) || undefined,
                  },
                })}
                disabled={readOnly}
                className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Recall</label>
              <input
                type="number"
                step="0.001"
                value={model.performance_metrics?.recall || ''}
                onChange={(e) => setModel({
                  ...model,
                  performance_metrics: {
                    ...model.performance_metrics,
                    recall: parseFloat(e.target.value) || undefined,
                  },
                })}
                disabled={readOnly}
                className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">F1 Score</label>
              <input
                type="number"
                step="0.001"
                value={model.performance_metrics?.f1_score || ''}
                onChange={(e) => setModel({
                  ...model,
                  performance_metrics: {
                    ...model.performance_metrics,
                    f1_score: parseFloat(e.target.value) || undefined,
                  },
                })}
                disabled={readOnly}
                className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Monte Carlo Iterations</label>
              <input
                type="number"
                value={model.performance_metrics?.monte_carlo_iterations || 10000}
                onChange={(e) => setModel({
                  ...model,
                  performance_metrics: {
                    ...model.performance_metrics,
                    monte_carlo_iterations: parseInt(e.target.value) || 10000,
                  },
                })}
                disabled={readOnly}
                className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Convergence Criteria</label>
              <input
                type="number"
                step="0.0001"
                value={model.performance_metrics?.convergence_criteria || 0.001}
                onChange={(e) => setModel({
                  ...model,
                  performance_metrics: {
                    ...model.performance_metrics,
                    convergence_criteria: parseFloat(e.target.value) || 0.001,
                  },
                })}
                disabled={readOnly}
                className="w-full border border-gray-300 rounded-md px-3 py-2 disabled:bg-gray-50"
              />
            </div>
          </div>

          {/* Approval Status */}
          <div className="mt-6">
            <h4 className="text-md font-medium text-gray-900 mb-2">Approval Status</h4>
            <div className="flex items-center space-x-4">
              <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                model.approval_status === 'approved' ? 'bg-green-100 text-green-800' :
                model.approval_status === 'rejected' ? 'bg-red-100 text-red-800' :
                'bg-yellow-100 text-yellow-800'
              }`}>
                {model.approval_status?.toUpperCase()}
              </span>
              {model.approver && (
                <span className="text-sm text-gray-600">
                  Approver: {model.approver}
                </span>
              )}
              {model.approval_date && (
                <span className="text-sm text-gray-600">
                  Date: {new Date(model.approval_date).toLocaleDateString()}
                </span>
              )}
            </div>
            {model.approval_notes && (
              <p className="mt-2 text-sm text-gray-600">{model.approval_notes}</p>
            )}
          </div>
        </div>
      </div>

      {/* Monte Carlo Results */}
      {monteCarloResults && (
        <div className="mt-6 p-4 bg-gray-50 rounded-lg">
          <h4 className="text-md font-medium text-gray-900 mb-2">Monte Carlo Validation Results</h4>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm">
                <strong>Convergence:</strong> {monteCarloResults.convergence_achieved ? 'Achieved' : 'Not Achieved'}
              </p>
              <p className="text-sm">
                <strong>Final Iterations:</strong> {monteCarloResults.final_iterations.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-sm font-medium">Confidence Intervals:</p>
              {Object.entries(monteCarloResults.confidence_intervals).map(([key, interval]: [string, any]) => (
                <p key={key} className="text-xs">
                  {key}: [{interval.lower.toFixed(4)}, {interval.upper.toFixed(4)}]
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};