import {
  DomainError,
  Result,
  createNewPullRequestStackMembers,
  ok,
} from '@org/marlow-domain';
import { PullRequestStack } from '../dtos.js';
import { GitHubRepositoryPort } from '../ports/github-repository.port.js';
import { resolveWritableRepo } from '../resolve-allowed-repo.js';

export interface CreatePullRequestStackInput {
  readonly owner: string;
  readonly repo: string;
  readonly pullNumbers: readonly number[];
}

export const createPullRequestStack =
  (github: GitHubRepositoryPort) =>
  async (
    input: CreatePullRequestStackInput,
  ): Promise<Result<PullRequestStack, DomainError>> => {
    const repo = resolveWritableRepo(input.owner, input.repo);
    if (!repo.ok) return repo;
    const pullNumbers = createNewPullRequestStackMembers(input.pullNumbers);
    if (!pullNumbers.ok) return pullNumbers;
    return ok(
      await github.createPullRequestStack({
        repo: repo.value,
        pullNumbers: pullNumbers.value,
      }),
    );
  };
