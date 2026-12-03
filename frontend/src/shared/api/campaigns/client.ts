import { httpClient } from '@/shared/auth/authClient';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import type { HttpClient } from '../httpClient';
import type { AgentSettingDto, UpdateAgentSettingInputDto, AgentCatalogEntryDto, AgentCostDto } from './agentTypes';
import type { FindingFeedbackDto, RecordFindingFeedbackInputDto, BusinessInvariantDto, MissedBugReportDto, ReportMissedBugInputDto } from './feedbackTypes';
import type { CampaignDto, CampaignDetailDto, CampaignListFilterDto, CampaignToolCallDto } from './campaignTypes';
import type { PlaybookVersionDto, PlaybookCatalogEntryDto, ActivationSubjectKindDto, ActivationStatusDto, ActivationRequestDto, SuppressionStatusDto, SuppressionRuleDto, RulesOfEngagementDto } from './governanceTypes';
import type { SkillVersionStatus, SkillVersionDto } from './skillTypes';
import type { VexStatementDto } from './vexTypes';

export const enc = encodeURIComponent;

export function vexQuery(filter: { targetId?: string; advisoryId?: string }): string {
  const params = new URLSearchParams();
  if (filter.targetId) params.set('targetId', filter.targetId);
  if (filter.advisoryId) params.set('advisoryId', filter.advisoryId);
  const q = params.toString();
  return q ? `?${q}` : '';
}

export function createCampaignsApi(client: HttpClient) {
  return {
    recordFeedback: (incidentId: string, input: RecordFindingFeedbackInputDto) =>
      client.post<FindingFeedbackDto>(`/security/incidents/${enc(incidentId)}/feedback`, input),
    listFeedback: (incidentId: string) =>
      client.get<{ feedback: FindingFeedbackDto[] }>(`/security/incidents/${enc(incidentId)}/feedback`),

    listInvariants: (targetId: string) =>
      client.get<{ invariants: BusinessInvariantDto[] }>(`/security/targets/${enc(targetId)}/invariants`),
    declareInvariant: (targetId: string, statement: string) =>
      client.post<BusinessInvariantDto>(`/security/targets/${enc(targetId)}/invariants`, { statement }),
    deleteInvariant: (invariantId: string) =>
      client.delete<void>(`/security/invariants/${enc(invariantId)}`),

    listCampaigns: (targetId: string) =>
      client.get<{ campaigns: CampaignDto[] }>(`/security/targets/${enc(targetId)}/campaigns`),
    listAllCampaigns: (filter: CampaignListFilterDto = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filter)) if (value !== undefined) params.set(key, String(value));
      const q = params.toString();
      return client.get<{ campaigns: CampaignDto[] }>(`/security/campaigns${q ? `?${q}` : ''}`);
    },
    getCampaign: (campaignId: string) =>
      client.get<CampaignDetailDto>(`/security/campaigns/${enc(campaignId)}`),
    addHint: (campaignId: string, text: string) =>
      client.post<{ entryId: string }>(`/security/campaigns/${enc(campaignId)}/hints`, { text }),
    steerCampaign: (campaignId: string, action: 'pause' | 'resume' | 'stop') =>
      client.post<CampaignDto>(`/security/campaigns/${enc(campaignId)}/${action}`, {}),
    stopAgent: (campaignId: string, agent: string) =>
      client.post<CampaignDto>(`/security/campaigns/${enc(campaignId)}/agents/${enc(agent)}/stop`, {}),
    listToolCalls: (campaignId: string, runId: string) =>
      client.get<{ toolCalls: CampaignToolCallDto[] }>(`/security/campaigns/${enc(campaignId)}/runs/${enc(runId)}/tool-calls`),
    agentCosts: () => client.get<{ agentCosts: AgentCostDto[] }>('/security/agent-costs'),

    listAgents: () => client.get<{ agents: AgentCatalogEntryDto[] }>(API_ENDPOINTS.security.agents),
    listAgentSettings: () => client.get<{ settings: AgentSettingDto[] }>(API_ENDPOINTS.security.agentSettings),
    updateAgentSetting: (input: UpdateAgentSettingInputDto) =>
      client.put<AgentSettingDto>(API_ENDPOINTS.security.agentSettings, input),
    listPlaybooks: () => client.get<{ playbooks: PlaybookCatalogEntryDto[] }>('/security/playbooks'),
    proposePlaybookVersion: (playbookId: string, input: { markdown: string; rationale: string }) =>
      client.post<{ version: PlaybookVersionDto; activationRequest: ActivationRequestDto }>(`/security/playbooks/${enc(playbookId)}/versions`, input),

    listActivationRequests: (filter: { subjectKind?: ActivationSubjectKindDto; status?: ActivationStatusDto } = {}) => {
      const params = new URLSearchParams();
      if (filter.subjectKind) params.set('subjectKind', filter.subjectKind);
      if (filter.status) params.set('status', filter.status);
      const q = params.toString();
      return client.get<{ activationRequests: ActivationRequestDto[] }>(`/security/activation-requests${q ? `?${q}` : ''}`);
    },
    decideActivation: (id: string, decision: 'approved' | 'rejected', note?: string) =>
      client.post<ActivationRequestDto>(`/security/activation-requests/${enc(id)}/decide`, note ? { decision, note } : { decision }),

    listSuppressionRules: (filter: { targetId?: string; status?: SuppressionStatusDto } = {}) => {
      const params = new URLSearchParams();
      if (filter.targetId) params.set('targetId', filter.targetId);
      if (filter.status) params.set('status', filter.status);
      const q = params.toString();
      return client.get<{ suppressionRules: SuppressionRuleDto[] }>(`/security/suppression-rules${q ? `?${q}` : ''}`);
    },
    revokeSuppressionRule: (id: string) => client.post<SuppressionRuleDto>(`/security/suppression-rules/${enc(id)}/revoke`, {}),

    getRulesOfEngagement: (targetId: string) =>
      client.get<{ targetId: string; rules: RulesOfEngagementDto; updatedAt: string | null }>(`/security/targets/${enc(targetId)}/rules-of-engagement`),
    putRulesOfEngagement: (targetId: string, rules: RulesOfEngagementDto) =>
      client.put<{ targetId: string; rules: RulesOfEngagementDto; updatedAt: string | null }>(`/security/targets/${enc(targetId)}/rules-of-engagement`, rules),

    listSkillVersions: (status?: SkillVersionStatus) =>
      client.get<{ skillVersions: SkillVersionDto[] }>(`/security/skill-versions${status ? `?status=${status}` : ''}`),
    approveSkillVersion: (id: string) =>
      client.post<SkillVersionDto>(`/security/skill-versions/${enc(id)}/approve`, {}),
    rejectSkillVersion: (id: string) =>
      client.post<SkillVersionDto>(`/security/skill-versions/${enc(id)}/reject`, {}),
    startSkillRegression: (id: string) =>
      client.post<SkillVersionDto>(`/security/skill-versions/${enc(id)}/regression`, {}),

    listMissedBugs: (targetId: string) =>
      client.get<{ missedBugs: MissedBugReportDto[] }>(`/security/targets/${enc(targetId)}/missed-bugs`),
    reportMissedBug: (targetId: string, input: ReportMissedBugInputDto) =>
      client.post<MissedBugReportDto>(`/security/targets/${enc(targetId)}/missed-bugs`, input),

    listVex: (filter: { targetId?: string; advisoryId?: string } = {}) =>
      client.get<{ statements: VexStatementDto[] }>(`/security/vex${vexQuery(filter)}`),
    reviewVex: (id: string, note?: string) =>
      client.post<VexStatementDto>(`/security/vex/${enc(id)}/review`, note ? { note } : {}),
    exportOpenVex: (filter: { targetId?: string; advisoryId?: string } = {}) =>
      client.get<Record<string, unknown>>(`/security/vex/export${vexQuery(filter)}`),
  };
}

export const campaignsApi = createCampaignsApi(httpClient);
