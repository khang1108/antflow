import { z } from 'zod';

const rateSchema = z.object({ numerator: z.number().int().nonnegative(), denominator: z.number().int().positive().nullable(), wilson95: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional() }).refine((rate) => rate.denominator === null || rate.numerator <= rate.denominator, 'Numerator exceeds denominator').refine((rate) => !rate.wilson95 || rate.wilson95[0] <= rate.wilson95[1], 'Invalid interval');
const label = z.string().min(1).max(200);
const advisoryState = z.enum(['not_present', 'present_not_reachable', 'reachable_not_triggerable', 'exploitable']);
export const benchmarkReportSchema = z.object({
  id: label, mode: z.enum(['demo', 'recorded']), suiteId: label, answerKeyHash: label.nullable(),
  commit: label.nullable(), model: label.nullable(), budget: label.nullable(), split: z.enum(['dev', 'test', 'unknown']),
  runs: z.number().int().nonnegative().nullable(), providers: z.array(label).max(10), providerConditions: z.string().max(2000).nullable(),
  costUsd: z.number().nonnegative().nullable(), durationMs: z.number().nonnegative().nullable(), limitation: z.string().max(3000),
  discovery: z.array(z.object({ target: label, tier: z.enum(['T1', 'T2', 'T3']), recall: rateSchema, precision: rateSchema })).max(200),
  advisory: z.object({ confusion: z.array(z.object({ actual: advisoryState, predicted: advisoryState, count: z.number().int().nonnegative() })).max(16), missedExploitable: rateSchema }).refine((value) => new Set(value.confusion.map((cell) => `${cell.actual}:${cell.predicted}`)).size === value.confusion.length, 'Duplicate confusion cell').nullable(),
  oracle: z.array(z.object({ variant: z.enum(['naive', 'v1', 'v2', 'ablation']), falseConfirmation: rateSchema })).max(20),
  fix: z.object({ verified: rateSchema, heldoutBypass: rateSchema, functionalPreservation: rateSchema }).nullable(),
  feedback: z.object({ beforeFp: rateSchema, afterFp: rateSchema, recallPreserved: z.enum(['yes', 'no', 'unknown']), comparable: z.boolean(), conditions: z.string().max(2000) }).nullable(),
});
export type BenchmarkReport = z.infer<typeof benchmarkReportSchema>;
export type BenchmarkRate = z.infer<typeof rateSchema>;
export function parseBenchmarkReport(input: unknown): { report: BenchmarkReport | null; error: string } {
  const parsed = benchmarkReportSchema.safeParse(input);
  return parsed.success ? { report: parsed.data, error: '' } : { report: null, error: 'Report validation failed. No partial/guessed results are displayed.' };
}
export function benchmarkProtocolLimitations(report: BenchmarkReport): string[] {
  return [
    ...(report.mode === 'demo' ? ['Demo report is not official evaluation evidence.'] : []),
    ...(report.runs === null || report.runs < 3 ? ['Protocol requires at least three runs; condition not supplied/met.'] : []),
    ...(new Set(report.providers).size < 2 ? ['Protocol requires at least two providers; condition not supplied/met.'] : []),
    ...(!report.answerKeyHash || !report.commit || !report.model || !report.budget ? ['Answer-key hash/commit/model/budget provenance incomplete.'] : []),
    ...(report.split === 'unknown' ? ['Development/test split unknown.'] : []),
    ...(!report.providerConditions ? ['Provider comparison conditions unavailable.'] : []),
    ...(report.costUsd === null || report.durationMs === null ? ['Cost/time measurements incomplete; no efficiency claim.'] : []),
  ];
}
export function formatBenchmarkRate(rate: BenchmarkRate | undefined): string {
  return !rate || rate.denominator === null ? 'Unknown denominator — rate unavailable' : `${rate.numerator}/${rate.denominator} (${(100 * rate.numerator / rate.denominator).toFixed(1)}%)`;
}
