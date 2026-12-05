# Tasks

## 1. Corpus and reconciliation engine

- [x] 1.1 Add the synthetic seed for Northshore Retail Co., Lakeside Payments Ltd., and Harbour Distribution Inc., plus a generator that writes stable CSVs under `data/generated/`. Verify with `npm run generate -- --check` after the files are committed.
- [x] 1.2 Implement CSV loading and the reconciliation engine in integer cents (unused seats, missing chargeback, invoice variance, stale subscription, reserved-coverage shortfall) with stable finding ids and evidence row ids. Verify with `npm test` asserting the independent seat, hour, and rate arithmetic, including the no-double-count cases.

## 2. Clerk, memo, and local API

- [x] 2.1 Implement shared tools (`list_findings`, `get_finding`, `draft_memo`), the deterministic memo, and the mock clerk for reclaim, under-invoiced, coverage, and unknown-client questions. Verify with `npm test` that cited totals match the engine and that an unknown client produces no invented amount.
- [x] 2.2 Implement the Bedrock path with Strands Agents, a configurable model id, guardrail attachment, and rejection of model dollar amounts that are not in the tool results. Verify with `npm run typecheck` and a unit test that the dollar guard replaces an out-of-books figure.
- [x] 2.3 Serve the HTTP API and the static console locally, including health, overview, tenant artefacts, finding detail, reconcile, explain, ask, memo download, and audit. Verify by requesting `/api/health` and `/api/overview` against `npm run dev`.

## 3. Operator console

- [x] 3.1 Build the no-login console with the synthetic banner, overview roll-up, tenant artefacts, finding evidence, ask panel (Amazon Bedrock named on screen), and audit view. Verify with Playwright screenshots in `docs/screenshots/` taken against the local server.

## 4. Infrastructure and docs

- [x] 4.1 Add the CDK stack (Lambda, HTTP API, DynamoDB, S3, CloudFront, Bedrock guardrail, least-privilege IAM, throttles) and `.env.example`, with `npm run deploy` as the one command. Verify with `npm run synth` (no AWS deploy).
- [x] 4.2 Write the README, Mermaid architecture diagram and exported PNG, HLD, AI-usage note, cost notes, judge test steps, and submission leftovers including the video script. Verify that the README embeds the screenshots and the diagram PNG.
- [x] 4.3 Add a GitHub Actions workflow that installs, checks generated data, runs tests, and typechecks. Verify the workflow file is present and `npm test` passes locally.

## Workflow follow-up

- Archive the OpenSpec change so the deltas merge into `openspec/specs/`.
- Open the pull request into `main`. Do not deploy to AWS from this environment.
