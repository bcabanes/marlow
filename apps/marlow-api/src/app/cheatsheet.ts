import { Endpoint, bodySchemas, endpoints, parameters } from './openapi.js';

/**
 * Renders the terse agent cheat-sheet from the same `endpoints` table that
 * builds the OpenAPI document, so the two can never drift. The cheat-sheet is
 * meant to live in an agent's always-loaded instructions, sparing it the cost
 * of fetching the full `/openapi.json` for routine calls.
 *
 * `cheatsheet.spec.ts` asserts the committed `docs/agent-cheatsheet.md` equals
 * this output. To regenerate after changing `endpoints`, copy this output into
 * that file (the failing test prints the diff).
 */

const PREAMBLE: readonly string[] = [
  '# Marlow API cheat-sheet',
  '',
  'Local GitHub broker — least-privilege access to an allow-listed set of private',
  'repositories. JSON only; writes require `{ "confirm": true }` in the body. This',
  'is a generated summary; GET /openapi.json for the full request/response schema.',
  'Writes to a read-only repository return 403 `repo_read_only`; GET /repos lists',
  'the `access` of each repository.',
  '',
  'Attachments are the one exception to JSON: send the raw file with the headers',
  '`Marlow-Confirm: true` and `Content-Type: application/octet-stream`, for example',
  '`curl --data-binary @shot.png`. Images can be up to 10 MiB. MP4, MOV and WebM',
  'videos can be up to 100 MiB, or 10 MB if the repository owner has a free plan.',
  'Files over 10 MiB can take 4 minutes, so let the command run longer than that.',
  "A video's `markdown` is a bare URL. Put it in its own paragraph, with a blank",
  'line before and after, or GitHub shows no player. Uploads are permanent.',
  'Never retry after `upload_outcome_unknown` or a dropped connection; ask the',
  'user. Any other error response means nothing was uploaded. A 404 on the returned',
  '`url` is expected when signed out, so never re-upload because of it. Paste',
  '`markdown` only into the repository you uploaded to.',
  '',
  'Format: `METHOD path [?query] [body{...}] -> ReturnType`; a `?` suffix marks an',
  'optional field. List endpoints return trimmed `*Summary`/`*ListItem` rows with',
  'no body — fetch a single resource for the full body.',
];

const formatLine = (endpoint: Endpoint): string => {
  const segments: string[] = [endpoint.method.toUpperCase(), endpoint.path];

  const query = (endpoint.params ?? [])
    .map((name) => parameters[name])
    .filter((parameter) => parameter.in === 'query')
    .map((parameter) => parameter.name);
  if (query.length) segments.push(`?${query.join(',')}`);

  if (endpoint.body) {
    const schema = bodySchemas[endpoint.body];
    const required = new Set<string>(schema.required);
    const keys = Object.keys(schema.properties).map((key) =>
      required.has(key) ? key : `${key}?`,
    );
    segments.push(`body{${keys.join(',')}}`);
  }

  if (endpoint.rawBody) segments.push('body<raw file>');

  segments.push('->', endpoint.returns);
  return segments.join(' ');
};

/** Build the markdown cheat-sheet for every Marlow route. */
export const buildCheatSheet = (): string => {
  const lines: string[] = [...PREAMBLE];
  let currentTag: string | null = null;
  for (const endpoint of endpoints) {
    if (endpoint.tag !== currentTag) {
      lines.push('', `## ${endpoint.tag}`, '');
      currentTag = endpoint.tag;
    }
    lines.push(formatLine(endpoint));
  }
  return `${lines.join('\n')}\n`;
};
