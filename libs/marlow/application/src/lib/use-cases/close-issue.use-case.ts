import { DomainError, Result, createIssueNumber, ok } from '@org/marlow-domain';
import { Issue } from '../dtos.js';
import { GitHubRepositoryPort } from '../ports/github-repository.port.js';
import { resolveWritableRepo } from '../resolve-allowed-repo.js';

export interface CloseIssueInput {
  readonly owner: string;
  readonly repo: string;
  readonly issueNumber: number;
}

export const closeIssue =
  (github: GitHubRepositoryPort) =>
  async (input: CloseIssueInput): Promise<Result<Issue, DomainError>> => {
    const repo = resolveWritableRepo(input.owner, input.repo);
    if (!repo.ok) return repo;
    const issueNumber = createIssueNumber(input.issueNumber);
    if (!issueNumber.ok) return issueNumber;
    return ok(
      await github.closeIssue({
        repo: repo.value,
        issueNumber: issueNumber.value,
      }),
    );
  };
