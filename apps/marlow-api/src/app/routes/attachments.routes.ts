import { Readable } from 'node:stream';
import { uploadMediaAttachment } from '@org/marlow-application';
import {
  repoParamsSchema,
  uploadAttachmentHeadersSchema,
  uploadAttachmentQuerySchema,
} from '@org/marlow-api-contracts';
import { badRequest, forbidden, rateLimited } from '@org/marlow-api-errors';
import { MAX_IMAGE_ATTACHMENT_BYTES } from '@org/marlow-domain';
import { FastifyInstance } from 'fastify';
import { AppDependencies } from '../dependencies';
import { unwrapResult } from '../error-mapping';

const UPLOAD_TIMEOUT_MS = 60_000;
// Lets a 100 MiB video finish at about 3.5 Mbit/s. Keep this under the 5
// minutes that `fetch` waits for response headers by default.
const LARGE_UPLOAD_TIMEOUT_MS = 4 * 60_000;

export interface AttachmentsRoutesOptions {
  /** Covers the whole request: reading the file, the repo lookup, the upload. */
  readonly timeoutMs?: number;
  /** Replaces `timeoutMs` for a file over the image size limit. */
  readonly largeTimeoutMs?: number;
}

/**
 * Yields the request's chunks, and throws as soon as `signal` aborts, even if
 * the client has stalled. It never destroys the request, because that would
 * close the socket before the error response is sent.
 */
async function* readBody(
  source: Readable,
  signal: AbortSignal,
): AsyncGenerator<Uint8Array> {
  const chunks: AsyncIterator<Uint8Array> = source
    .iterator({ destroyOnReturn: false })
    [Symbol.asyncIterator]();
  const timedOut = new Promise<never>((_resolve, reject) => {
    const onAbort = () => reject(badRequest('The upload timed out'));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  // The race below reports the timeout. This covers one between reads.
  timedOut.catch(() => undefined);
  try {
    while (true) {
      const next = await Promise.race([chunks.next(), timedOut]);
      if (next.done === true) return;
      yield next.value;
    }
  } finally {
    // After a timeout a read may never settle, and return() would wait for it.
    if (!signal.aborted) await chunks.return?.();
  }
}

export const registerAttachmentsRoutes = (
  fastify: FastifyInstance,
  deps: AppDependencies,
  {
    timeoutMs = UPLOAD_TIMEOUT_MS,
    largeTimeoutMs = LARGE_UPLOAD_TIMEOUT_MS,
  }: AttachmentsRoutesOptions = {},
): void => {
  // One at a time, so a runaway agent can't start many permanent uploads.
  let uploading = false;

  // A separate scope, so no other route accepts a raw body.
  fastify.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    // Leaves the body unread, so Fastify's bodyLimit does not apply. The use
    // case checks Content-Length, and Node never reads past it.
    scope.addContentTypeParser(
      'application/octet-stream',
      (_request, _payload, done) => done(null),
    );

    scope.post(
      '/repos/:owner/:repo/attachments',
      {
        onRequest: async (request) => {
          // Browsers send Origin on cross-site POSTs. Local agents don't.
          if (request.headers.origin !== undefined) {
            throw forbidden('Browser requests cannot upload attachments');
          }
          uploadAttachmentHeadersSchema.parse(request.headers);
        },
      },
      async (request, reply) => {
        const { owner, repo } = repoParamsSchema.parse(request.params);
        const { name } = uploadAttachmentQuerySchema.parse(request.query);
        const headers = uploadAttachmentHeadersSchema.parse(request.headers);
        if (uploading) throw rateLimited('Another upload is in progress');

        uploading = true;
        const size = headers['content-length'];
        const signal = AbortSignal.timeout(
          size > MAX_IMAGE_ATTACHMENT_BYTES ? largeTimeoutMs : timeoutMs,
        );
        try {
          const port = await deps.getGitHubPort();
          const attachment = unwrapResult(
            await uploadMediaAttachment(port)({
              owner,
              repo,
              name,
              size,
              body: readBody(request.raw, signal),
              signal,
            }),
          );
          return reply.status(201).send(attachment);
        } finally {
          uploading = false;
          // Close a timed-out connection. Otherwise discard what's left of the
          // file, so the client can finish sending and read the response.
          if (signal.aborted) reply.header('connection', 'close');
          else request.raw.resume();
        }
      },
    );
  });
};
