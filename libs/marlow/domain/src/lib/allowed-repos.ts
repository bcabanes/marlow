import {
  DOMAIN_ERROR_CODES,
  DomainError,
  domainError,
} from './domain-error.js';
import { RepoRef, repoRefToString } from './repo-ref.js';
import { Result, err, ok } from './result.js';

/** `write` includes read. `read` repositories reject every write. */
export type RepoAccess = 'read' | 'write';

/** A repository Marlow is permitted to broker access to. */
export interface AllowedRepo {
  readonly owner: string;
  readonly repo: string;
  readonly access: RepoAccess;
}

/**
 * The complete, closed allow-list. This is Marlow's core security boundary:
 * any repository not present here must be rejected before GitHub is contacted.
 */
export const ALLOWED_REPOS: readonly AllowedRepo[] = [
  { owner: 'nrwl', repo: 'ocean', access: 'write' },
  { owner: 'nrwl', repo: 'nx', access: 'write' },
  { owner: 'nrwl', repo: 'content-animations', access: 'read' },
  { owner: 'nrwl', repo: 'dpe-tools', access: 'read' },
];

export const listAllowedRepos = (): readonly AllowedRepo[] => ALLOWED_REPOS;

const findAllowedRepo = (ref: RepoRef): AllowedRepo | undefined =>
  ALLOWED_REPOS.find(
    (allowed) =>
      allowed.owner.toLowerCase() === ref.owner.toLowerCase() &&
      allowed.repo.toLowerCase() === ref.repo.toLowerCase(),
  );

export const isRepoAllowed = (ref: RepoRef): boolean =>
  findAllowedRepo(ref) !== undefined;

export const isRepoWritable = (ref: RepoRef): boolean =>
  findAllowedRepo(ref)?.access === 'write';

/**
 * Returns the ref unchanged when it is allowed, or a `RepoNotAllowed` error.
 * Read use cases MUST call this before invoking any GitHub-backed port method.
 */
export const assertRepoAllowed = (
  ref: RepoRef,
): Result<RepoRef, DomainError> =>
  isRepoAllowed(ref)
    ? ok(ref)
    : err(
        domainError(
          DOMAIN_ERROR_CODES.RepoNotAllowed,
          `Repository "${repoRefToString(ref)}" is not in the Marlow allow-list`,
        ),
      );

/**
 * Returns the ref unchanged when it is allowed and writable, or a
 * `RepoNotAllowed` or `RepoReadOnly` error. Write use cases MUST call this
 * before invoking any GitHub-backed port method.
 */
export const assertRepoWritable = (
  ref: RepoRef,
): Result<RepoRef, DomainError> => {
  const allowed = assertRepoAllowed(ref);
  if (!allowed.ok || isRepoWritable(ref)) return allowed;
  return err(
    domainError(
      DOMAIN_ERROR_CODES.RepoReadOnly,
      `Repository "${repoRefToString(ref)}" is read-only in Marlow`,
    ),
  );
};
