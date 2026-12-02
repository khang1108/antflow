import { z } from 'zod';
import { ISO_DATETIME_MESSAGE, advisoryEcosystemSchema, vulnClassSchema, advisorySeveritySchema } from './primitives';

export const advisoryDigestSchema = z.object({
  advisoryId: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(120)),
  ecosystem: advisoryEcosystemSchema,
  package: z.string().trim().min(1).max(200),
  affectedRanges: z.array(z.string().trim().min(1).max(200)).min(1),
  fixedVersions: z.array(z.string().trim().min(1).max(100)),
  vulnerableSymbols: z.array(z.string().trim().min(1).max(200)),
  symbolsVerified: z.boolean(),
  vulnClass: vulnClassSchema,
  severity: advisorySeveritySchema,
  cvss: z.number().min(0).max(10).optional(),
  publishedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  summary: z.string().trim().max(2000),
});

export type AdvisoryDigest = z.infer<typeof advisoryDigestSchema>;

export const reachablePathSchema = z.object({
  entrypoint: z.string().trim().min(1),
  guards: z.array(z.string()),
  callSite: z.string().trim().min(1),
  filesInPath: z.array(z.string().trim().min(1)),
});

export type ReachablePath = z.infer<typeof reachablePathSchema>;

export const auditHypothesisSchema = z.object({
  id: z.string().trim().min(1).max(120),
  origin: z.enum(['recon', 'triage', 'campaign']).default('recon'),
  title: z.string().trim().min(1).max(240),
  cweId: z.string().trim().min(1).max(40),
  severity: advisorySeveritySchema,
  attackVector: z.string().trim().min(1).max(2000),
  affectedFiles: z.array(z.string().trim().min(1).max(500)).min(1).max(20),
  entrypoints: z
    .array(
      z.object({
        kind: z.enum(['http_route', 'bridge_handler', 'cli_job', 'ai_tool']),
        methodOrAction: z.string().trim().min(1).max(200),
        location: z.string().trim().min(1).max(500),
      }),
    )
    .max(20)
    .default([]),
  tt77ControlRef: z.string().trim().min(1).max(120).optional(),
});

export type AuditHypothesis = z.infer<typeof auditHypothesisSchema>;

export const exposureReportSchema = z.object({
  incidentId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  /** The advisory package that matched; absent on reports written before multi-package OSV. */
  package: z.string().trim().min(1).max(214).optional(),
  resolvedVersion: z.string().trim().min(1),
  lockfilePath: z.string().trim().min(1),
  reachablePaths: z.array(reachablePathSchema),
  businessFunctions: z.array(z.string().trim().min(1)),
  exposureSince: z
    .string()
    .datetime({ offset: true, message: ISO_DATETIME_MESSAGE })
    .optional(),
});

export type ExposureReport = z.infer<typeof exposureReportSchema>;
