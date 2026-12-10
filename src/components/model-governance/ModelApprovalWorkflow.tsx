import React, { useState, useEffect } from 'react';
import { ModelGovernanceService, ModelCard } from '../../services/ModelGovernanceService';

export const ModelApprovalWorkflow: React.FC = () => {
  const [pendingModels, setPendingModels] = useState<ModelCard[]>([]);
  const [selectedModel, setSelectedModel] = useState<ModelCard | null>(null);
  const [approval, setApproval] = useState({
    action: 'approve' as 'approve' | 'reject' | 'request_changes',
    notes: '',
    checklist: {
      performance_validated: false,
      documentation_complete: false,
      security_reviewed: false,
      compliance_verified: false,
      testing_complete: false,
    },
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const modelGovernance = new ModelGovernanceService();

  useEffect(() => {
    loadPendingApprovals();
  }, []);

  const loadPendingApprovals = async () => {
    try {
      setLoading(true);
      const models = await modelGovernance.getPendingApprovals();
      setPendingModels(models);
    } catch (error) {
      console.error('Failed to load pending approvals:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleApproval = async () => {
    if (!selectedModel) return;

    try {
      setSubmitting(true);
      const approvalData = {
        model_id: selectedModel.id!,
        approver_id: 'current-user-id', // This would come from auth context
        action: approval.action,
        notes: approval.notes,
        checklist: approval.checklist,
      };

      await modelGovernance.approveModel(approvalData);
      
      // Remove from pending list and reset form
      setPendingModels(pendingModels.filter(m => m.id !== selectedModel.id));
      setSelectedModel(null);
      setApproval({
        action: 'approve',
        notes: '',
        checklist: {
          performance_validated: false,
          documentation_complete: false,
          security_reviewed: false,
          compliance_verified: false,
          testing_complete: false,
        },
      });
    } catch (error) {
      console.error('Failed to process approval:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const updateChecklist = (key: keyof typeof approval.checklist, value: boolean) => {
    setApproval({
      ...approval,
      checklist: {
        ...approval.checklist,
        [key]: value,
      },
    });
  };

  const allChecklistItemsComplete = approval.checklist && 
    Object.values(approval.checklist).every(Boolean);

  const checklistItems = [
    { key: 'performance_validated', label: 'Performance metrics validated and meet requirements' },
    { key: 'documentation_complete', label: 'Model documentation is complete and accurate' },
    { key: 'security_reviewed', label: 'Security review completed and approved' },
    { key: 'compliance_verified', label: 'Compliance requirements verified' },
    { key: 'testing_complete', label: 'All testing phases completed successfully' },
  ];

  if (loading) {
    return <div className="text-center py-8">Loading pending approvals...</div>;
  }

  return (
    <div className="bg-white rounded-lg shadow-sm border p-6">
      <h2 className="text-xl font-semibold text-gray-900 mb-6">Model Approval Workflow</h2>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pending Models List */}
        <div>
          <h3 className="text-lg font-medium text-gray-900 mb-4">
            Pending Approvals ({pendingModels.length})
          </h3>
          
          {pendingModels.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              No models pending approval.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingModels.map((model) => (
                <div
                  key={model.id}
                  className={`border rounded-lg p-4 cursor-pointer transition-colors ${
                    selectedModel?.id === model.id
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 hover:bg-gray-50'
                  }`}
                  onClick={() => setSelectedModel(model)}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-medium text-gray-900">{model.model_name}</h4>
                      <p className="text-sm text-gray-600">Version: {model.version}</p>
                      <p className="text-sm text-gray-600">Owner: {model.owner}</p>
                      <p className="text-sm text-gray-600">Type: {model.model_type.replace('_', ' ')}</p>
                    </div>
                    <div className="text-right">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${
                        model.status === 'testing' ? 'bg-yellow-100 text-yellow-800' :
                        model.status === 'staging' ? 'bg-blue-100 text-blue-800' :
                        'bg-gray-100 text-gray-800'
                      }`}>
                        {model.status.toUpperCase()}
                      </span>
                      <p className="text-xs text-gray-500 mt-1">
                        {new Date(model.updated_at!).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Approval Form */}
        <div>
          {selectedModel ? (
            <div>
              <h3 className="text-lg font-medium text-gray-900 mb-4">
                Review: {selectedModel.model_name}
              </h3>

              {/* Model Details */}
              <div className="bg-gray-50 rounded-lg p-4 mb-6">
                <h4 className="font-medium text-gray-900 mb-2">Model Details</h4>
                <div className="text-sm space-y-1">
                  <p><strong>Description:</strong> {selectedModel.description}</p>
                  <p><strong>Version:</strong> {selectedModel.version}</p>
                  <p><strong>Type:</strong> {selectedModel.model_type.replace('_', ' ')}</p>
                  <p><strong>Owner:</strong> {selectedModel.owner}</p>
                  <p><strong>Status:</strong> {selectedModel.status}</p>
                </div>
              </div>

              {/* Performance Metrics */}
              {selectedModel.performance_metrics && (
                <div className="bg-gray-50 rounded-lg p-4 mb-6">
                  <h4 className="font-medium text-gray-900 mb-2">Performance Metrics</h4>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    {selectedModel.performance_metrics.accuracy && (
                      <p>Accuracy: {(selectedModel.performance_metrics.accuracy * 100).toFixed(2)}%</p>
                    )}
                    {selectedModel.performance_metrics.precision && (
                      <p>Precision: {(selectedModel.performance_metrics.precision * 100).toFixed(2)}%</p>
                    )}
                    {selectedModel.performance_metrics.recall && (
                      <p>Recall: {(selectedModel.performance_metrics.recall * 100).toFixed(2)}%</p>
                    )}
                    {selectedModel.performance_metrics.f1_score && (
                      <p>F1 Score: {selectedModel.performance_metrics.f1_score.toFixed(3)}</p>
                    )}
                    {selectedModel.performance_metrics.monte_carlo_iterations && (
                      <p>MC Iterations: {selectedModel.performance_metrics.monte_carlo_iterations.toLocaleString()}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Approval Checklist */}
              <div className="mb-6">
                <h4 className="font-medium text-gray-900 mb-3">Approval Checklist</h4>
                <div className="space-y-3">
                  {checklistItems.map((item) => (
                    <label key={item.key} className="flex items-start space-x-3">
                      <input
                        type="checkbox"
                        checked={approval.checklist[item.key as keyof typeof approval.checklist] || false}
                        onChange={(e) => updateChecklist(item.key as keyof typeof approval.checklist, e.target.checked)}
                        className="mt-1 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                      />
                      <span className="text-sm text-gray-700">{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Action Selection */}
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">Action</label>
                <select
                  value={approval.action}
                  onChange={(e) => setApproval({ ...approval, action: e.target.value as typeof approval.action })}
                  className="w-full border border-gray-300 rounded-md px-3 py-2"
                >
                  <option value="approve">Approve</option>
                  <option value="reject">Reject</option>
                  <option value="request_changes">Request Changes</option>
                </select>
              </div>

              {/* Notes */}
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Notes {approval.action !== 'approve' && <span className="text-red-500">*</span>}
                </label>
                <textarea
                  value={approval.notes}
                  onChange={(e) => setApproval({ ...approval, notes: e.target.value })}
                  placeholder="Provide detailed feedback and reasoning for your decision..."
                  className="w-full border border-gray-300 rounded-md px-3 py-2 h-24"
                  required={approval.action !== 'approve'}
                />
              </div>

              {/* Submit Button */}
              <button
                onClick={handleApproval}
                disabled={
                  submitting ||
                  (approval.action === 'approve' && !allChecklistItemsComplete) ||
                  (approval.action !== 'approve' && !approval.notes?.trim())
                }
                className={`w-full px-4 py-2 rounded-md font-medium transition-colors ${
                  approval.action === 'approve'
                    ? 'bg-green-600 hover:bg-green-700 text-white'
                    : approval.action === 'reject'
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-yellow-600 hover:bg-yellow-700 text-white'
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {submitting ? 'Processing...' : 
                 approval.action === 'approve' ? 'Approve Model' :
                 approval.action === 'reject' ? 'Reject Model' :
                 'Request Changes'}
              </button>

              {approval.action === 'approve' && !allChecklistItemsComplete && (
                <p className="text-sm text-red-600 mt-2">
                  All checklist items must be completed before approval.
                </p>
              )}
            </div>
          ) : (
            <div className="text-center py-8 text-gray-500">
              Select a model from the list to begin the approval process.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};