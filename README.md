# LicenceRecon

The MSP clerk that reconciles licences, usage, and invoices.

LicenceRecon is an internal FinOps console for a managed service provider. It loads AWS usage, software-licence entitlements, and the MSP's own client invoices for several managed tenants, runs a deterministic reconciliation, and lets an operator ask questions in plain English. Every dollar is computed from the source rows. Amazon Bedrock explains those rows. It does not invent the amounts.

This is Cubiczan LLC's entry for the [AWS MSP AI Hackathon](https://aws-agentic-msp.devpost.com/), Track 1, Run Your MSP Better. It was built new for the submission window. All tenants and figures are synthetic.

## What the bundled demo shows

Period: **November 2026**. Three fictional tenants. Seven findings. The totals below are the engine's output for `data/generated/` and are covered by `npm test`.

| Bucket | Amount | What it is |
| --- | ---: | --- |
| Reclaimable licences | $1,688.00 | Unused or idle entitlements the MSP can stop paying for |
| Under-invoiced usage | $500.80 | AWS cost with no matching invoice line, or an invoice below cost |
| Reserved-coverage premium | $233.60 | On-demand hours that a reservation would have covered. Not an invoice gap |
| **Flagged in the demo books** | **$2,422.40** | Sum of the three buckets |

The planted rows:

- **Northshore Retail Co.** (retail, account `111122223333`). Microsoft 365 Business Standard: 120 seats purchased, 84 active, $22.00 a seat. Reclaim **$792.00** (36 × $22.00). Amazon S3 storage $80.00 plus requests $12.00 have no invoice line. Missing chargeback **$92.00**.
- **Lakeside Payments Ltd.** (payments, account `222233334444`). Paytoken: 50 purchased, 31 active, $8.00. Reclaim **$152.00**. Amazon RDS `db.m5.large`: 1,460 reserved hours at $0.12 and 1,460 on-demand hours at $0.28, unblended cost **$584.00**. The invoice passes through only the reserved portion, **$175.20**, so the client is under-invoiced by **$408.80**. The avoidable on-demand premium is **$233.60** (1,460 × $0.16). At 730 hours per reservation-month that is **2** more reservations. Those two findings are different money and are not added together.
- **Harbour Distribution Inc.** (distribution, account `333344445555`). Routeboard WMS Connector, a fictional Marketplace subscription, recorded 0 API calls and is still invoiced at **$480.00**. Yard scanner: 40 purchased, 18 active, $12.00. Reclaim **$264.00**.

Matched rows (EC2, data transfer, CloudWatch, counter seats, Vault HSM support) produce no finding. A five-cent tolerance absorbs rounding.

## Architecture

```mermaid
flowchart TB
  operator["MSP operator browser"]
  cf["Amazon CloudFront"]
  operator --> cf
  cf --> site["Amazon S3<br/>static console"]
  cf -->|"/api/*"| api["Amazon API Gateway<br/>HTTP API"]
  api --> fn["AWS Lambda<br/>reconcile and clerk"]
  fn --> corpus["Amazon S3<br/>usage, licences, invoices"]
  fn --> audit["Amazon DynamoDB<br/>audit log"]
  fn --> strands["Strands Agents<br/>list findings, evidence, memo"]
  strands --> bedrock["Amazon Bedrock<br/>Nova Micro"]
  bedrock --> guard["Amazon Bedrock Guardrails"]
```

![LicenceRecon architecture](docs/architecture.png)

The same diagram is in [docs/architecture.mmd](docs/architecture.mmd) and [docs/HLD.md](docs/HLD.md).

Amazon Bedrock is the required AWS AI service and it is called at runtime. The Strands Agents SDK (`@strands-agents/sdk`) owns the tool loop: `list_findings`, `get_finding`, and `draft_memo`. The model id is `BEDROCK_MODEL_ID` (default `amazon.nova-micro-v1:0`). A Bedrock Guardrail is created by the stack and attached to the Converse request. Its denied topic blocks claims about a real company outside the three fictional tenants. It does not block questions about those demo books. Every model turn is also prefixed with “From these synthetic demo books only”, which is what the live guardrail already allows. If a draft is still held, the API shows the cited books instead. Dollar amounts that are not in the tool results are discarded the same way. Redeploying this stack publishes guardrail version 2. The console renders `**bold**` and lists in Bedrock answers, and shows any HTML in the answer as text.

There is no always-on compute. Lambda reserved concurrency is 2. The HTTP API is throttled to 5 requests per second, burst 10.

## Run locally

Requires Node.js 22. No AWS credentials and no Bedrock model access.

```bash
npm ci
npm run generate -- --check
npm test
npm run dev
```

Open http://127.0.0.1:4173. There is no login. The banner on every screen says the data is synthetic.

With no credentials, `BEDROCK_MODE` defaults to `auto` and the clerk answers through the same tools with a deterministic mock. The answer is labelled `Local mock — no AWS credentials. Production calls Amazon Bedrock.` Set `BEDROCK_MODE=bedrock` only when credentials and model access are present. In that mode a Bedrock error is shown. It is not replaced by the mock.

Copy [.env.example](.env.example) to `.env` if you want to override the model id or the port. The local server reads the process environment. It does not load `.env` by itself.

```bash
BEDROCK_MODE=mock npm run dev
```

## Deploy

This repository was not deployed from the build environment. Deploy from a machine that has credentials for the target account. The hackathon account is **268874114756**, region **us-east-1**. Do not deploy with the account root user. No secrets belong in the repo or in the shell history.

Prerequisites:

1. Node.js 22.
2. AWS credentials for the deploying principal, with permission to deploy this CDK stack (CloudFormation, S3, IAM, Lambda, API Gateway, DynamoDB, CloudFront, CloudWatch Logs, Bedrock).
3. `AWS_REGION=us-east-1`, or an AWS config profile whose region is us-east-1. The stack hard-codes us-east-1.
4. Amazon Bedrock model access enabled for Amazon Nova Micro in us-east-1.
5. The CDK bootstrap stack, once per account and region.

```bash
npm ci
npm run generate -- --check
export AWS_REGION=us-east-1
export CDK_DEFAULT_ACCOUNT=268874114756
npx cdk bootstrap aws://268874114756/us-east-1
npm run deploy -- -c modelId=amazon.nova-micro-v1:0
```

`npm run deploy` is `cdk deploy --all --require-approval never`. The only parameter is the CDK context key `modelId`.

If the account rejects the foundation-model id and requires a cross-region inference profile, redeploy with:

```bash
npm run deploy -- -c modelId=us.amazon.nova-micro-v1:0
```

The Lambda role is granted both the foundation model and the `us.` inference profile for whichever id you pass. Leave the default unless invoke fails with an inference-profile error.

Stack outputs:

| Output | Use |
| --- | --- |
| `LicenceRecon.DemoUrl` | Public console. Give this URL to judges. No login. |
| `LicenceRecon.ApiUrl` | Direct HTTP API, same routes under `/api`. |
| `LicenceRecon.ArtefactBucketName` | Synthetic CSVs, prefix `corpus/`. |
| `LicenceRecon.GuardrailId` | Bedrock Guardrail attached to the clerk. |
| `LicenceRecon.ModelId` | Model id the Lambda will call. |

The first CloudFront deploy takes a few minutes. Use the `DemoUrl` output. Do not guess the domain.

Tear down, when judging is over:

```bash
npx cdk destroy LicenceRecon
```

Buckets and the audit table are destroyed with the stack. The corpus is synthetic.

`npm run synth` renders the CloudFormation template locally and does not call AWS.

## Testing for judges

No login. No password. All figures are synthetic demo data, not a customer result.

1. Open `LicenceRecon.DemoUrl` (or http://127.0.0.1:4173 if you are running locally).
2. Confirm the banner: **Synthetic demo data — fictional tenants, not a customer result**.
3. On the overview, confirm **$1,688.00** reclaimable, **$500.80** under-invoiced, **$233.60** coverage premium, and **7** findings.
4. Open **Northshore Retail Co.** Confirm the usage, licence, and invoice tables. Open **36 unused Microsoft 365 Business Standard seats** and check the formula: 36 × $22.00 = **$792.00**, with `lic_ns_m365` and `inv_ns_m365` as evidence.
5. Choose **Explain with Amazon Bedrock**. On a deployed stack the chip says **Live Amazon Bedrock**. Locally it says the session is the mock. Either way the dollars match the finding.
6. Open **Ask** and submit:
   - `Which licences can we reclaim this month?`
   - `Which client is under-invoiced?`
7. Download the memo from a finding. It is plain text, labelled synthetic, and it does not write to a billing system.
8. Open **Audit** and confirm the tool calls (`list_findings`, `get_finding`).
9. Optional: recompute a row from [data/generated/](data/generated/). `npm test` does this already.

Suggested prompts are also buttons on the Ask page.

## Cost

Idle cost is a few cents a month: S3 storage for the console and the CSVs, and nothing else while nobody calls the API. Lambda, HTTP API, and on-demand DynamoDB have no standing charge. There is no NAT gateway, no provisioned concurrency, and no provisioned Bedrock throughput.

A month of judging traffic (a few hundred page views and a few hundred clerk questions) should land around **$1–3**.

Worked Bedrock example using the Nova Micro on-demand rates published by AWS ($0.035 per 1M input tokens and $0.14 per 1M output tokens, from the [Nova Micro on-demand inference post](https://aws.amazon.com/blogs/machine-learning/cost-efficient-custom-text-to-sql-using-amazon-nova-micro-and-amazon-bedrock-on-demand-inference/), 16 April 2026): 300 questions × about 4,000 input tokens and 500 output tokens is about **$0.06**. Guardrails are billed per text unit on the [Bedrock pricing page](https://aws.amazon.com/bedrock/pricing/). At this volume they stay well under a dollar. Confirm both rates before a large run. They move.

Other us-east-1 list prices used for the estimate, not a quote: HTTP API about $1.00 per million requests, Lambda's monthly free tier then $0.20 per million requests and $0.0000166667 per GB-second, DynamoDB on-demand about $1.25 per million writes and $0.25 per million reads, S3 Standard about $0.023 per GB-month.

The $200 hackathon credit on account `268874114756` expires **31 December 2026, 11:59 pm PT**. Judging runs through **22 January 2027**. Keeping the idle stack up in January is an account-owner decision and is not covered by this credit. The stack is cheap enough that the decision is about which credit may be used, not about a large bill. This project does not spend any other credit.

## Screenshots

Taken with Playwright on 11 December 2026 against the live deployment at https://d2q5we7ekw30el.cloudfront.net (Amazon Bedrock, `amazon.nova-micro-v1:0`, guardrail attached). All data is synthetic. `npm run screenshots` regenerates the same set against a local run with the Bedrock mock.

### 1. Overview

![Overview of three tenants and the November roll-up](docs/screenshots/01-overview.png)

### 2. Northshore reconciliation

![Northshore usage, licences, and invoice](docs/screenshots/02-tenant-northshore.png)

### 3. Finding, evidence, and explanation

![Microsoft 365 finding with formula, evidence, and a Bedrock explanation](docs/screenshots/03-finding-detail.png)

### 4. Ask

![Ask panel citing reclaimable licences](docs/screenshots/04-bedrock-ask.png)

![Ask panel citing the under-invoiced client](docs/screenshots/07-bedrock-ask-under-invoiced.png)

### 5. Architecture

![Architecture diagram](docs/screenshots/05-architecture.png)

### 6. Audit

![Audit log of tool calls](docs/screenshots/06-audit.png)

## Tests and CI

```bash
npm test
npm run typecheck
npm run generate -- --check
```

`npm test` covers the reconciliation arithmetic (independent of the engine's own helpers), the no-double-count rules, the mock clerk, the dollar guard, the memo, and the local HTTP API. GitHub Actions runs the same three commands on push and pull request. See [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Project layout

| Path | What it is |
| --- | --- |
| `data/seed/demo.json` | The only place numbers are authored |
| `data/generated/` | CSVs the engine reads. Regenerated by `npm run generate` |
| `src/engine/` | Reconciliation |
| `src/clerk/` | Tools, mock, Bedrock via Strands, dollar guard, memo |
| `src/local.ts` | Local server |
| `src/lambda.ts` | API Gateway handler. Reads S3, falls back to the bundled CSVs, writes the audit to DynamoDB |
| `web/` | Static console |
| `infra/` | CDK stack `LicenceRecon` |
| `docs/HLD.md` | High-level design |
| `docs/SUBMISSION.md` | Devpost field draft, video script, leftovers |
| `docs/AI-USAGE.md` | How AI was used to build this, and how it runs |

## Not in this version

Amazon Bedrock AgentCore, operator upload of a fourth tenant, and PDF export are not built and are not part of the submission claim. The demo never writes back to a billing system.
