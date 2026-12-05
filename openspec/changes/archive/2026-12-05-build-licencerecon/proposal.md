# Proposal

## Why

Managed service providers reconcile AWS usage, software-licence entitlements, and client invoices by hand. Unused seats and unbilled usage leak margin, and a generic cost chatbot does not show the math. LicenceRecon is Cubiczan LLC's Track 1 entry for the AWS MSP AI Hackathon: an internal FinOps clerk that computes those mismatches deterministically and lets an operator ask questions in plain English, with every dollar cited back to a source row.

## What Changes

- Add a deterministic reconciliation engine over three synthetic MSP tenants (retail, payments, distribution) that emits typed findings for unused licences, invoice-to-usage gaps, missing chargebacks, stale subscriptions, and reserved-coverage shortfalls.
- Add an operator console with a no-login demo mode, a persistent synthetic-data banner, finding evidence, a chargeback memo, and an audit trail of agent tool calls.
- Add a clerk that answers operator questions through Amazon Bedrock at runtime (Strands Agents tools over the findings store, Guardrails on the production path). Local runs without AWS credentials use a mock model behind the same tool loop. Dollar amounts are copied from findings, never invented.
- Add CDK infrastructure (Lambda, HTTP API, DynamoDB, S3, CloudFront, Bedrock Guardrail, least-privilege IAM) deployable with one command to us-east-1, plus tests, CI, HLD, architecture diagram, and Playwright screenshots.
- Demo data is fully synthetic, generated from a checked-in seed, and labelled as such. No live AWS deploy from this repository's build agent.

## Capabilities

### New Capabilities

- `licence-reconciliation`: Load usage, licence, and invoice artefacts and emit stable, cited findings whose dollar impacts are reproducible from the seed.
- `operator-console`: Multi-tenant demo console for overview, tenant artefacts, finding evidence, memos, and the audit log, with no login required.
- `clerk-answers`: Plain-English explain and ask flows that call tools over the findings store, cite source rows, and use Amazon Bedrock in production with a local mock fallback.

### Modified Capabilities

- None. This is a new system.

## Impact

- New TypeScript application, static frontend, CDK app, `data/` seed and generated CSVs, `docs/` (HLD, architecture, screenshots, submission notes), and GitHub Actions CI.
- Runtime dependencies: AWS Lambda, API Gateway, DynamoDB, S3, CloudFront, Amazon Bedrock, Bedrock Guardrails, and the Strands Agents TypeScript SDK.
- No secrets in the repo. Deploy is documented and not executed here. Idle cost target is a few dollars a month with no always-on compute.
