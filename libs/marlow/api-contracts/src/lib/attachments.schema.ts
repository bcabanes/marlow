import { z } from 'zod';

/** Query parameters for uploading an attachment. Any other parameter is ignored. */
export const uploadAttachmentQuerySchema = z.object({
  name: z.string().min(1),
});
export type UploadAttachmentQuery = z.infer<typeof uploadAttachmentQuerySchema>;

/**
 * Headers for uploading an attachment. The body is the raw file, so there is no JSON
 * to hold `confirm`; `Marlow-Confirm: true` takes its place. The size is
 * checked before the body is read, so `Content-Length` is required.
 */
export const uploadAttachmentHeadersSchema = z.object({
  'marlow-confirm': z.literal('true'),
  'content-type': z.literal('application/octet-stream'),
  'content-length': z.string().regex(/^\d+$/).transform(Number),
});
export type UploadAttachmentHeaders = z.infer<
  typeof uploadAttachmentHeadersSchema
>;
