import { describe, expect, it } from 'vitest';
import {
  MAX_IMAGE_ATTACHMENT_BYTES,
  MAX_VIDEO_ATTACHMENT_BYTES,
  createMediaAttachment,
  hasMediaSignature,
} from './media-attachment.js';
import {
  ALLOWED_REPOS,
  assertRepoAllowed,
  assertRepoWritable,
  createFilePath,
  createAsyncMergeId,
  createCheckRunId,
  createCompareRange,
  createGitRef,
  createGitSha,
  createIssueNumber,
  createPullRequestNumber,
  createNewPullRequestStackMembers,
  createPullRequestStackAdditions,
  createPullRequestStackNumber,
  createReviewCommentId,
  createRepoRef,
  isRepoAllowed,
  repoRefToString,
} from '../index.js';

const unwrap = <T>(result: { ok: boolean; value?: T }): T => {
  if (!result.ok) throw new Error('expected ok result');
  return result.value as T;
};

describe('createRepoRef', () => {
  it('accepts a well-formed owner/repo', () => {
    const result = createRepoRef('nrwl', 'nx');
    expect(result.ok).toBe(true);
    expect(repoRefToString(unwrap(result))).toBe('nrwl/nx');
  });

  it.each([
    ['-bad', 'nx', 'leading hyphen owner'],
    ['nrwl', '..', 'reserved repo name'],
    ['has space', 'nx', 'space in owner'],
    ['nrwl', 'has/slash', 'slash in repo'],
  ])('rejects %s/%s (%s)', (owner, repo) => {
    const result = createRepoRef(owner, repo);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid_repo_ref');
  });
});

describe('allow-list (security boundary)', () => {
  it('exposes exactly the permitted repositories and their access', () => {
    expect(
      ALLOWED_REPOS.map((r) => `${r.owner}/${r.repo}:${r.access}`),
    ).toEqual([
      'nrwl/ocean:write',
      'nrwl/nx:write',
      'nrwl/content-animations:read',
      'nrwl/dpe-tools:read',
    ]);
  });

  it.each(['content-animations', 'DPE-Tools'])(
    'allows reads but rejects writes on %s',
    (repo) => {
      const ref = unwrap(createRepoRef('nrwl', repo));
      expect(assertRepoAllowed(ref).ok).toBe(true);
      const writable = assertRepoWritable(ref);
      expect(writable.ok).toBe(false);
      if (!writable.ok) expect(writable.error.code).toBe('repo_read_only');
    },
  );

  it('allows writes on a writable repo and rejects them off the list', () => {
    expect(assertRepoWritable(unwrap(createRepoRef('NRWL', 'Nx'))).ok).toBe(
      true,
    );
    const unknown = assertRepoWritable(
      unwrap(createRepoRef('nrwl', 'secret-repo')),
    );
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe('repo_not_allowed');
  });

  it('allows permitted repos case-insensitively', () => {
    expect(isRepoAllowed(unwrap(createRepoRef('NRWL', 'Nx')))).toBe(true);
    expect(isRepoAllowed(unwrap(createRepoRef('nrwl', 'ocean')))).toBe(true);
  });

  it('rejects repositories that are not on the list', () => {
    const ref = unwrap(createRepoRef('nrwl', 'secret-repo'));
    expect(isRepoAllowed(ref)).toBe(false);
    const asserted = assertRepoAllowed(ref);
    expect(asserted.ok).toBe(false);
    if (!asserted.ok) expect(asserted.error.code).toBe('repo_not_allowed');
  });
});

describe('git primitives', () => {
  it('accepts valid refs and shas', () => {
    expect(createGitRef('main').ok).toBe(true);
    expect(createGitRef('release/1.x').ok).toBe(true);
    expect(createGitSha('a'.repeat(40)).ok).toBe(true);
    expect(createGitSha('abc1234').ok).toBe(true);
  });

  it.each(['', '..', 'feature branch', 'bad~ref', '/leading', 'trailing.lock'])(
    'rejects invalid git ref %j',
    (value) => {
      expect(createGitRef(value).ok).toBe(false);
    },
  );

  it.each(['', 'xyz', 'abc', 'g'.repeat(40)])(
    'rejects invalid sha %j',
    (value) => {
      expect(createGitSha(value).ok).toBe(false);
    },
  );
});

describe('file paths', () => {
  it('accepts repo-relative paths', () => {
    expect(createFilePath('src/index.ts').ok).toBe(true);
  });

  it.each(['', '/etc/passwd', '../secrets', 'a/../b', 'a//b', 'a\\b'])(
    'rejects traversal or malformed path %j',
    (value) => {
      expect(createFilePath(value).ok).toBe(false);
    },
  );
});

describe('issue and pull request numbers', () => {
  it('accepts positive integers', () => {
    expect(createIssueNumber(1).ok).toBe(true);
    expect(createPullRequestNumber(42).ok).toBe(true);
    expect(createPullRequestStackNumber(7).ok).toBe(true);
    expect(createReviewCommentId(555).ok).toBe(true);
    expect(createCheckRunId(399444496).ok).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects %j', (value) => {
    expect(createIssueNumber(value).ok).toBe(false);
    expect(createPullRequestNumber(value).ok).toBe(false);
    expect(createPullRequestStackNumber(value).ok).toBe(false);
    expect(createReviewCommentId(value).ok).toBe(false);
    expect(createCheckRunId(value).ok).toBe(false);
  });
});

describe('asynchronous merge IDs', () => {
  it('accepts UUIDs and rejects arbitrary strings', () => {
    expect(createAsyncMergeId('630b9d5e-3f2a-4f7e-8b0c-2d5f9a8c1e42').ok).toBe(
      true,
    );
    expect(createAsyncMergeId('not-a-uuid').ok).toBe(false);
  });
});

describe('pull request stack members', () => {
  it('accepts unique ordered members with operation-specific cardinality', () => {
    expect(createNewPullRequestStackMembers([101, 102]).ok).toBe(true);
    expect(createPullRequestStackAdditions([103]).ok).toBe(true);
  });

  it('rejects duplicate, missing, and oversized member sets', () => {
    expect(createNewPullRequestStackMembers([101]).ok).toBe(false);
    expect(createNewPullRequestStackMembers([101, 101]).ok).toBe(false);
    expect(createPullRequestStackAdditions([]).ok).toBe(false);
    expect(
      createPullRequestStackAdditions(
        Array.from({ length: 101 }, (_, index) => index + 1),
      ).ok,
    ).toBe(false);
  });
});

describe('createCompareRange', () => {
  it('splits BASE...HEAD into two refs, keeping slashes in branch names', () => {
    expect(unwrap(createCompareRange('main...feat/compare'))).toEqual({
      base: 'main',
      head: 'feat/compare',
    });
  });

  it.each(['main', 'main..feat', 'a...b...c', '...main'])(
    'rejects %j as a compare range',
    (value) => {
      const result = createCompareRange(value);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(['invalid_compare_range', 'invalid_git_ref']).toContain(
          result.error.code,
        );
      }
    },
  );

  it('rejects a cross-repository side', () => {
    const result = createCompareRange('octocat:main...nrwl:feature');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid_git_ref');
  });
});

describe('createMediaAttachment', () => {
  it.each([
    ['a.png', 'image/png'],
    ['Before After.JPG', 'image/jpeg'],
    ['a.b.jpeg', 'image/jpeg'],
    ['_a-1.gif', 'image/gif'],
    ['a.webp', 'image/webp'],
    ['a.mp4', 'video/mp4'],
    ['a.MOV', 'video/quicktime'],
    ['a.webm', 'video/webm'],
  ])('accepts %s as %s', (name, contentType) => {
    expect(createMediaAttachment({ name, size: 1 })).toEqual({
      ok: true,
      value: { name, contentType, size: 1 },
    });
  });

  it.each([
    '',
    'png',
    'a.svg',
    'a.mkv',
    'a.toString',
    '../a.png',
    'a].png',
    'a\n.png',
    'a.png\n',
    `${'a'.repeat(97)}.png`,
  ])('rejects the name %j', (name) => {
    expect(createMediaAttachment({ name, size: 1 }).ok).toBe(false);
  });

  it.each([0, -1, 1.5, Number.NaN, MAX_IMAGE_ATTACHMENT_BYTES + 1])(
    'rejects the size %d',
    (size) => {
      expect(createMediaAttachment({ name: 'a.png', size }).ok).toBe(false);
    },
  );

  it.each(['a.mp4', 'a.mov', 'a.webm'])(
    'uses the video size limit for %s',
    (name) => {
      const size = MAX_VIDEO_ATTACHMENT_BYTES;
      expect(createMediaAttachment({ name, size }).ok).toBe(true);
      expect(createMediaAttachment({ name, size: size + 1 }).ok).toBe(false);
    },
  );
});

describe('hasMediaSignature', () => {
  it('rejects a truncated signature', () => {
    expect(
      hasMediaSignature('image/png', new Uint8Array([0x89, 0x50, 0x4e])),
    ).toBe(false);
    expect(hasMediaSignature('image/webp', new Uint8Array())).toBe(false);
    expect(hasMediaSignature('video/webm', new Uint8Array())).toBe(false);
    expect(
      hasMediaSignature(
        'video/mp4',
        new Uint8Array([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70]),
      ),
    ).toBe(false);
  });
});
