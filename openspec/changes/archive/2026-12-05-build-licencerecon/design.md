# Design

## Context

Greenfield repository with a one-line README. See proposal.md for why this exists. The hackathon account and the Bedrock call are real in production, but this change does not deploy: the build agent has no AWS credentials. Local runs must still demonstrate the full operator loop.

Constraints that shape the design: us-east-1, no always-on compute, a few dollars a month, least-privilege IAM, configurable low-cost Bedrock model, synthetic data only, and a public no-login demo.

## Goals / Non-Goals

**Goals:**

- One TypeScript codebase shared by unit tests, a local server, and the Lambda handler.
- Reconciliation math in integer cents, stable finding ids, evidence pointing at CSV row ids.
- A tool-using clerk. Production uses Strands Agents with Amazon Bedrock. Local runs without credentials use a deterministic mock on the same tools.
- One CDK command deploys the static console, the API, the corpus bucket, the audit table, and a Bedrock guardrail.
- Judges can check every headline dollar against `data/`.

**Non-Goals:**

- Amazon Bedrock AgentCore, a fourth-tenant upload, and PDF export. They are not described as shipped.
- Writing back to a billing system. Reconciliation is read-only.
- Cognito. Demo mode is open.
- A vector store or Bedrock Knowledge Bases. The findings store is the retrieval layer.

## Decisions

### One package, plain static UI

The repo is a single Node 22 ESM package. The console is static HTML, CSS, and JavaScript with hash routing, served by the local server and by S3 behind CloudFront. No frontend build step and no third-party font or CSS CDN.

Alternative considered: a Vite/React app. Rejected because the deployable artefact would need a build pipeline for a three-screen console, and the hackathon demo does not need a component framework.

### Corpus and engine

`data/seed/demo.json` is the only place numbers are authored. `scripts/generate-data.ts` writes `data/generated/<tenant>/{usage,licences,invoices}.csv`. The engine parses those CSVs. Tests recompute the headline impacts from the raw quantities (seat gap times unit cost, hours times rate) and compare them to the engine, so a generator bug cannot silently agree with itself.

Money is integer cents. A variance inside 5 cents is treated as matched. Seat gaps, missing service chargebacks, invoice variances, stale subscriptions (linked usage amount is zero while the fee is invoiced), and reserved-coverage shortfalls are separate finding types. Coverage premium is not folded into the invoice variance. Subscription rows skip the seat rule. Marketplace rows whose fee is fully invoiced do not also become a variance.

Finding ids are `f-<tenant>-<type>-<key>` so reruns and tests stay stable.

### Clerk

Tools are ordinary functions over the in-memory findings: `list_findings`, `get_finding`, and `draft_memo`. The memo text is rendered from the finding, not from model prose.

- `BEDROCK_MODE=bedrock` (the Lambda default): a Strands `Agent` with `BedrockModel` from `@strands-agents/sdk/models/bedrock`. The model id comes from `BEDROCK_MODEL_ID`. The guardrail id and version are passed on the Bedrock request when the stack created them. If the provider cannot attach a guardrail, the handler calls `ApplyGuardrail` on the operator text and on the model text around the agent call. A Bedrock error is returned to the UI. It is not replaced with the mock.
- `BEDROCK_MODE=mock`, or `auto` when the default AWS credential chain fails: the same tools run under a deterministic planner and composer. The response names Amazon Bedrock, the configured model id, and states that this session is the local mock.

After a live model reply, any dollar amount that is not one of the tool-result figures, finding impacts, or bucket totals causes the handler to discard the prose and show the deterministic answer, with a note that the model introduced a figure that is not in the books. The Bedrock call still happened; the books stay authoritative.

The system prompt forbids real-customer savings claims and tells the model to copy numbers from tool results and to cite finding ids and row ids.

### API and stores

A tiny Node HTTP router serves both `src/local.ts` and `src/lambda.ts`. Findings are recomputed on startup and on `POST /api/reconcile`. Production reconcile reads the corpus from the artefact bucket and falls back to the CSVs bundled in the Lambda asset if the bucket read fails. The audit log is in memory locally and in DynamoDB on-demand in AWS (partition `AUDIT`, sort key time plus id).

### Infrastructure

CDK v2 stack `LicenceRecon` in us-east-1, account from the caller (the intended account is `268874114756`, not hardcoded, so a deploy role in that account works without a code edit):

- Private S3 buckets for the console and the corpus, CloudFront with origin access control, `/api/*` proxied to an HTTP API with caching disabled.
- One Node.js Lambda, reserved concurrency 2, HTTP API throttle 5 rps / burst 10, 15 second timeout, 512 MB.
- DynamoDB on-demand audit table.
- Bedrock guardrail: prompt-injection filter, a denied topic for real-customer claims, a denied topic for investment advice, and anonymisation of email, phone, and address.
- Lambda role can read the corpus bucket, write and query the audit table, invoke the configured foundation model and its `us.` inference profile, and apply that guardrail. No wildcard service access.

Default model id is `amazon.nova-micro-v1:0`. `cdk deploy -c modelId=us.amazon.nova-micro-v1:0` switches to the cross-region inference profile when the account requires it. Both ARNs are granted for the selected id so either form works.

`BucketDeployment` uploads `web/` and `data/generated/`. The Lambda asset copies `data/generated` in an after-bundle hook.

### Demo mode

No authentication. Every API payload and every screen carries `synthetic: true`. The banner copy is fixed: synthetic demo data, fictional tenants, not a customer result.

## Risks / Trade-offs

- [Bedrock model access is not enabled in the account] → Deploy still succeeds. The first live question returns the AWS error and the README's enablement step. Local mock still works.
- [A model invents a dollar amount] → Post-check replaces the prose with the deterministic, cited answer.
- [Public URL can be asked repeatedly] → API throttle, reserved concurrency, and a short max-token cap limit spend. No provisioned throughput.
- [Hackathon credit ends 31 Dec 2026, judging runs to 22 Jan 2027] → Documented as an operator decision. The stack is idle-cheap but this design does not pick a January funding source.
- [Strands SDK is young and large] → Import only the agent, the tool helper, and the Bedrock model. Mock mode does not import the SDK, so unit tests stay offline.
- [CloudFront takes longer to roll out than the API] → README tells the deployer to use the stack output URL, not a guessed domain.
- [Root credentials were observed on a previous machine] → README tells the deployer to use a scoped role and never commit keys. No deploy runs from this change.

## Migration Plan

There is no production predecessor. First deploy is `npm run deploy` after `npx cdk bootstrap aws://ACCOUNT/us-east-1`. Rollback is `npx cdk destroy LicenceRecon`. The corpus is synthetic, so destroy deletes no customer data. Audit rows are demo records only.

Local rollback is not applicable. `npm test` and `npm run dev` do not touch AWS.

## Open Questions

- Which credit keeps the idle stack up from 1 Jan 2027 through 22 Jan 2027. This does not change the design; it is a billing choice for the account owner.
- Whether the Devpost gallery and the YouTube upload are done by the account owner after the public URL exists. The repo includes the script outline and the screenshot set either way.
