import { GitHubPortError } from '@org/marlow-application';
import { MediaAttachment } from '@org/marlow-domain';
import { RequestError } from 'octokit';
import { mapGitHubError } from './github-error-mapper.js';

/**
 * The endpoint behind `gh pr create --attach`. GitHub does not document it.
 * Observed on 2026-11-30: it takes raw bytes and a classic token with `repo`
 * scope, and answers 201 with `{ "url": … }`.
 */
export const GITHUB_ATTACHMENT_UPLOAD_URL =
  'https://uploads.github.com/user-attachments/assets';

export interface AttachmentUploaderOptions {
  readonly token: string;
  readonly userAgent?: string;
  /** Where the token and file are sent. Override only in tests. */
  readonly uploadUrl?: string;
}

export interface AttachmentUpload {
  /** Who can see the file appears to follow this repository. */
  readonly repositoryId: number;
  readonly media: MediaAttachment;
  readonly body: AsyncIterable<Uint8Array>;
  readonly signal: AbortSignal;
}

/** Uploads a file once and resolves to its GitHub URL. */
export type AttachmentUploader = (upload: AttachmentUpload) => Promise<string>;

const ASSET_URL_PATTERN =
  /^https:\/\/github\.com\/user-attachments\/assets\/[\w-]+$/;

const outcomeUnknown = (message: string, status?: number): GitHubPortError =>
  new GitHubPortError('upload_outcome_unknown', message, { status });

const readJson = async (response: Response): Promise<unknown> => {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
};

const readAssetUrl = (data: unknown): string | undefined => {
  if (typeof data !== 'object' || data === null) return undefined;
  const url: unknown = Reflect.get(data, 'url');
  return typeof url === 'string' && ASSET_URL_PATTERN.test(url)
    ? url
    : undefined;
};

/**
 * Creates an uploader that uses `fetch` instead of Octokit. An attachment can't
 * be deleted, so a retry could leave a second permanent file, and Octokit
 * retried a simulated secondary rate limit even with `retries: 0`. Redirects
 * are never followed, so the token and file only go to `uploadUrl`.
 */
export const createAttachmentUploader =
  ({
    token,
    userAgent = 'marlow',
    uploadUrl = GITHUB_ATTACHMENT_UPLOAD_URL,
  }: AttachmentUploaderOptions): AttachmentUploader =>
  async ({ repositoryId, media, body, signal }) => {
    const url = new URL(uploadUrl);
    url.search = new URLSearchParams({
      name: media.name,
      content_type: media.contentType,
      repository_id: String(repositoryId),
    }).toString();

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          accept: 'application/vnd.github+json',
          // `Bearer` is reported to get a 404 from this endpoint.
          authorization: `token ${token}`,
          'content-length': String(media.size),
          'content-type': 'application/octet-stream',
          'user-agent': userAgent,
        },
        body,
        duplex: 'half',
        redirect: 'manual',
        signal,
      });
    } catch {
      // The raw error is dropped because it could describe the request.
      throw outcomeUnknown('The attachment upload got no response');
    }

    const data = await readJson(response);
    if (response.status === 201) {
      const assetUrl = readAssetUrl(data);
      if (assetUrl !== undefined) return assetUrl;
    }
    // Only a 4xx says that GitHub refused the file.
    if (response.status < 400 || response.status >= 500) {
      throw outcomeUnknown(
        `The attachment upload ended with an unclear response (status ${response.status})`,
        response.status,
      );
    }
    // Reuse the Octokit mapping, so rate limits and token redaction match.
    throw mapGitHubError(
      new RequestError('Attachment upload failed', response.status, {
        request: { method: 'POST', url: uploadUrl, headers: {} },
        response: {
          status: response.status,
          url: uploadUrl,
          headers: Object.fromEntries(response.headers),
          data,
        },
      }),
    );
  };
