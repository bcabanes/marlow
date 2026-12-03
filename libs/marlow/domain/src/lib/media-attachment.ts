import {
  DOMAIN_ERROR_CODES,
  DomainError,
  domainError,
} from './domain-error.js';
import { Result, err, ok } from './result.js';

/** GitHub's documented limit for an attached image. */
export const MAX_IMAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/**
 * GitHub's documented limit for an attached video when the repository's owner
 * has a paid plan. Only GitHub knows the plan, so it refuses a video over the
 * 10 MB limit for free plans.
 */
export const MAX_VIDEO_ATTACHMENT_BYTES = 100 * 1024 * 1024;

/**
 * How many leading bytes {@link hasMediaSignature} looks at. WebM needs the
 * most, because its document type comes after several other header fields.
 */
export const MEDIA_SIGNATURE_BYTES = 64;

// SVG is left out on purpose: it can carry script.
const CONTENT_TYPE_BY_EXTENSION = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
} as const;

type MediaExtension = keyof typeof CONTENT_TYPE_BY_EXTENSION;
export type MediaContentType =
  (typeof CONTENT_TYPE_BY_EXTENSION)[MediaExtension];

export const isVideoContentType = (
  contentType: MediaContentType,
): contentType is Extract<MediaContentType, `video/${string}`> =>
  contentType.startsWith('video/');

/** The validated name, type and exact size of an image or video to attach. */
export interface MediaAttachment {
  readonly name: string;
  readonly contentType: MediaContentType;
  readonly size: number;
}

// An image's name becomes markdown alt text, so it allows no brackets or newlines.
const NAME_PATTERN = /^\w[\w. -]{0,99}$/;

const isMediaExtension = (value: string): value is MediaExtension =>
  Object.hasOwn(CONTENT_TYPE_BY_EXTENSION, value);

const invalid = (message: string): Result<never, DomainError> =>
  err(domainError(DOMAIN_ERROR_CODES.InvalidMediaAttachment, message));

export const createMediaAttachment = ({
  name,
  size,
}: {
  readonly name: string;
  readonly size: number;
}): Result<MediaAttachment, DomainError> => {
  if (!NAME_PATTERN.test(name)) {
    return invalid(
      'Invalid file name: use up to 100 letters, digits, spaces, "_", "-" or ".", starting with a letter, digit or "_"',
    );
  }
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (!name.includes('.') || !isMediaExtension(extension)) {
    return invalid(
      `Unsupported file type: use ${Object.keys(CONTENT_TYPE_BY_EXTENSION).join(', ')}`,
    );
  }
  const contentType = CONTENT_TYPE_BY_EXTENSION[extension];
  const maxSize = isVideoContentType(contentType)
    ? MAX_VIDEO_ATTACHMENT_BYTES
    : MAX_IMAGE_ATTACHMENT_BYTES;
  if (!Number.isSafeInteger(size) || size < 1 || size > maxSize) {
    return invalid(
      `Invalid file size: ${contentType} must be 1 to ${maxSize} bytes`,
    );
  }
  return ok({ name, contentType, size });
};

const ascii = (bytes: Uint8Array, start: number, end: number): string =>
  String.fromCharCode(...bytes.subarray(start, end));

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean =>
  signature.every((byte, index) => bytes[index] === byte);

/**
 * Whether a file's first bytes match its content type. This catches a renamed
 * text file. It does not prove that the rest of the file is valid, that a
 * browser can play a video, or that the file holds no private data.
 */
export const hasMediaSignature = (
  contentType: MediaContentType,
  head: Uint8Array,
): boolean => {
  switch (contentType) {
    case 'image/png':
      return startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(head, [0xff, 0xd8, 0xff]);
    case 'image/gif':
      return ['GIF87a', 'GIF89a'].includes(ascii(head, 0, 6));
    case 'image/webp':
      return ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP';
    case 'video/mp4':
      // MP4 and MOV share a layout. The brand after `ftyp` tells them apart.
      return (
        head.length >= 12 &&
        ascii(head, 4, 8) === 'ftyp' &&
        ascii(head, 8, 12) !== 'qt  '
      );
    case 'video/quicktime':
      return ascii(head, 4, 12) === 'ftypqt  ';
    case 'video/webm':
      // MKV starts with the same four bytes, but its document type differs.
      return (
        startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]) &&
        ascii(head, 0, MEDIA_SIGNATURE_BYTES).includes('\x42\x82\x84webm')
      );
    default: {
      const _exhaustive: never = contentType;
      return _exhaustive;
    }
  }
};
