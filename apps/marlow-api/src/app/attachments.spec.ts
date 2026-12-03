import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import net, { AddressInfo } from 'node:net';
import {
  createAttachmentUploader,
  createGitHubRepositoryAdapter,
  createOctokit,
} from '@org/marlow-infrastructure-github';
import Fastify, { FastifyInstance } from 'fastify';
import {
  type Mock,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppConfig } from './config';
import { AppDependencies, createDependencies } from './dependencies';
import { registerErrorHandler } from './error-handler';
import { registerAttachmentsRoutes } from './routes/attachments.routes';

// Runs the real route, use case, adapter, Octokit client and uploader over real
// sockets. Only GitHub itself is faked.

const TOKEN = 'ghp_faketokenfaketokenfaketoken';
const REPO_ID = 4242;
const ASSET = 'https://github.com/user-attachments/assets/7c09f9b3-70cc';
const MIB = 1024 * 1024;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const pngOf = (size: number) =>
  Buffer.concat([PNG, randomBytes(size - PNG.length)]);
// The first bytes of files made with ffmpeg, checked against avconvert for MOV.
const MP4 = Buffer.from(
  '000000206674797069736f6d0000020069736f6d69736f3261766331',
  'hex',
);
const MOV = Buffer.from(
  '00000014667479707174202000000200717420200000000877696465',
  'hex',
);
const WEBM = Buffer.from(
  '1a45dfa39f4286810142f7810142f2810442f381084282847765626d4287810242858102',
  'hex',
);
const MKV = Buffer.from(
  '1a45dfa3a34286810142f7810142f2810442f3810842828' +
    '86d6174726f736b614287810442858102',
  'hex',
);
const mp4Of = (size: number) =>
  Buffer.concat([MP4, randomBytes(size - MP4.length)]);
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

interface Upload {
  readonly url: URL;
  readonly headers: http.IncomingHttpHeaders;
  readonly sha: string;
}

type Reply = (response: http.ServerResponse) => void;

const json =
  (
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ): Reply =>
  (response) => {
    response.writeHead(status, {
      'content-type': 'application/json',
      ...headers,
    });
    response.end(JSON.stringify(body));
  };

const listen = async (server: http.Server): Promise<string> => {
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

describe('POST /repos/:owner/:repo/attachments', () => {
  let github: http.Server;
  let githubUrl: string;
  let server: FastifyInstance;
  let marlowUrl: string;
  let lookups: string[];
  let uploadAttempts: number;
  let uploads: Upload[];
  let reply: Reply;
  let lookupReply: Reply;
  let refuseBeforeReading: boolean;
  let otherRoute: Mock<() => Promise<string>>;

  const config: AppConfig = {
    host: '127.0.0.1',
    port: 0,
    exposeInternalErrors: false,
    githubToken: TOKEN,
    github: {},
  };

  beforeEach(async () => {
    lookups = [];
    uploadAttempts = 0;
    uploads = [];
    reply = json(201, { url: ASSET });
    lookupReply = json(200, { id: REPO_ID });
    refuseBeforeReading = false;
    otherRoute = vi.fn(async () => 'ok');
    github = http.createServer((request, response) => {
      if (request.method === 'GET') {
        lookups.push(request.url ?? '');
        lookupReply(response);
        return;
      }
      uploadAttempts += 1;
      if (refuseBeforeReading) {
        json(404, {}, { connection: 'close' })(response);
        return;
      }
      const hash = createHash('sha256');
      request.on('error', () => undefined);
      request.on('data', (chunk: Buffer) => hash.update(chunk));
      request.on('end', () => {
        uploads.push({
          url: new URL(request.url ?? '', githubUrl),
          headers: request.headers,
          sha: hash.digest('hex'),
        });
        reply(response);
      });
    });
    githubUrl = await listen(github);
  });

  afterEach(async () => {
    github.closeAllConnections();
    await server.close();
    await new Promise((resolve) => github.close(resolve));
    vi.unstubAllGlobals();
  });

  const startWith = async (
    deps: AppDependencies,
    timeoutMs?: number,
    largeTimeoutMs?: number,
  ) => {
    server = Fastify({ forceCloseConnections: true });
    registerErrorHandler(server, deps);
    registerAttachmentsRoutes(server, deps, { timeoutMs, largeTimeoutMs });
    server.post('/other', otherRoute);
    server.get('/ping', async () => 'pong');
    marlowUrl = await server.listen({ port: 0, host: '127.0.0.1' });
  };

  const start = (timeoutMs?: number, largeTimeoutMs?: number) => {
    const port = createGitHubRepositoryAdapter(
      createOctokit(TOKEN, { baseUrl: githubUrl }),
      createAttachmentUploader({
        token: TOKEN,
        uploadUrl: `${githubUrl}/user-attachments/assets`,
      }),
    );
    return startWith(
      { config, getGitHubPort: async () => port },
      timeoutMs,
      largeTimeoutMs,
    );
  };

  const upload = async (
    body: Buffer,
    {
      name = 'before.png',
      query = '',
      repo = 'nrwl/ocean',
      headers = {},
    }: {
      name?: string;
      query?: string;
      repo?: string;
      headers?: Record<string, string>;
    } = {},
  ) => {
    const response = await fetch(
      `${marlowUrl}/repos/${repo}/attachments?name=${encodeURIComponent(name)}${query}`,
      {
        method: 'POST',
        headers: {
          'marlow-confirm': 'true',
          'content-type': 'application/octet-stream',
          ...headers,
        },
        body: new Uint8Array(body),
      },
    );
    return { status: response.status, text: await response.text() };
  };

  const errorCode = (text: string) => JSON.parse(text).error.code;

  it('streams the exact bytes once and returns markdown', async () => {
    await start();
    const image = pngOf(3 * MIB);
    const response = await upload(image, { name: 'before after.PNG' });

    expect(response.status).toBe(201);
    expect(JSON.parse(response.text)).toEqual({
      url: ASSET,
      markdown: `![before after.PNG](${ASSET})`,
      name: 'before after.PNG',
      contentType: 'image/png',
      size: image.length,
    });
    expect(lookups).toEqual(['/repos/nrwl/ocean']);
    expect(uploads).toHaveLength(1);
    expect(uploads[0].sha).toBe(sha(image));
    expect(uploads[0].headers).toMatchObject({
      authorization: `token ${TOKEN}`,
      'content-length': String(image.length),
      'content-type': 'application/octet-stream',
    });
    expect(uploads[0].headers).not.toHaveProperty('transfer-encoding');
    expect(Object.fromEntries(uploads[0].url.searchParams)).toEqual({
      name: 'before after.PNG',
      content_type: 'image/png',
      repository_id: String(REPO_ID),
    });
  });

  it('never takes the repository id from the caller', async () => {
    await start();
    const response = await upload(pngOf(64), {
      query: '&repository_id=1&repositoryId=1',
    });
    expect(response.status).toBe(201);
    expect(uploads[0].url.searchParams.getAll('repository_id')).toEqual([
      String(REPO_ID),
    ]);
  });

  it.each([
    ['a.jpg', 'ffd8ffe000104a4649460001', 'image/jpeg'],
    ['a.jpeg', 'ffd8ff', 'image/jpeg'],
    ['a.gif', '474946383961010001000000', 'image/gif'],
    ['a.webp', '524946460000000057454250', 'image/webp'],
  ])('accepts %s', async (name, hex, contentType) => {
    await start();
    const response = await upload(Buffer.from(hex, 'hex'), { name });
    expect(response.status).toBe(201);
    expect(uploads[0].url.searchParams.get('content_type')).toBe(contentType);
  });

  it('accepts exactly 10 MiB and rejects one byte more', async () => {
    await start();
    expect((await upload(pngOf(10 * MIB))).status).toBe(201);
    const tooLarge = await upload(pngOf(10 * MIB + 1));
    expect(tooLarge.status).toBe(400);
    expect(errorCode(tooLarge.text)).toBe('validation_failed');
    expect(uploadAttempts).toBe(1);
  });

  it.each([
    ['demo.mp4', MP4, 'video/mp4'],
    ['demo.MOV', MOV, 'video/quicktime'],
    ['demo.webm', WEBM, 'video/webm'],
  ])(
    'accepts %s and returns its bare url as markdown',
    async (name, body, contentType) => {
      await start();
      const response = await upload(body, { name });
      expect(response.status).toBe(201);
      expect(JSON.parse(response.text)).toEqual({
        url: ASSET,
        markdown: ASSET,
        name,
        contentType,
        size: body.length,
      });
      expect(uploads[0].url.searchParams.get('content_type')).toBe(contentType);
      expect(uploads[0].sha).toBe(sha(body));
    },
  );

  it('streams a video of exactly 100 MiB', async () => {
    await start();
    const video = mp4Of(100 * MIB);
    const response = await upload(video, { name: 'demo.mp4' });
    expect(response.status).toBe(201);
    expect(uploads).toHaveLength(1);
    expect(uploads[0].sha).toBe(sha(video));
    expect(uploads[0].headers['content-length']).toBe(String(100 * MIB));
  }, 30_000);

  it('rejects a video over 100 MiB without waiting for its body', async () => {
    await start();
    const response = await stall(MP4, {
      name: 'demo.mp4',
      contentLength: 100 * MIB + 1,
      until: '"validation_failed"',
    });
    expect(response).toContain('400 Bad Request');
    expect(lookups).toEqual([]);
    expect(uploadAttempts).toBe(0);
  });

  it('reads a signature that arrives one byte at a time', async () => {
    await start();
    const image = pngOf(100);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const request = http.request(
        `${marlowUrl}/repos/nrwl/nx/attachments?name=a.png`,
        {
          method: 'POST',
          headers: {
            'marlow-confirm': 'true',
            'content-type': 'application/octet-stream',
            'content-length': image.length,
          },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.on('error', reject);
      request.setNoDelay(true);
      const writeFrom = (index: number): void => {
        if (index === image.length) {
          request.end();
          return;
        }
        request.write(image.subarray(index, index + 1), () =>
          setImmediate(() => writeFrom(index + 1)),
        );
      };
      writeFrom(0);
    });
    expect(status).toBe(201);
    expect(uploads[0].sha).toBe(sha(image));
  });

  const text = Buffer.from('SECRET=abc, this is not an image');
  it.each([
    ['SVG', 'a.svg', pngOf(64), {}, 400],
    ['png renamed to mp4', 'a.mp4', pngOf(64), {}, 400],
    ['mp4 renamed to png', 'a.png', MP4, {}, 400],
    ['mov renamed to mp4', 'a.mp4', MOV, {}, 400],
    ['mp4 renamed to mov', 'a.mov', MP4, {}, 400],
    ['mkv renamed to webm', 'a.webm', MKV, {}, 400],
    ['mkv', 'a.mkv', MKV, {}, 400],
    ['text renamed to mp4', 'a.mp4', text, {}, 400],
    ['text renamed to webm', 'a.webm', text, {}, 400],
    ['no extension', 'png', pngOf(64), {}, 400],
    ['markdown in the name', 'a](http://evil).png', pngOf(64), {}, 400],
    ['a newline in the name', 'a\nb.png', pngOf(64), {}, 400],
    ['an object property as extension', 'a.constructor', pngOf(64), {}, 400],
    ['text renamed to png', 'a.png', text, {}, 400],
    [
      'large text renamed to png',
      'a.png',
      Buffer.alloc(8 * MIB, 0x61),
      {},
      400,
    ],
    ['png renamed to jpg', 'a.jpg', pngOf(64), {}, 400],
    ['an empty file', 'a.png', Buffer.alloc(0), {}, 400],
    ['no confirmation', 'a.png', pngOf(64), { 'marlow-confirm': '' }, 400],
    [
      'JSON content',
      'a.png',
      text,
      { 'content-type': 'application/json' },
      400,
    ],
    [
      "curl's default content type",
      'a.png',
      pngOf(64),
      { 'content-type': 'application/x-www-form-urlencoded' },
      400,
    ],
    ['an Origin', 'a.png', pngOf(64), { origin: 'http://localhost' }, 403],
    ['a null Origin', 'a.png', pngOf(64), { origin: 'null' }, 403],
  ])(
    'rejects %s without contacting GitHub',
    async (_label, name, body, headers, status) => {
      await start();
      const response = await upload(body, { name, headers });
      expect(response.status).toBe(status);
      expect(lookups).toEqual([]);
      expect(uploadAttempts).toBe(0);
    },
  );

  it('rejects a chunked body, which has no Content-Length', async () => {
    await start();
    const response = await fetch(
      `${marlowUrl}/repos/nrwl/nx/attachments?name=a.png`,
      {
        method: 'POST',
        headers: {
          'marlow-confirm': 'true',
          'content-type': 'application/octet-stream',
        },
        body: new Blob([new Uint8Array(pngOf(64))]).stream(),
        duplex: 'half',
      },
    );
    expect(response.status).toBe(400);
    expect(uploadAttempts).toBe(0);
  });

  it('keeps raw bodies out of other routes', async () => {
    await start();
    const response = await fetch(`${marlowUrl}/other`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Uint8Array(pngOf(64)),
    });
    expect(response.ok).toBe(false);
    expect(otherRoute).not.toHaveBeenCalled();
  });

  it.each([
    [401, {}, 401, 'unauthorized'],
    [403, {}, 403, 'forbidden'],
    [403, { 'x-ratelimit-remaining': '0' }, 429, 'rate_limited'],
    [404, {}, 404, 'not_found'],
    [413, {}, 400, 'validation_failed'],
    [422, {}, 400, 'validation_failed'],
    [429, { 'retry-after': '1' }, 429, 'rate_limited'],
    [403, { 'retry-after': '1' }, 403, 'forbidden'],
  ])(
    'tries once and maps GitHub status %i with headers %j',
    async (upstream, headers, status, code) => {
      await start();
      reply = json(upstream, { message: `no, ${TOKEN}` }, headers);
      const response = await upload(pngOf(64));
      expect(response.status).toBe(status);
      expect(errorCode(response.text)).toBe(code);
      expect(response.text).toContain('[redacted]');
      expect(response.text).not.toContain(TOKEN);
      expect(uploadAttempts).toBe(1);
    },
  );

  it.each<[string, Reply]>([
    ['a 502', json(502, { message: 'bad gateway' })],
    ['a 201 without a url', json(201, {})],
    ['a 201 with a foreign url', json(201, { url: 'https://evil.example/a' })],
    ['a 200', json(200, { url: ASSET })],
    ['a dropped connection', (response) => response.destroy()],
  ])(
    'tries once and reports an unknown outcome after %s',
    async (_label, respond) => {
      await start();
      reply = respond;
      const response = await upload(pngOf(64));
      expect(response.status).toBe(504);
      expect(errorCode(response.text)).toBe('upload_outcome_unknown');
      expect(uploadAttempts).toBe(1);
    },
  );

  it.each([303, 307])(
    'does not follow a %i redirect, whose outcome is unknown',
    async (status) => {
      await start();
      reply = json(status, {}, { location: `${githubUrl}/elsewhere` });
      const response = await upload(pngOf(64));
      expect(response.status).toBe(504);
      expect(errorCode(response.text)).toBe('upload_outcome_unknown');
      expect(lookups).toEqual(['/repos/nrwl/ocean']);
      expect(uploadAttempts).toBe(1);
    },
  );

  it('allows one upload at a time, and reports a GitHub timeout as unknown', async () => {
    await start(700);
    reply = () => undefined;
    const first = upload(pngOf(64));
    await vi.waitFor(() => expect(uploadAttempts).toBe(1));

    const second = await upload(pngOf(64));
    expect(second.status).toBe(429);
    expect(uploadAttempts).toBe(1);

    const timedOut = await first;
    expect(timedOut.status).toBe(504);
    expect(errorCode(timedOut.text)).toBe('upload_outcome_unknown');

    reply = json(201, { url: ASSET });
    expect((await upload(pngOf(64))).status).toBe(201);
  });

  it('limits the repo lookup too, even while Octokit waits to retry', async () => {
    await start(500);
    lookupReply = json(500, { message: 'down' });
    const startedAt = Date.now();
    const response = await upload(pngOf(64));
    expect(Date.now() - startedAt).toBeLessThan(2_000);
    expect(response.status).toBe(502);
    expect(errorCode(response.text)).toBe('upstream_unavailable');

    lookupReply = json(200, { id: REPO_ID });
    expect((await upload(pngOf(64))).status).toBe(201);
    expect(uploadAttempts).toBe(1);
  }, 20_000);

  it.each([
    ['the lookup fails', () => (lookupReply = json(404, {}))],
    ['the file is not an image', () => undefined],
    ['GitHub refuses it early', () => (refuseBeforeReading = true)],
  ])('reads the rest of a large body when %s', async (label, arrange) => {
    await start();
    arrange();
    const body = label.includes('not an image')
      ? Buffer.alloc(5 * MIB, 0x61)
      : pngOf(5 * MIB);
    const socket = net.connect(Number(new URL(marlowUrl).port), '127.0.0.1');
    let received = '';
    socket.on('data', (chunk) => (received += chunk.toString()));
    socket.write(
      'POST /repos/nrwl/nx/attachments?name=a.png HTTP/1.1\r\nHost: localhost\r\n' +
        'Marlow-Confirm: true\r\nContent-Type: application/octet-stream\r\n' +
        `Content-Length: ${body.length}\r\n\r\n`,
    );
    socket.write(body);
    // The server can only reach this request after reading all of the body.
    socket.write('GET /ping HTTP/1.1\r\nHost: localhost\r\n\r\n');
    try {
      await vi.waitFor(() => expect(received).toContain('pong'), 3_000);
      // An early refusal may reach Marlow as a 404 or as a dropped connection.
      expect(received).toMatch(/^HTTP\/1\.1 (4\d\d|504) /);
      expect(uploadAttempts).toBe(refuseBeforeReading ? 1 : 0);
    } finally {
      socket.destroy();
    }
  });

  const stall = (
    bytes: Buffer,
    {
      name = 'a.png',
      contentLength = 100_000,
      until,
    }: { name?: string; contentLength?: number; until?: string } = {},
  ) =>
    new Promise<string>((resolve) => {
      const socket = net.connect(Number(new URL(marlowUrl).port), '127.0.0.1');
      let received = '';
      socket.on('data', (chunk) => {
        received += chunk.toString();
        if (until !== undefined && received.includes(until)) socket.destroy();
      });
      socket.on('error', () => undefined);
      socket.on('close', () => resolve(received));
      socket.write(
        `POST /repos/nrwl/nx/attachments?name=${name} HTTP/1.1\r\nHost: localhost\r\n` +
          'Marlow-Confirm: true\r\nContent-Type: application/octet-stream\r\n' +
          `Content-Length: ${contentLength}\r\n\r\n`,
      );
      socket.write(bytes);
    });

  it('times out a client that stalls before the signature', async () => {
    await start(300);
    const response = await stall(PNG.subarray(0, 4));
    expect(response).toContain('400 Bad Request');
    expect(response).toContain('The upload timed out');
    expect(lookups).toEqual([]);
    expect((await upload(pngOf(64))).status).toBe(201);
  });

  it('times out a client that stalls during the upload', async () => {
    await start(300);
    const response = await stall(pngOf(5000));
    expect(response).toContain('upload_outcome_unknown');
    expect(uploads).toHaveLength(0);
    expect((await upload(pngOf(64))).status).toBe(201);
    expect(uploads).toHaveLength(1);
  });

  it.each([
    [10 * MIB, 200],
    [10 * MIB + 1, 1_000],
  ])(
    'gives a stalled video of %i bytes %i ms',
    async (contentLength, limit) => {
      await start(200, 1_000);
      const startedAt = Date.now();
      const response = await stall(mp4Of(5000), {
        name: 'demo.mp4',
        contentLength,
      });
      const elapsed = Date.now() - startedAt;
      expect(response).toContain('upload_outcome_unknown');
      expect(elapsed).toBeGreaterThanOrEqual(limit - 50);
      expect(elapsed).toBeLessThan(limit + 700);
    },
  );

  it('recovers after a client disconnects during the upload', async () => {
    await start();
    const socket = net.connect(Number(new URL(marlowUrl).port), '127.0.0.1');
    socket.on('error', () => undefined);
    socket.write(
      'POST /repos/nrwl/nx/attachments?name=a.png HTTP/1.1\r\nHost: localhost\r\n' +
        'Marlow-Confirm: true\r\nContent-Type: application/octet-stream\r\n' +
        'Content-Length: 100000\r\n\r\n',
    );
    socket.write(pngOf(5000));
    await vi.waitFor(() => expect(uploadAttempts).toBe(1));
    socket.destroy();

    await vi.waitFor(async () =>
      expect((await upload(pngOf(64))).status).toBe(201),
    );
    expect(uploads).toHaveLength(1);
  });

  it('never sends the token to github.com when a custom base URL is set', async () => {
    await startWith(
      createDependencies({ ...config, github: { baseUrl: githubUrl } }),
    );
    const realFetch = globalThis.fetch;
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      (input: string | URL | Request, init?: RequestInit) => {
        requested.push(input instanceof Request ? input.url : String(input));
        return realFetch(input, init);
      },
    );
    const response = await upload(pngOf(64));
    expect(response.status).toBe(502);
    expect(errorCode(response.text)).toBe('upstream_unavailable');
    expect(requested.filter((url) => !url.startsWith(marlowUrl))).toEqual([]);
    expect(uploadAttempts).toBe(0);
  });
});
