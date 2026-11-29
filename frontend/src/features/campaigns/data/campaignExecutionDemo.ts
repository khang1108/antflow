import type { ExecutionContext } from '../model/campaignModels';

export const DEMO_EXECUTION: ExecutionContext = {
  availableAt: 1,
  revision: 'demo-context-1',
  instance: { id: 'demo-explore-account', kind: 'exploration' },
  services: [{ id: 'demo-account-app', label: 'Sample Account Service', recordedAt: 1, inventorySource: 'graph', endpoints: ['GET /objects/:id'] }],
  graph: {
    level: 'L2', revision: 'demo-cpg-1',
    nodes: [
      { id: 'account-service', serviceId: 'demo-account-app', label: 'Account app', kind: 'service', recordedAt: 1, taskIds: [], candidateIds: [] },
      { id: 'object-route', serviceId: 'demo-account-app', label: 'GET /objects/:id', kind: 'route', recordedAt: 2, taskIds: ['ownership'], candidateIds: ['demo-candidate-object-access'] },
      { id: 'object-handler', serviceId: 'demo-account-app', label: 'Object handler', kind: 'handler', recordedAt: 2, taskIds: ['ownership'], candidateIds: ['demo-candidate-object-access'] },
      { id: 'object-store', serviceId: 'demo-account-app', label: 'Object store', kind: 'storage', recordedAt: 3, taskIds: ['ownership'], candidateIds: ['demo-candidate-object-access'] },
      { id: 'other-service', serviceId: 'not-in-sandbox', label: 'Out-of-sandbox topology node', kind: 'service', recordedAt: 1, taskIds: [], candidateIds: [] },
    ],
    edges: [
      { id: 'route-handler', source: 'object-route', target: 'object-handler', recordedAt: 2 },
      { id: 'handler-store', source: 'object-handler', target: 'object-store', recordedAt: 3 },
      { id: 'external-edge', source: 'object-handler', target: 'other-service', recordedAt: 3 },
    ],
  },
  actions: [
    { id: 'demo-unmapped-query', serviceId: 'demo-account-app', recordedAt: 3, kind: 'graph', summary: 'Recorded graph lookup with no handler mapping supplied.', nodeId: 'unknown-node', taskIds: ['concurrency'], candidateIds: ['demo-candidate-transition'] },
    { id: 'demo-object-read', serviceId: 'demo-account-app', recordedAt: 4, kind: 'http', summary: 'Sample object read observed. HTTP 200 alone is not exploit confirmation.', nodeId: 'object-route', taskIds: ['ownership'], candidateIds: ['demo-candidate-object-access'] },
  ],
};

export const DEMO_INVENTORY_ONLY: ExecutionContext = {
  availableAt: 0,
  revision: 'demo-openapi-1',
  instance: { id: 'demo-explore-notifications', kind: 'exploration' },
  services: [{ id: 'demo-notification-app', label: 'Sample Notification Service', recordedAt: 0, inventorySource: 'openapi', endpoints: ['GET /notifications'] }],
  actions: [],
};
