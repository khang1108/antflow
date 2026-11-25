import { describe, expect, it } from 'vitest';
import {
  getIncidentDepartmentOptions,
  getIncidentReplyDraft,
  updateIncidentReplyDraft,
  type IncidentReplyDraft,
} from './coordinationDrafts';

describe('FleetGraphPage — per-incident negotiation draft isolation', () => {
  const incA = {
    id: 'finc-aaa',
    affectedDepartments: ['dept:finledger-pay', 'dept:superapp-mini-gateway'],
  };
  const incB = {
    id: 'finc-bbb',
    affectedDepartments: ['dept:docflow-vault-py'],
  };
  const incEmpty = {
    id: 'finc-empty',
    affectedDepartments: [],
  };

  it('defaults fromDepartmentId to first affected department or fleet-command', () => {
    const drafts: Record<string, IncidentReplyDraft> = {};
    expect(getIncidentReplyDraft(drafts, incA)).toEqual({
      fromDepartmentId: 'dept:finledger-pay',
      replyKind: 'agreed',
      replyBody: '',
      replyBusy: false,
    });
    expect(getIncidentReplyDraft(drafts, incEmpty).fromDepartmentId).toBe('fleet-command');
  });

  it('builds deduplicated department selector options starting with fleet-command', () => {
    expect(getIncidentDepartmentOptions(incA)).toEqual([
      'fleet-command',
      'dept:finledger-pay',
      'dept:superapp-mini-gateway',
    ]);
    expect(
      getIncidentDepartmentOptions({
        affectedDepartments: ['fleet-command', 'dept:finledger-pay'],
      }),
    ).toEqual(['fleet-command', 'dept:finledger-pay']);
  });

  it('isolates replyBody, replyKind, replyBusy, and fromDepartmentId per incident.id', () => {
    let drafts: Record<string, IncidentReplyDraft> = {};
    drafts = updateIncidentReplyDraft(drafts, incA, {
      fromDepartmentId: 'dept:superapp-mini-gateway',
      replyKind: 'counter',
      replyBody: 'Need dual-read migration window first',
      replyBusy: true,
    });

    expect(getIncidentReplyDraft(drafts, incA)).toEqual({
      fromDepartmentId: 'dept:superapp-mini-gateway',
      replyKind: 'counter',
      replyBody: 'Need dual-read migration window first',
      replyBusy: true,
    });

    // Incident B must remain completely untouched
    expect(getIncidentReplyDraft(drafts, incB)).toEqual({
      fromDepartmentId: 'dept:docflow-vault-py',
      replyKind: 'agreed',
      replyBody: '',
      replyBusy: false,
    });
  });
});
