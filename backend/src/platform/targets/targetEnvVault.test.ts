import { describe, expect, it } from 'vitest';
import { createVaultCrypto } from '../../core/security';
import { collectTargetSecretsForOrg, encryptTargetDotEnv } from './targetEnvVault';

describe('collectTargetSecretsForOrg (design §14.11 invariant 3)', () => {
  it('masks the union of every member .env and system env overlay', async () => {
    const vault = createVaultCrypto({ inMemory: true });
    const env = encryptTargetDotEnv(vault, 'API_TOKEN=env_secret_1234567890\n').encryptedEnvText!;
    const overlay = encryptTargetDotEnv(vault, 'INTERNAL_HMAC=overlay_secret_0987654321\n').encryptedEnvText!;
    const secrets = await collectTargetSecretsForOrg(
      'org_1',
      {
        listEncryptedEnvsByOrg: async () => [{ targetId: 'edge', encryptedEnvText: env }],
        listEncryptedSystemEnvsByOrg: async () => [{ targetId: 'ledger', encryptedEnvText: overlay }],
      },
      vault,
    );
    expect(secrets).toEqual(expect.arrayContaining(['env_secret_1234567890', 'overlay_secret_0987654321']));
  });
});

describe('withMaterializedSystemEnvFiles (design §14.2 D2, §14.11 invariant 3)', () => {
  it('writes one file per member with only its own .env + overlay (overlay wins) and removes them', async () => {
    const { existsSync, mkdtempSync, readFileSync, rmSync } = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { withMaterializedSystemEnvFiles } = await import('./targetEnvVault');
    const vault = createVaultCrypto({ inMemory: true });
    const enc = (t: string) => encryptTargetDotEnv(vault, t).encryptedEnvText;
    const envs: Record<string, string | null> = {
      edge: enc('LEDGER_URL=http://localhost:3002\nEDGE_SECRET=edge_only_value_1\n'),
      ledger: enc('LEDGER_SECRET=ledger_only_value_2\n'),
    };
    const overlays: Record<string, string | null> = { edge: enc('LEDGER_URL=http://ledger:3002\n'), ledger: null };
    const root = mkdtempSync(path.join(os.tmpdir(), 'antflow-sysenv-'));
    let seen: string[] = [];
    try {
      await withMaterializedSystemEnvFiles(
        {
          orgId: 'org_1',
          targetIds: ['edge', 'ledger'],
          worktreesRoot: root,
          vaultCrypto: vault,
          targetsRepo: {
            getEncryptedEnv: async (_o, id) => envs[id] ?? null,
            getEncryptedSystemEnv: async (_o, id) => overlays[id] ?? null,
          },
        },
        async (byTarget) => {
          const edge = readFileSync(byTarget.get('edge')!.envFilePath!, 'utf-8');
          const ledger = readFileSync(byTarget.get('ledger')!.envFilePath!, 'utf-8');
          expect(edge).toContain('LEDGER_URL=http://ledger:3002');
          expect(edge).not.toContain('localhost');
          expect(edge).not.toContain('ledger_only_value_2');
          expect(ledger).not.toContain('edge_only_value_1');
          seen = [byTarget.get('edge')!.envFilePath!, byTarget.get('ledger')!.envFilePath!];
        },
      );
      expect(seen.every((f) => !existsSync(f))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
