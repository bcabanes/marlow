# Marlow API cheat-sheet

Local GitHub broker — least-privilege access to an allow-listed set of private
repositories. JSON only; writes require `{ "confirm": true }` in the body. This
is a generated summary; GET /openapi.json for the full request/response schema.
Writes to a read-only repository return 403 `repo_read_only`; GET /repos lists
the `access` of each repository.

Attachments are the one exception to JSON: send the raw file with the headers
`Marlow-Confirm: true` and `Content-Type: application/octet-stream`, for example
`curl --data-binary @shot.png`. Images can be up to 10 MiB. MP4, MOV and WebM
videos can be up to 100 MiB, or 10 MB if the repository owner has a free plan.
Files over 10 MiB can take 4 minutes, so let the command run longer than that.
A video's `markdown` is a bare URL. Put it in its own paragraph, with a blank
line before and after, or GitHub shows no player. Uploads are permanent.
Never retry after `upload_outcome_unknown` or a dropped connection; ask the
user. Any other error response means nothing was uploaded. A 404 on the returned
`url` is expected when signed out, so never re-upload because of it. Paste
`markdown` only into the repository you uploaded to.

Format: `METHOD path [?query] [body{...}] -> ReturnType`; a `?` suffix marks an
optional field. List endpoints return trimmed `*Summary`/`*ListItem` rows with
no body — fetch a single resource for the full body.

## meta

GET / -> this cheat-sheet (text/markdown)
GET /openapi.json -> OpenAPI 3.1 document
GET /health -> { "status": "ok" }
GET /docs -> 302 to /
GET /help -> 302 to /
GET /routes -> 302 to /
GET /api -> 302 to /
GET /healthz -> 302 to /health

## repositories

GET /repos -> Repository[]
GET /repos/{owner}/{repo}/permissions -> PermissionCheck

## contents

GET /repos/{owner}/{repo}/tree ?ref,recursive -> TreeResult
GET /repos/{owner}/{repo}/contents/{path} ?ref -> FileContents
GET /repos/{owner}/{repo}/search/code ?query,page,perPage -> CodeSearchResult

## commits

GET /repos/{owner}/{repo}/commits ?ref,sha,path,page,perPage -> CommitListItem[]
GET /repos/{owner}/{repo}/commits/{sha} -> CommitDetail
GET /repos/{owner}/{repo}/compare/{basehead} ?page,perPage -> CommitComparison

## issues

GET /repos/{owner}/{repo}/issues ?state,page,perPage -> IssueSummary[]
GET /repos/{owner}/{repo}/issues/{issueNumber} -> Issue
POST /repos/{owner}/{repo}/issues body{confirm,title,body?,labels?} -> Issue
POST /repos/{owner}/{repo}/issues/{issueNumber}/close body{confirm} -> Issue
GET /repos/{owner}/{repo}/issues/{issueNumber}/comments ?page,perPage -> IssueComment[]
POST /repos/{owner}/{repo}/issues/{issueNumber}/comments body{confirm,body} -> IssueComment
PATCH /repos/{owner}/{repo}/issues/{issueNumber} body{confirm,title?,body?,state?,stateReason?} -> Issue
POST /repos/{owner}/{repo}/issues/{issueNumber}/labels body{confirm,labels} -> LabelSet
DELETE /repos/{owner}/{repo}/issues/{issueNumber}/labels/{name} body{confirm} -> LabelSet
POST /repos/{owner}/{repo}/issues/{issueNumber}/assignees body{confirm,assignees} -> AssigneeSet
DELETE /repos/{owner}/{repo}/issues/{issueNumber}/assignees body{confirm,assignees} -> AssigneeSet
PUT /repos/{owner}/{repo}/issues/{issueNumber}/milestone body{confirm,milestone} -> MilestoneResult
DELETE /repos/{owner}/{repo}/issues/{issueNumber}/milestone body{confirm} -> MilestoneResult

## pulls

GET /repos/{owner}/{repo}/pulls ?state,page,perPage -> PullRequestSummary[]
GET /repos/{owner}/{repo}/pulls/{pullNumber} -> PullRequest
POST /repos/{owner}/{repo}/pulls body{confirm,title,head,base,body?,draft?} -> PullRequest
PUT /repos/{owner}/{repo}/pulls/{pullNumber}/merge-async body{confirm,mergeMethod?,mergeAction?,commitTitle?,commitMessage?,expectedHeadSha?} -> AsyncMergeSubmission
GET /repos/{owner}/{repo}/pulls/{pullNumber}/merge-async/{mergeId} -> AsyncMergeResult
POST /repos/{owner}/{repo}/pulls/{pullNumber}/close body{confirm} -> PullRequest
PATCH /repos/{owner}/{repo}/pulls/{pullNumber} body{confirm,title?,body?,base?,draft?} -> PullRequest
GET /repos/{owner}/{repo}/pulls/{pullNumber}/files ?page,perPage -> { files: PullRequestFile[], page, perPage, nextPage }
GET /repos/{owner}/{repo}/pulls/{pullNumber}/commits ?page,perPage -> CommitListItem[]
GET /repos/{owner}/{repo}/pulls/{pullNumber}/comments ?page,perPage -> ReviewComment[]
POST /repos/{owner}/{repo}/pulls/{pullNumber}/comments body{confirm,body,commitId,path,subjectType?,line?,side?,startLine?,startSide?} -> ReviewComment
POST /repos/{owner}/{repo}/pulls/{pullNumber}/comments/{commentId}/replies body{confirm,body} -> ReviewComment
GET /repos/{owner}/{repo}/pulls/{pullNumber}/reviews ?page,perPage -> PullRequestReview[]
POST /repos/{owner}/{repo}/pulls/{pullNumber}/reviews body{confirm,event?,commitId?,body?,comments?} -> PullRequestReview
POST /repos/{owner}/{repo}/pulls/{pullNumber}/labels body{confirm,labels} -> LabelSet
DELETE /repos/{owner}/{repo}/pulls/{pullNumber}/labels/{name} body{confirm} -> LabelSet
POST /repos/{owner}/{repo}/pulls/{pullNumber}/assignees body{confirm,assignees} -> AssigneeSet
DELETE /repos/{owner}/{repo}/pulls/{pullNumber}/assignees body{confirm,assignees} -> AssigneeSet
PUT /repos/{owner}/{repo}/pulls/{pullNumber}/milestone body{confirm,milestone} -> MilestoneResult
DELETE /repos/{owner}/{repo}/pulls/{pullNumber}/milestone body{confirm} -> MilestoneResult

## stacks

GET /repos/{owner}/{repo}/stacks ?pullNumber,page,perPage -> PullRequestStackSummary[]
GET /repos/{owner}/{repo}/stacks/{stackNumber} -> PullRequestStack
POST /repos/{owner}/{repo}/stacks body{confirm,pullNumbers} -> PullRequestStack
POST /repos/{owner}/{repo}/stacks/{stackNumber}/add body{confirm,pullNumbers} -> PullRequestStack
POST /repos/{owner}/{repo}/stacks/{stackNumber}/unstack body{confirm} -> PullRequestStack | no content
PUT /repos/{owner}/{repo}/stacks/{stackNumber}/merge-async body{confirm,mergeMethod?,mergeAction?,commitTitle?,commitMessage?,expectedHeadSha?} -> PullRequestStackMergeResult

## statuses

GET /repos/{owner}/{repo}/commit-status ?ref -> CombinedStatus

## checks

GET /repos/{owner}/{repo}/check-runs ?ref -> CheckRun[]
POST /repos/{owner}/{repo}/check-runs/{checkRunId}/rerequest body{confirm} -> CheckRunRerun
GET /repos/{owner}/{repo}/pulls/{pullNumber}/checks -> { headSha, checkRuns: CheckRun[], combinedStatus }

## attachments

POST /repos/{owner}/{repo}/attachments ?name body<raw file> -> UploadedAttachment
