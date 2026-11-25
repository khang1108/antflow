import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { registerAuditsRoutes } from './audits.routes';
import { registerBenchDemoRoutes } from './bench-demo.routes';
import { registerDefenseRolloutRoutes } from './defense-rollouts.routes';
import { registerGovernanceRoutes } from './governance.routes';
import { registerIncidentsRoutes } from './incidents.routes';
import { type SecurityRoutesOptions } from './shared';
import { registerTargetsIntelRoutes } from './targets-intel.routes';

export type { SecurityRoutesOptions } from './shared';

export const securityRoutes: FastifyPluginAsync<SecurityRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  app.addHook('preHandler', options.authenticate);

  registerGovernanceRoutes(app, options);
  registerDefenseRolloutRoutes(app, options);
  registerBenchDemoRoutes(app, options);
  registerTargetsIntelRoutes(app, options);
  registerIncidentsRoutes(app, options);
  registerAuditsRoutes(app, options);
};
