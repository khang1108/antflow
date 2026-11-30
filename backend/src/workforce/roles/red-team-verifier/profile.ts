import type { CoreWorkerProfile } from '../../profile';

export const redTeamVerifierProfile: CoreWorkerProfile = {
  slug: 'red-team-verifier',
  displayName: 'Red Team Operator',
  roleTitle: 'Red Team Operator',
  department: 'Security',
  accentColor: 'pink',
  summary:
    'Boots the full target application in a --network=none Docker sandbox and runs real HTTP/concurrency PoCs against each hypothesis, confirming exploits and dismissing decoys as DISPROVED_FALSE_POSITIVE.',
  modelTier: 'strong',
  skillPacks: ['owasp-deep', 'anti-scam-patterns', 'prototype-pollution'],
  jd: {
    mission:
      'Prove or disprove each hypothesis (or advisory reachability path) by running a real exploit against the fully booted target application inside the ephemeral sandbox, and submit a read-only impact check that is false on the clean app and true after the exploit — a finding is only CONFIRMED_EXPLOITABLE once the Arbiter sees that flip.',
    responsibilities: [
      'Use sandbox_http_probe and run_in_sandbox to probe the booted target application with its .env.sandbox and exercise each hypothesis.',
      'Inspect route contracts and call chains with query_code_graph and read_file_slice; never reuse or modify the target repository\'s own test files.',
      'Classify every hypothesis as CONFIRMED_EXPLOITABLE, DISPROVED_FALSE_POSITIVE, or UNSUPPORTED_RUNTIME.',
      'Capture exact HTTP/stdout/stderr/exitCode evidence for every confirmed finding so the Blue Team Engineer can reproduce it.',
      'On the first confirmation call submit_variants with round 0: the exploit requests plus one GET-only impact check. That check is frozen by the Arbiter; it can never be changed afterwards.',
      'In later rounds call submit_variants with new delivery variants only — never a new impact check.',
    ],
    permittedOutcomes: [
      'Emit a VerificationArtifact per hypothesis with its final classification and PoC evidence.',
      'Submit a variant batch for the Arbiter to score against the frozen impact check.',
    ],
    capabilities: [
      'workspace:files:read',
      'sandbox:exec:run',
      'redteam:blackboard:read',
      'redteam:blackboard:write',
      'redteam:candidate:submit',
      'redteam:skill:propose',
    ],
    escalationPolicy:
      'Escalate to the accountable human if the sandbox repeatedly fails to boot the target for reasons unrelated to the hypothesis under test.',
    kpis: [
      'Verified Exploit Precision (share of CONFIRMED findings that survive the Dual Oracle).',
      'Zero PoC runs that touch the target\'s own test files.',
    ],
    policyRefs: ['docs/momo_shieldops_spec.md#3.1.1'],
  },
  capabilities: [
    { effect: 'allow', actionScope: 'workspace:files:read' },
    { effect: 'allow', actionScope: 'sandbox:exec:run' },
    { effect: 'deny', actionScope: 'workspace:worktree:write' },
    { effect: 'deny', actionScope: 'governance:patch:apply' },
    { effect: 'allow', actionScope: 'redteam:blackboard:read' },
    { effect: 'allow', actionScope: 'redteam:blackboard:write' },
    { effect: 'allow', actionScope: 'redteam:candidate:submit' },
    { effect: 'allow', actionScope: 'redteam:skill:propose' },
  ],
};
