import { createHttpClient } from './httpClient';

const httpClient = createHttpClient();

const enc = encodeURIComponent;

/**
 * Typed API client for PR #42 (`feature/red-team-v2`) endpoints under `/api/v1/security/*`.
 */
export const redTeamV2Api = {
  // Campaigns & Steering
  listCampaigns(query?: { targetId?: string; status?: string }) {
    const params = new URLSearchParams();
    if (query?.targetId) params.set('targetId', query.targetId);
    if (query?.status) params.set('status', query.status);
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return httpClient.get<{ campaigns: unknown[] }>(`/security/campaigns${suffix}`);
  },
  listTargetCampaigns(targetId: string) {
    return httpClient.get<{ campaigns: unknown[] }>(`/security/targets/${enc(targetId)}/campaigns`);
  },
  getCampaign(id: string) {
    return httpClient.get<unknown>(`/security/campaigns/${enc(id)}`);
  },
  postCampaignHint(id: string, body: { text: string; agent?: string }) {
    return httpClient.post<unknown>(`/security/campaigns/${enc(id)}/hints`, body);
  },
  controlCampaign(id: string, action: 'pause' | 'resume' | 'stop') {
    return httpClient.post<unknown>(`/security/campaigns/${enc(id)}/${action}`, {});
  },
  stopCampaignAgent(id: string, agent: string) {
    return httpClient.post<unknown>(`/security/campaigns/${enc(id)}/agents/${enc(agent)}/stop`, {});
  },

  // VEX
  listVex() {
    return httpClient.get<{ statements: unknown[] }>('/security/vex');
  },
  exportVex() {
    return httpClient.get<unknown>('/security/vex/export');
  },
  reviewVex(id: string, body: { decision: string; reason?: string }) {
    return httpClient.post<unknown>(`/security/vex/${enc(id)}/review`, body);
  },

  // Skill Versions
  listSkillVersions() {
    return httpClient.get<{ skillVersions: unknown[] }>('/security/skill-versions');
  },
  decideSkillVersion(
    id: string,
    decision: 'approve' | 'reject',
    body: { reason?: string; acknowledged?: boolean },
  ) {
    return httpClient.post<unknown>(`/security/skill-versions/${enc(id)}/${decision}`, body);
  },
  runSkillRegression(id: string) {
    return httpClient.post<unknown>(`/security/skill-versions/${enc(id)}/regression`, {});
  },

  // Incident Feedback
  listIncidentFeedback(incidentId: string) {
    return httpClient.get<{ feedback: unknown[] }>(`/security/incidents/${enc(incidentId)}/feedback`);
  },
  submitIncidentFeedback(incidentId: string, body: { verdict: string; note?: string }) {
    return httpClient.post<unknown>(`/security/incidents/${enc(incidentId)}/feedback`, body);
  },

  // Target Governance (RoE, Invariants, Missed Bugs)
  getRulesOfEngagement(targetId: string) {
    return httpClient.get<unknown>(`/security/targets/${enc(targetId)}/rules-of-engagement`);
  },
  putRulesOfEngagement(targetId: string, body: unknown) {
    return httpClient.put<unknown>(`/security/targets/${enc(targetId)}/rules-of-engagement`, body);
  },
  listInvariants(targetId: string) {
    return httpClient.get<{ invariants: unknown[] }>(`/security/targets/${enc(targetId)}/invariants`);
  },
  createInvariant(targetId: string, body: { title: string; expression: string }) {
    return httpClient.post<unknown>(`/security/targets/${enc(targetId)}/invariants`, body);
  },
  deleteInvariant(id: string) {
    return httpClient.delete<unknown>(`/security/invariants/${enc(id)}`);
  },
  listMissedBugs(targetId: string) {
    return httpClient.get<{ missedBugs: unknown[] }>(`/security/targets/${enc(targetId)}/missed-bugs`);
  },
  createMissedBug(targetId: string, body: { title: string; notes?: string }) {
    return httpClient.post<unknown>(`/security/targets/${enc(targetId)}/missed-bugs`, body);
  },

  // Systems, Playbooks, Costs, Activation Requests & Suppressions
  listSystems() {
    return httpClient.get<{ systems: unknown[] }>('/security/systems');
  },
  getSystem(id: string) {
    return httpClient.get<unknown>(`/security/systems/${enc(id)}`);
  },
  putSystemOverrides(body: unknown) {
    return httpClient.put<unknown>('/security/systems/overrides', body);
  },
  listAgentCosts() {
    return httpClient.get<{ agentCosts: unknown[] }>('/security/agent-costs');
  },
  listAgents() {
    return httpClient.get<{ agents: unknown[] }>('/security/agents');
  },
  listPlaybooks() {
    return httpClient.get<{ playbooks: unknown[] }>('/security/playbooks');
  },
  listActivationRequests() {
    return httpClient.get<{ requests: unknown[] }>('/security/activation-requests');
  },
  decideActivationRequest(id: string, body: { decision: 'approved' | 'rejected'; reason?: string }) {
    return httpClient.post<unknown>(`/security/activation-requests/${enc(id)}/decide`, body);
  },
  listSuppressionRules() {
    return httpClient.get<{ rules: unknown[] }>('/security/suppression-rules');
  },
  revokeSuppressionRule(id: string) {
    return httpClient.post<unknown>(`/security/suppression-rules/${enc(id)}/revoke`, {});
  },
};
