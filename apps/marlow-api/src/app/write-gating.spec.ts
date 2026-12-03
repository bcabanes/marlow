import { GitHubRepositoryPort } from '@org/marlow-application';
import Fastify, { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { app } from './app';
import { AppConfig } from './config';
import { AppDependencies } from './dependencies';
import { endpoints } from './openapi';

const config: AppConfig = {
  host: '127.0.0.1',
  port: 0,
  exposeInternalErrors: true,
  githubToken: 'ghp_test',
  github: {},
};

// Throws if GitHub is reached; a rejected write must stop before that.
const throwingPort = new Proxy(
  {},
  {
    get(_target, property) {
      // An async function returns this proxy, so it must not look like a promise.
      if (property === 'then') return undefined;
      return () => {
        throw new Error('GitHub port must not be called for a rejected write');
      };
    },
  },
) as unknown as GitHubRepositoryPort;

const deps: AppDependencies = {
  config,
  getGitHubPort: async () => throwingPort,
};

describe('write endpoints require confirm: true', () => {
  let server: FastifyInstance;

  afterEach(async () => {
    await server.close();
  });

  const start = async () => {
    server = Fastify();
    await server.register(app, { deps });
    await server.ready();
  };

  it.each([
    ['/repos/nrwl/nx/issues', { title: 'x' }],
    ['/repos/nrwl/nx/issues/1/close', {}],
    ['/repos/nrwl/nx/issues/1/comments', { body: 'x' }],
    ['/repos/nrwl/nx/issues/1/labels', { labels: ['bug'] }],
    ['/repos/nrwl/nx/issues/1/assignees', { assignees: ['octocat'] }],
    ['/repos/nrwl/nx/pulls', { title: 'x', head: 'feature', base: 'main' }],
    ['/repos/nrwl/nx/pulls/1/close', {}],
    ['/repos/nrwl/nx/pulls/1/labels', { labels: ['bug'] }],
    ['/repos/nrwl/nx/pulls/1/assignees', { assignees: ['octocat'] }],
    [
      '/repos/nrwl/nx/pulls/1/comments',
      {
        body: 'x',
        commitId: 'a'.repeat(40),
        path: 'src/index.ts',
        line: 1,
        side: 'RIGHT',
      },
    ],
    ['/repos/nrwl/nx/pulls/1/comments/2/replies', { body: 'x' }],
    ['/repos/nrwl/nx/pulls/1/reviews', { event: 'COMMENT', body: 'Summary' }],
    ['/repos/nrwl/nx/stacks', { pullNumbers: [1, 2] }],
    ['/repos/nrwl/nx/stacks/1/add', { pullNumbers: [2] }],
    ['/repos/nrwl/nx/stacks/1/unstack', {}],
    ['/repos/nrwl/nx/check-runs/1/rerequest', {}],
  ])('POST %s without confirm returns 400', async (url, payload) => {
    await start();
    const response = await server.inject({ method: 'POST', url, payload });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('validation_failed');
  });

  it.each([
    ['PATCH', '/repos/nrwl/nx/issues/1', { title: 'x' }],
    ['DELETE', '/repos/nrwl/nx/issues/1/labels/bug', {}],
    ['DELETE', '/repos/nrwl/nx/issues/1/assignees', { assignees: ['octocat'] }],
    ['PUT', '/repos/nrwl/nx/issues/1/milestone', { milestone: 1 }],
    ['DELETE', '/repos/nrwl/nx/issues/1/milestone', {}],
    ['PATCH', '/repos/nrwl/nx/pulls/1', { body: 'updated' }],
    ['PATCH', '/repos/nrwl/nx/pulls/1', { draft: false }],
    ['DELETE', '/repos/nrwl/nx/pulls/1/labels/bug', {}],
    ['DELETE', '/repos/nrwl/nx/pulls/1/assignees', { assignees: ['octocat'] }],
    ['PUT', '/repos/nrwl/nx/pulls/1/milestone', { milestone: 1 }],
    ['DELETE', '/repos/nrwl/nx/pulls/1/milestone', {}],
    ['PUT', '/repos/nrwl/nx/pulls/1/merge-async', {}],
  ])('%s %s without confirm returns 400', async (method, url, payload) => {
    await start();
    const response = await server.inject({
      method: method as 'PATCH' | 'PUT' | 'DELETE',
      url: url as string,
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('validation_failed');
  });
});

// One valid request per write route, without `confirm`.
const writes: ReadonlyArray<
  readonly [
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    payload: Record<string, unknown>,
  ]
> = [
  ['POST', '/issues', { title: 'x' }],
  ['PATCH', '/issues/1', { title: 'x' }],
  ['POST', '/issues/1/close', {}],
  ['POST', '/issues/1/comments', { body: 'x' }],
  ['POST', '/issues/1/labels', { labels: ['bug'] }],
  ['DELETE', '/issues/1/labels/bug', {}],
  ['POST', '/issues/1/assignees', { assignees: ['octocat'] }],
  ['DELETE', '/issues/1/assignees', { assignees: ['octocat'] }],
  ['PUT', '/issues/1/milestone', { milestone: 1 }],
  ['DELETE', '/issues/1/milestone', {}],
  ['POST', '/pulls', { title: 'x', head: 'feature', base: 'main' }],
  ['PATCH', '/pulls/1', { draft: false }],
  ['PUT', '/pulls/1/merge-async', {}],
  ['POST', '/pulls/1/close', {}],
  [
    'POST',
    '/pulls/1/comments',
    {
      body: 'x',
      commitId: 'a'.repeat(40),
      path: 'src/index.ts',
      line: 1,
      side: 'RIGHT',
    },
  ],
  ['POST', '/pulls/1/comments/2/replies', { body: 'x' }],
  ['POST', '/pulls/1/reviews', { event: 'COMMENT', body: 'Summary' }],
  ['POST', '/pulls/1/labels', { labels: ['bug'] }],
  ['DELETE', '/pulls/1/labels/bug', {}],
  ['POST', '/pulls/1/assignees', { assignees: ['octocat'] }],
  ['DELETE', '/pulls/1/assignees', { assignees: ['octocat'] }],
  ['PUT', '/pulls/1/milestone', { milestone: 1 }],
  ['DELETE', '/pulls/1/milestone', {}],
  ['POST', '/stacks', { pullNumbers: [1, 2] }],
  ['POST', '/stacks/1/add', { pullNumbers: [2] }],
  ['POST', '/stacks/1/unstack', {}],
  ['PUT', '/stacks/1/merge-async', {}],
  ['POST', '/check-runs/1/rerequest', {}],
];

// Raw-body writes confirm through a header, so they can't share the JSON cases.
const rawWrites = [['POST', '/attachments']] as const;

const rawUpload = (repo: string, headers: Record<string, string>) => ({
  method: 'POST' as const,
  url: `/repos/nrwl/${repo}/attachments?name=a.png`,
  headers: { 'content-type': 'application/octet-stream', ...headers },
  payload: Buffer.from('89504e470d0a1a0a00000000', 'hex'),
});

describe('read-only repositories reject every write', () => {
  let server: FastifyInstance | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('covers every documented write route', () => {
    const uncovered = endpoints
      .filter((endpoint) => endpoint.method !== 'get')
      .filter((endpoint) => {
        const pattern = new RegExp(
          `^${endpoint.path.replace(/\{[^}]+\}/g, '[^/]+')}$`,
        );
        return ![...writes, ...rawWrites].some(
          ([method, path]) =>
            method.toLowerCase() === endpoint.method &&
            pattern.test(`/repos/nrwl/nx${path}`),
        );
      })
      .map((endpoint) => `${endpoint.method} ${endpoint.path}`);
    expect(uncovered).toEqual([]);
  });

  it.each(['content-animations', 'dpe-tools'])(
    'POST /repos/nrwl/%s/attachments with confirm returns 403',
    async (repo) => {
      server = Fastify();
      await server.register(app, { deps });
      const response = await server.inject(
        rawUpload(repo, { 'marlow-confirm': 'true' }),
      );
      expect(response.statusCode).toBe(403);
      expect(response.json().error.code).toBe('repo_read_only');
    },
  );

  it.each<Record<string, string>>([
    {},
    { 'marlow-confirm': 'false' },
    { 'marlow-confirm': '1' },
  ])(
    'POST attachments with confirm headers %j returns 400',
    async (headers) => {
      server = Fastify();
      await server.register(app, { deps });
      const response = await server.inject(rawUpload('nx', headers));
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('validation_failed');
    },
  );

  it.each(
    ['content-animations', 'dpe-tools'].flatMap((repo) =>
      writes.map(
        ([method, path, payload]) =>
          [method, `/repos/nrwl/${repo}${path}`, payload] as const,
      ),
    ),
  )('%s %s with confirm returns 403', async (method, url, payload) => {
    server = Fastify();
    await server.register(app, { deps });
    await server.ready();
    const response = await server.inject({
      method,
      url,
      payload: { ...payload, confirm: true },
    });
    expect(response.json().error.code).toBe('repo_read_only');
    expect(response.statusCode).toBe(403);
  });
});
