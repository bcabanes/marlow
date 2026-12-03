import {
  DOMAIN_ERROR_CODES,
  DomainError,
  MEDIA_SIGNATURE_BYTES,
  Result,
  createMediaAttachment,
  domainError,
  err,
  hasMediaSignature,
  isVideoContentType,
  ok,
} from '@org/marlow-domain';
import { UploadedAttachment } from '../dtos.js';
import { GitHubRepositoryPort } from '../ports/github-repository.port.js';
import { resolveWritableRepo } from '../resolve-allowed-repo.js';

export interface UploadMediaAttachmentInput {
  readonly owner: string;
  readonly repo: string;
  readonly name: string;
  /** Exact byte length of `body`. */
  readonly size: number;
  readonly body: AsyncIterable<Uint8Array>;
  readonly signal: AbortSignal;
}

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const joined = new Uint8Array(a.length + b.length);
  joined.set(a);
  joined.set(b, a.length);
  return joined;
};

async function* replay(
  head: Uint8Array,
  rest: AsyncIterator<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  yield head;
  for (
    let next = await rest.next();
    next.done !== true;
    next = await rest.next()
  ) {
    yield next.value;
  }
}

/**
 * Uploads an image or video for use in this repository's issues and pull requests.
 *
 * GitHub cannot delete an attachment, so every check, including the one on the
 * file's first bytes, runs before any GitHub-backed port is invoked. The rest
 * of the body is streamed rather than held in memory.
 */
export const uploadMediaAttachment =
  (github: GitHubRepositoryPort) =>
  async (
    input: UploadMediaAttachmentInput,
  ): Promise<Result<UploadedAttachment, DomainError>> => {
    const repo = resolveWritableRepo(input.owner, input.repo);
    if (!repo.ok) return repo;
    const media = createMediaAttachment(input);
    if (!media.ok) return media;

    const chunks = input.body[Symbol.asyncIterator]();
    try {
      let head: Uint8Array = new Uint8Array();
      while (head.length < MEDIA_SIGNATURE_BYTES) {
        const next = await chunks.next();
        if (next.done === true) break;
        head = concat(head, next.value);
      }
      if (!hasMediaSignature(media.value.contentType, head)) {
        return err(
          domainError(
            DOMAIN_ERROR_CODES.InvalidMediaAttachment,
            `File content is not ${media.value.contentType}`,
          ),
        );
      }

      const { url } = await github.uploadMediaAttachment({
        repo: repo.value,
        media: media.value,
        body: replay(head, chunks),
        signal: input.signal,
      });
      return ok({
        url,
        // Markdown has no video syntax. GitHub shows a player for a bare URL
        // that is alone in its paragraph.
        markdown: isVideoContentType(media.value.contentType)
          ? url
          : `![${media.value.name}](${url})`,
        ...media.value,
      });
    } finally {
      // The port may fail before it reads `body`, so `replay` can't do this.
      await chunks.return?.();
    }
  };
