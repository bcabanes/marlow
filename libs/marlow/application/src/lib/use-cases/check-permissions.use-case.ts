import { DomainError, Result, isRepoWritable, ok } from '@org/marlow-domain';
import { PermissionCheck } from '../dtos.js';
import { GitHubRepositoryPort } from '../ports/github-repository.port.js';
import { resolveReadableRepo } from '../resolve-allowed-repo.js';

export interface CheckPermissionsInput {
  readonly owner: string;
  readonly repo: string;
}

export const checkPermissions =
  (github: GitHubRepositoryPort) =>
  async (
    input: CheckPermissionsInput,
  ): Promise<Result<PermissionCheck, DomainError>> => {
    const repo = resolveReadableRepo(input.owner, input.repo);
    if (!repo.ok) return repo;
    const permissions = await github.checkPermissions(repo.value);
    return ok(
      isRepoWritable(repo.value)
        ? permissions
        : { ...permissions, canWrite: false, canAdmin: false },
    );
  };
