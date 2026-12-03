import { GitHubRepositoryPort } from '@org/marlow-application';
import Fastify, { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { AppConfig } from './config';

const buildConfig = (host: string): AppConfig => ({
  host,
  port: 0,
  exposeInternalErrors: false,
  githubToken: 'ghp_test',
  github: {},
});

describe('Host header allow-list', () => {
  let server: FastifyInstance;

  afterEach(async () => {
    await server.close();
  });

  const start = async (host = '127.0.0.1') => {
    const getGitHubPort = vi.fn(async () => ({}) as GitHubRepositoryPort);
    server = Fastify();
    await server.register(app, {
      deps: { config: buildConfig(host), getGitHubPort },
    });
    await server.ready();
    return getGitHubPort;
  };

  const statusFor = async (host: string) =>
    (await server.inject({ method: 'GET', url: '/health', headers: { host } }))
      .statusCode;

  it.each([
    '127.0.0.1',
    '127.0.0.1:3000',
    'localhost:3000',
    'LOCALHOST:8080',
    '[::1]:3000',
  ])('accepts the loopback Host %s', async (host) => {
    await start();
    expect(await statusFor(host)).toBe(200);
  });

  it.each([
    'evil.example',
    'evil.example:3000',
    'localhost.evil.example',
    '127.0.0.1.evil.example:3000',
    'localhost:3000.evil.example',
    'localhost:3000@evil.example',
    '[::1].evil.example',
  ])('rejects the foreign Host "%s"', async (host) => {
    await start();
    expect(await statusFor(host)).toBe(403);
  });

  it.each([
    ['marlow.internal', 'marlow.internal:3000'],
    ['Marlow.Internal', 'marlow.internal'],
    ['fd00::1', '[fd00::1]:3000'],
  ])('accepts the configured MARLOW_HOST %s', async (configured, host) => {
    await start(configured);
    expect(await statusFor(host)).toBe(200);
    expect(await statusFor('evil.example')).toBe(403);
  });

  it.each([
    ['GET', '/'],
    ['GET', '/openapi.json'],
    ['GET', '/repos'],
    ['GET', '/repos/nrwl/nx/issues'],
  ] as const)('guards %s %s', async (method, url) => {
    await start();
    const response = await server.inject({
      method,
      url,
      headers: { host: 'evil.example' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error).toMatchObject({
      code: 'forbidden',
      message: 'Host header is not allowed',
    });
  });

  it('rejects a confirmed write before parsing it or reaching GitHub', async () => {
    const getGitHubPort = await start();
    const response = await server.inject({
      method: 'POST',
      url: '/repos/nrwl/nx/issues',
      headers: { host: 'evil.example', 'content-type': 'application/json' },
      payload: '{ not json',
    });
    expect(response.statusCode).toBe(403);
    expect(getGitHubPort).not.toHaveBeenCalled();
  });
});
