import type { VerificationDto } from '@/shared/api/securityApi';

export interface AuditResultCounts {
  confirmed: number;
  decoysFiltered: number;
  unsupported: number;
}

/** Derives the audit result counts from verification verdicts (single source for all UI). */
export function summarizeAuditVerifications(
  verifications: readonly VerificationDto[],
): AuditResultCounts {
  const count = (verdict: VerificationDto['verdict']) =>
    verifications.filter((v) => v.verdict === verdict).length;
  return {
    confirmed: count('CONFIRMED_EXPLOITABLE'),
    decoysFiltered: count('DISPROVED_FALSE_POSITIVE'),
    unsupported: count('UNSUPPORTED_RUNTIME'),
  };
}

export function formatAuditSummary(counts: AuditResultCounts): string {
  const base = `${counts.confirmed} confirmed · ${counts.decoysFiltered} decoys filtered`;
  return counts.unsupported > 0 ? `${base} · ${counts.unsupported} unsupported runtime` : base;
}
