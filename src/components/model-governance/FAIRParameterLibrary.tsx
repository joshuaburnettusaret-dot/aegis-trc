import React, { useState, useEffect } from 'react';
import { ModelGovernanceService, FAIRParameter } from '../../services/ModelGovernanceService';

interface FAIRParameterLibraryProps {
  onParameterSelect?: (parameter: FAIRParameter) => void;
}

export const FAIRParameterLibrary: React.FC<FAIRParameterLibraryProps> = ({ onParameterSelect }) => {
  const [parameters, setParameters] = useState<FAIRParameter[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newParameter, setNewParameter] = useState<Partial<FAIRParameter>>({
    name: '',
    category: 'threat_event_frequency',
    distribution: 'normal',
    parameters: {},
    description: '',
    source: '',
    confidence_level: 0.8,
  });

  const modelGovernance = new ModelGovernanceService();

  useEffect(() => {
    loadParameters();
  }, [selectedCategory]);

  const loadParameters = async () => {
    try {
      setLoading(true);
      const params = selectedCategory === 'all' 
        ? await modelGovernance.getFAIRParameters()
        : await modelGovernance.getFAIRParameters(selectedCategory);
      setParameters(params);
    } catch (error) {
      console.error('Failed to load FAIR parameters:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateParameter = async () => {
    try {
      const created = await modelGovernance.createFAIRParameter(newParameter as any);
      setParameters([...parameters, created]);
      setShowCreateForm(false);
      setNewParameter({
        name: '',
        category: 'threat_event_frequency',
        distribution: 'normal',
        parameters: {},
        description: '',
        source: '',
        confidence_level: 0.8,
      });
    } catch (error) {
      console.error('Failed to create FAIR parameter:', error);
    }
  };

  const categories = [
    { value: 'all', label: 'All Categories' },
    { value: 'threat_event_frequency', label: 'Threat Event Frequency' },
    { value: 'vulnerability', label: 'Vulnerability' },
    { value: 'loss_magnitude', label: 'Loss Magnitude' },
    { value: 'control_strength', label: 'Control Strength' },
  ];

  const distributions = [
    { value: 'normal', label: 'Normal' },
    { value: 'lognormal', label: 'Log-Normal' },
    { value: 'beta', label: 'Beta' },
    { value: 'triangular', label: 'Triangular' },
    { value: 'uniform', label: 'Uniform' },
  ];

  return (
    <div className="bg-white rounded-lg shadow-sm border p-6">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-xl font-semibold text-gray-900">FAIR Parameter Library</h2>
        <button
          onClick={() => setShowCreateForm(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition-colors"
        >
          Add Parameter
        </button>
      </div>

      {/* Category Filter */}
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-700 mb-2">Category</label>
        <select
          value={selectedCategory}
          onChange={(e: { target: { value: any; }; }) => setSelectedCategory(e.target.value)}
          className="border border-gray-300 rounded-md px-3 py-2 w-64"
        >
          {categories.map((cat) => (
            <option key={cat.value} value={cat.value}>
              {cat.label}
            </option>
          ))}
        </select>
      </div>

      {/* Create Parameter Form */}
      {showCreateForm && (
        <div className="mb-6 p-4 border border-gray-200 rounded-lg bg-gray-50">
          <h3 className="text-lg font-medium mb-4">Create New FAIR Parameter</h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
              <input
                type="text"
                value={newParameter.name}
                onChange={(e) => setNewParameter({ ...newParameter, name: e.target.value })}
                className="w-full border border-gray-300 rounded-md px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
              <select
                value={newParameter.category}
                onChange={(e) => setNewParameter({ ...newParameter, category: e.target.value as any })}
                className="w-full border border-gray-300 rounded-md px-3 py-2"
              >
                {categories.slice(1).map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Distribution</label>
              <select
                value={newParameter.distribution}
                onChange={(e) => setNewParameter({ ...newParameter, distribution: e.target.value as any })}
                className="w-full border border-gray-300 rounded-md px-3 py-2"
              >
                {distributions.map((dist) => (
                  <option key={dist.value} value={dist.value}>
                    {dist.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Confidence Level</label>
              <input
                type="number"
                min="0"
                max="1"
                step="0.01"
                value={newParameter.confidence_level}
                onChange={(e) => setNewParameter({ ...newParameter, confidence_level: parseFloat(e.target.value) })}
                className="w-full border border-gray-300 rounded-md px-3 py-2"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
              <textarea
                value={newParameter.description}
                onChange={(e) => setNewParameter({ ...newParameter, description: e.target.value })}
                className="w-full border border-gray-300 rounded-md px-3 py-2 h-20"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Source</label>
              <input
                type="text"
                value={newParameter.source}
                onChange={(e) => setNewParameter({ ...newParameter, source: e.target.value })}
                className="w-full border border-gray-300 rounded-md px-3 py-2"
              />
            </div>
          </div>
          <div className="flex justify-end mt-4 space-x-2">
            <button
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              onClick={handleCreateParameter}
              className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
            >
              Create Parameter
            </button>
          </div>
        </div>
      )}

      {/* Parameters List */}
      {loading ? (
        <div className="text-center py-8">Loading parameters...</div>
      ) : (
        <div className="space-y-4">
          {parameters.map((param) => (
            <div
              key={param.id}
              className="border border-gray-200 rounded-lg p-4 hover:bg-gray-50 cursor-pointer"
              onClick={() => onParameterSelect?.(param)}
            >
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="font-medium text-gray-900">{param.name}</h3>
                  <p className="text-sm text-gray-600 mt-1">{param.description}</p>
                  <div className="flex items-center space-x-4 mt-2 text-xs text-gray-500">
                    <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded">
                      {param.category.replace('_', ' ').toUpperCase()}
                    </span>
                    <span>Distribution: {param.distribution}</span>
                    <span>Confidence: {(param.confidence_level * 100).toFixed(0)}%</span>
                    <span>Version: {param.version}</span>
                  </div>
                </div>
                <div className="text-right text-xs text-gray-500">
                  <div>Source: {param.source}</div>
                  <div>Updated: {new Date(param.last_updated).toLocaleDateString()}</div>
                </div>
              </div>
            </div>
          ))}
          {parameters.length === 0 && (
            <div className="text-center py-8 text-gray-500">
              No parameters found for the selected category.
            </div>
          )}
        </div>
      )}
    </div>
  );
};