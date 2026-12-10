import React, { useState, useEffect } from 'react';
import { ModelGovernanceService, ModelCard } from '../../services/ModelGovernanceService';
import { FAIRParameterLibrary } from './FAIRParameterLibrary';
import { ModelCard as ModelCardComponent } from './ModelCard';
import { ModelApprovalWorkflow } from './ModelApprovalWorkflow';

export const ModelGovernanceDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'overview' | 'models' | 'parameters' | 'approvals'>('overview');
  const [models, setModels] = useState<ModelCard[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [showCreateModel, setShowCreateModel] = useState(false);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    total_models: 0,
    production_models: 0,
    pending_approvals: 0,
    failed_validations: 0,
  });

  const modelGovernance = new ModelGovernanceService();

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      setLoading(true);
      const [allModels, pendingModels] = await Promise.all([
        modelGovernance.getModelCards(),
        modelGovernance.getPendingApprovals(),
      ]);

      setModels(allModels);
      
      setStats({
        total_models: allModels.length,
        production_models: allModels.filter(m => m.status === 'production').length,
        pending_approvals: pendingModels.length,
        failed_validations: allModels.filter(m => 
          m.validation_results?.backtesting_results?.some(r => !r.passed) ||
          m.validation_results?.stress_testing?.some(s => !s.passed)
        ).length,
      });
    } catch (error) {
      console.error('Failed to load dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handlePromoteModel = async (modelId: string, environment: string) => {
    try {
      await modelGovernance.promoteModel(modelId, environment);
      loadDashboardData(); // Refresh data
    } catch (error) {
      console.error('Failed to promote model:', error);
    }
  };

  const tabs = [
    { id: 'overview', label: 'Overview', icon: '📊' },
    { id: 'models', label: 'Model Cards', icon: '📋' },
    { id: 'parameters', label: 'FAIR Parameters', icon: '⚙️' },
    { id: 'approvals', label: 'Approvals', icon: '✅' },
  ];

  const statusColors = {
    development: 'bg-gray-100 text-gray-800',
    testing: 'bg-yellow-100 text-yellow-800',
    staging: 'bg-blue-100 text-blue-800',
    production: 'bg-green-100 text-green-800',
    deprecated: 'bg-red-100 text-red-800',
  };

  const approvalColors = {
    pending: 'bg-yellow-100 text-yellow-800',
    approved: 'bg-green-100 text-green-800',
    rejected: 'bg-red-100 text-red-800',
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900">Model Governance Dashboard</h1>
          <p className="text-gray-600 mt-2">
            Manage quantitative models, FAIR parameters, and approval workflows
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="border-b border-gray-200 mb-8">
          <nav className="-mb-px flex space-x-8">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`py-2 px-1 border-b-2 font-medium text-sm ${
                  activeTab === tab.id
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
              >
                <span className="mr-2">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Tab Content */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Stats Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="bg-white rounded-lg shadow-sm border p-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-blue-100 rounded-md flex items-center justify-center">
                      <span className="text-blue-600 font-semibold">📊</span>
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-500">Total Models</p>
                    <p className="text-2xl font-semibold text-gray-900">{stats.total_models}</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-lg shadow-sm border p-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-green-100 rounded-md flex items-center justify-center">
                      <span className="text-green-600 font-semibold">🚀</span>
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-500">Production Models</p>
                    <p className="text-2xl font-semibold text-gray-900">{stats.production_models}</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-lg shadow-sm border p-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-yellow-100 rounded-md flex items-center justify-center">
                      <span className="text-yellow-600 font-semibold">⏳</span>
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-500">Pending Approvals</p>
                    <p className="text-2xl font-semibold text-gray-900">{stats.pending_approvals}</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-lg shadow-sm border p-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-red-100 rounded-md flex items-center justify-center">
                      <span className="text-red-600 font-semibold">⚠️</span>
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-500">Failed Validations</p>
                    <p className="text-2xl font-semibold text-gray-900">{stats.failed_validations}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Recent Models */}
            <div className="bg-white rounded-lg shadow-sm border p-6">
              <h3 className="text-lg font-medium text-gray-900 mb-4">Recent Models</h3>
              {loading ? (
                <div className="text-center py-4">Loading...</div>
              ) : (
                <div className="space-y-3">
                  {models.slice(0, 5).map((model) => (
                    <div key={model.id} className="flex items-center justify-between p-3 border border-gray-200 rounded-lg">
                      <div>
                        <h4 className="font-medium text-gray-900">{model.model_name}</h4>
                        <p className="text-sm text-gray-600">
                          Version {model.version} • Owner: {model.owner}
                        </p>
                      </div>
                      <div className="flex items-center space-x-2">
                        <span className={`px-2 py-1 rounded text-xs font-medium ${statusColors[model.status]}`}>
                          {model.status.toUpperCase()}
                        </span>
                        <span className={`px-2 py-1 rounded text-xs font-medium ${approvalColors[model.approval_status]}`}>
                          {model.approval_status.toUpperCase()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'models' && (
          <div>
            {selectedModelId || showCreateModel ? (
              <div>
                <button
                  onClick={() => {
                    setSelectedModelId(null);
                    setShowCreateModel(false);
                  }}
                  className="mb-4 text-blue-600 hover:text-blue-700 flex items-center"
                >
                  ← Back to Models List
                </button>
                <ModelCardComponent
                  modelId={selectedModelId || undefined}
                  onSave={(model) => {
                    setSelectedModelId(model.id!);
                    setShowCreateModel(false);
                    loadDashboardData();
                  }}
                />
              </div>
            ) : (
              <div>
                <div className="flex justify-between items-center mb-6">
                  <h3 className="text-lg font-medium text-gray-900">Model Cards</h3>
                  <button
                    onClick={() => setShowCreateModel(true)}
                    className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700"
                  >
                    Create Model Card
                  </button>
                </div>

                {loading ? (
                  <div className="text-center py-8">Loading models...</div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {models.map((model) => (
                      <div
                        key={model.id}
                        className="bg-white rounded-lg shadow-sm border p-6 hover:shadow-md transition-shadow cursor-pointer"
                        onClick={() => setSelectedModelId(model.id!)}
                      >
                        <div className="flex justify-between items-start mb-4">
                          <h4 className="font-medium text-gray-900">{model.model_name}</h4>
                          <span className={`px-2 py-1 rounded text-xs font-medium ${statusColors[model.status]}`}>
                            {model.status.toUpperCase()}
                          </span>
                        </div>
                        
                        <p className="text-sm text-gray-600 mb-3">{model.description}</p>
                        
                        <div className="space-y-2 text-sm">
                          <div className="flex justify-between">
                            <span className="text-gray-500">Version:</span>
                            <span>{model.version}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500">Owner:</span>
                            <span>{model.owner}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500">Type:</span>
                            <span>{model.model_type.replace('_', ' ')}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-gray-500">Approval:</span>
                            <span className={`px-2 py-1 rounded text-xs font-medium ${approvalColors[model.approval_status]}`}>
                              {model.approval_status.toUpperCase()}
                            </span>
                          </div>
                        </div>

                        {model.status === 'staging' && model.approval_status === 'approved' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePromoteModel(model.id!, 'production');
                            }}
                            className="mt-4 w-full bg-green-600 text-white px-3 py-2 rounded-md text-sm hover:bg-green-700"
                          >
                            Promote to Production
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'parameters' && <FAIRParameterLibrary />}

        {activeTab === 'approvals' && <ModelApprovalWorkflow />}
      </div>
    </div>
  );
};