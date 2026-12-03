import {
  DomainError,
  RepoRef,
  Result,
  assertRepoAllowed,
  assertRepoWritable,
  createRepoRef,
} from '@org/marlow-domain';

/**
 * Validates `owner`/`repo` and checks that Marlow may read the repository.
 *
 * Every read use case calls this first, guaranteeing that a disallowed
 * repository is rejected before any GitHub-backed port is invoked.
 */
export const resolveReadableRepo = (
  owner: string,
  repo: string,
): Result<RepoRef, DomainError> => {
  const ref = createRepoRef(owner, repo);
  if (!ref.ok) return ref;
  return assertRepoAllowed(ref.value);
};

/**
 * Validates `owner`/`repo` and checks that Marlow may write to the repository.
 *
 * Every use case that changes anything on GitHub calls this first, so a
 * read-only repository is rejected before any GitHub-backed port is invoked.
 */
export const resolveWritableRepo = (
  owner: string,
  repo: string,
): Result<RepoRef, DomainError> => {
  const ref = createRepoRef(owner, repo);
  if (!ref.ok) return ref;
  return assertRepoWritable(ref.value);
};
