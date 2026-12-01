import { tool, type Tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';

/** Code-reading tools that take a `service` argument on a multi-service system (design §14.6). */
export const SERVICE_SCOPED_TOOLS = ['read_file_slice', 'search_code', 'list_repo_tree', 'query_code_graph'] as const;

const serviceField = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]{1,80}$/)
  .optional()
  .describe('System member (targetId) whose repository to read; omitted = the entry member');

/**
 * One tool set per member (each bound to that member's worktree and code graph, so path
 * containment and the IAM gate stay per repository) folded into one: the code-reading tools gain
 * an optional `service` argument and dispatch to that member's implementation. Every other tool
 * is the entry member's.
 */
export function dispatchByService(byService: ReadonlyMap<string, ToolSet>, entryService: string): ToolSet {
  const entry = byService.get(entryService);
  if (!entry) throw new ValidationError(`Entry member '${entryService}' has no tools`);
  if (byService.size < 2) return entry;
  const members = [...byService.keys()];
  const out: ToolSet = { ...entry };
  for (const name of SERVICE_SCOPED_TOOLS) {
    const base = entry[name] as Tool | undefined;
    const schema = base?.inputSchema;
    if (!base?.execute || !(schema instanceof z.ZodObject)) continue;
    out[name] = tool({
      description: `${base.description ?? name} On a multi-service system pass \`service\` (one of: ${members.join(', ')}).`,
      inputSchema: schema.extend({ service: serviceField }),
      execute: async (input: Record<string, unknown>, options) => {
        const { service, ...rest } = input as { service?: string } & Record<string, unknown>;
        const target = service ?? entryService;
        const impl = byService.get(target)?.[name] as Tool | undefined;
        if (!impl?.execute) throw new ValidationError(`'${target}' is not a member of this system (members: ${members.join(', ')})`);
        return impl.execute(rest, options);
      },
    });
  }
  return out;
}
