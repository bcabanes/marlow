import sensible from '@fastify/sensible';
import { FastifyInstance } from 'fastify';
import { AppDependencies } from './dependencies';
import { registerErrorHandler } from './error-handler';
import { registerHostAllowList } from './host-allow-list';
import { registerAttachmentsRoutes } from './routes/attachments.routes';
import { registerCommitsRoutes } from './routes/commits.routes';
import { registerContentsRoutes } from './routes/contents.routes';
import { registerDiscoveryRoutes } from './routes/discovery.routes';
import { registerHealthRoutes } from './routes/health.routes';
import { registerIssuesRoutes } from './routes/issues.routes';
import { registerOpenApiRoutes } from './routes/openapi.routes';
import { registerPullsRoutes } from './routes/pulls.routes';
import { registerReposRoutes } from './routes/repos.routes';
import { registerStatusesRoutes } from './routes/statuses.routes';
import { registerStackedPullsRoutes } from './routes/stacked-pulls.routes';

export interface AppOptions {
  readonly deps: AppDependencies;
}

export async function app(
  fastify: FastifyInstance,
  opts: AppOptions,
): Promise<void> {
  await fastify.register(sensible);

  registerErrorHandler(fastify, opts.deps);
  registerHostAllowList(fastify, opts.deps.config.host);

  registerDiscoveryRoutes(fastify);
  registerHealthRoutes(fastify);
  registerOpenApiRoutes(fastify);
  registerReposRoutes(fastify, opts.deps);
  registerContentsRoutes(fastify, opts.deps);
  registerCommitsRoutes(fastify, opts.deps);
  registerIssuesRoutes(fastify, opts.deps);
  registerPullsRoutes(fastify, opts.deps);
  registerStackedPullsRoutes(fastify, opts.deps);
  registerStatusesRoutes(fastify, opts.deps);
  registerAttachmentsRoutes(fastify, opts.deps);
}
