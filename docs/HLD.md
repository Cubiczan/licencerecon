# LicenceRecon — high-level design

Status: v1, built for the AWS MSP AI Hackathon, Track 1. Owner: Cubiczan LLC. Region: us-east-1.

The diagram below is also [docs/architecture.png](architecture.png).

![Architecture](architecture.png)

## 1. Purpose

Managed service providers bill clients from three artefacts that drift apart: AWS usage, software-licence entitlements (seats, reservations, Marketplace subscriptions), and the MSP's own invoice. Unused seats and unbilled usage leak margin, and a spreadsheet pass is slow and easy to mis-add.

LicenceRecon is an internal operator console. It reconciles those three artefacts per managed tenant and lets the operator ask questions in plain English. The dollar amounts are computed by a deterministic engine. Amazon Bedrock, through a Strands agent, explains the findings and must cite the source rows. The product does not post an invoice, change a subscription, or call a billing API.

The v1 corpus is synthetic and labelled as such on every screen and in every API payload. The design below is how the same shape would run for a real MSP. The demo does not pretend the tenants are customers.

## 2. Components

| Component | Responsibility |
| --- | --- |
| Static console (`web/`) | Overview, tenant artefacts, finding evidence, Ask, Audit. No build step. No third-party CDN. |
| Amazon CloudFront | One public HTTPS origin. Default behaviour serves the console from S3. `/api/*` is proxied to API Gateway with caching disabled. |
| Amazon S3 (site) | Private bucket, origin access control, TLS-only. |
| Amazon S3 (corpus) | Private bucket. Prefix `corpus/` holds the usage, licence, and invoice CSVs plus `tenants.json`. |
| Amazon API Gateway HTTP API | Public API in front of one Lambda. Throttled at 5 rps, burst 10. CORS is open so the raw API URL can be called during a review. |
| AWS Lambda | Loads the corpus, runs reconciliation, serves the API, and runs the clerk. 512 MB, 20 second timeout, reserved concurrency 2. Node.js 22. |
| Amazon DynamoDB | On-demand table. One partition, `AUDIT`, sort key time plus id. Audit rows only. Findings are recomputed, not stored as the source of truth. |
| Strands Agents | Tool loop inside the Lambda: `list_findings`, `get_finding`, `draft_memo`. |
| Amazon Bedrock | Nova Micro by default (`amazon.nova-micro-v1:0`). Model id is an environment variable, set from CDK context `modelId`. Temperature 0, max 700 output tokens. |
| Amazon Bedrock Guardrails | Prompt-injection filter, denied topic for real-company claims outside the three fictional tenants, denied topic for investment advice, anonymise email, phone, and address. The stack publishes version 2 of this guardrail. Attached on the Converse request via `guardrailConfig`. |
| CloudWatch Logs | Lambda log group, one week retention. |

Locally, the same Lambda code path runs as a Node server. The corpus is read from `data/generated/`. The audit log stays in memory. If AWS credentials are absent, the clerk uses a deterministic mock on the same tool shapes and says so. Production sets `BEDROCK_MODE=bedrock` and does not fall back.

## 3. Tenancy

A tenant is one managed client: a display name, a vertical, and one obviously fake AWS account id in the demo (`111122223333`, `222233334444`, `333344445555`).

Every usage, licence, and invoice row carries `tenant_id`. Findings carry `tenantId`. The overview rolls findings up by tenant and by direction (reclaim, under-invoiced, over-invoiced, coverage).

For a real MSP the same key becomes the customer's AWS account id. One S3 prefix and one DynamoDB partition key per account. The demo uses a shared corpus bucket and a shared audit table because the data is synthetic and the operator is the MSP, not the client. A production rollout would add a tenant boundary in IAM (see section 6) before any real CUR file landed in the bucket.

The console has no per-user login in v1. It is an internal tool with a shared demo mode. That is acceptable for the synthetic hackathon deployment and is called out as a rollout step, not as the production identity model.

## 4. Data flow

1. The generator writes CSVs from `data/seed/demo.json`. The seed is the only authored source of numbers. Deploy uploads `data/generated/` to `s3://<corpus>/corpus/`.
2. An operator opens the console. CloudFront serves `index.html`. The page calls `GET /api/overview`.
3. Lambda lists the corpus prefix and parses the CSVs. If the bucket read fails, it uses the CSVs bundled in the deployment package and logs the fallback. The response includes `source` so the operator can see which one it was.
4. `reconcile()` returns findings. The API returns them with evidence: source file, row id, line number, and the fields that entered the formula. Money is integer cents end to end.
5. `POST /api/reconcile` reloads the corpus and recomputes. It does not accept a dollar amount from the client.
6. `POST /api/explain` and `POST /api/ask` start a Strands agent. The agent must call a tool before the books will stand behind an answer. Tool calls are returned to the page and appended to the audit log.
7. `GET /api/findings/:id/memo` renders a text memo from the finding. The model is not on this path.

Findings are deterministic. The same CSVs always produce the same ids and the same impacts. Tests recompute the headline amounts from seat counts and hourly rates rather than from a stored expected total.

### Reconciliation rules

Tolerance is 5 cents.

- **Unused licence.** Seat product, purchased greater than active. Impact = unused seats × monthly unit cost. Direction `reclaim`. Severity high when utilisation is under 50% or the impact is at least $300.
- **Missing chargeback.** A service's unblended cost is above tolerance and no invoice line names that service. Direction `under_invoiced`.
- **Invoice variance.** Both sides exist and differ by more than 5 cents. Impact is the absolute gap. Direction follows the sign.
- **Stale subscription.** A subscription licence linked to a usage type whose usage amount is zero, while an invoice line for that SKU is still charged. Direction `reclaim`. The matching invoice and usage amounts do not also become a variance.
- **Reserved coverage shortfall.** On-demand hours × (on-demand rate − reserved rate). Direction `coverage`. This is not added into the invoice variance for the same service. The usage row carries `coverage_basis_hours` (730 in the demo) so the "how many more reservations" note is file-backed.

Seat products that are fully active, and services whose invoice matches cost, produce no finding.

## 5. AI boundary

The model is not the system of record.

- The system prompt tells the model the books are synthetic, to copy figures from tool results, and to refuse clients or amounts that are not in those results.
- After the model replies, any `$` amount that is not a finding impact, a formula input, an evidence amount, or the sum of the cited findings causes the handler to drop the prose and show the deterministic answer, with a note that the draft introduced a figure that is not in the books. The Bedrock call still happened.
- If the prose is kept but omits a finding id or a source row id, the handler appends the citations.
- The memo is rendered from the finding. `draft_memo` returns that text. The model does not get to type the amount.
- Guardrails deny claims of savings or live production billing for a real company other than the three fictional tenants, plus investment advice, and anonymise common PII. Operational questions about the demo books are not that topic. The handler also prefixes every model turn with “From these synthetic demo books only”. If the guardrail still returns its blocked message, the handler shows the cited books instead of the blocked sentence. The demo data has no PII.
- `BEDROCK_MODE=bedrock` never silently switches to the mock. Local `auto` uses the mock only when the credential chain has nothing configured.

A local screenshot therefore shows the service name and the model id, and it also says the session is the mock. A deployed stack shows `Live Amazon Bedrock`.

## 6. IAM

The Lambda execution role is the only runtime principal.

- CloudWatch Logs on its own log group (the Lambda basic execution pattern, narrowed by using a dedicated log group).
- `s3:GetObject` and `s3:ListBucket` on the corpus bucket only.
- `dynamodb:PutItem`, `GetItem`, `Query`, `UpdateItem` on the audit table only. Granted with `grantReadWriteData`. The handler only puts and queries.
- `bedrock:InvokeModel`, `InvokeModelWithResponseStream`, `Converse`, `ConverseStream` on the configured foundation model and its `us.` inference profile. The foundation-model ARN uses a region wildcard because a cross-region profile invokes the model outside us-east-1. It is still one model id, not every Bedrock model.
- `bedrock:ApplyGuardrail` on this stack's guardrail ARN only.

The console bucket is not readable by the Lambda role. CloudFront reads it through origin access control. Both buckets block public access and enforce TLS.

Deploy is a separate principal. The README tells the operator not to use the account root. The stack does not embed credentials.

## 7. Failure modes

| Failure | What the operator sees | What the system does |
| --- | --- | --- |
| Corpus bucket empty or unreadable | Overview still loads, `source` says `bundled:` | Lambda logs the error and reads the CSVs in the deployment package |
| Bedrock model access not enabled, or the wrong model id | Ask and Explain return HTTP 502 with the AWS error | No mock substitution. Fix model access or redeploy with `-c modelId=...` |
| Guardrail blocks a draft | The cited synthetic books, with a note that the draft was held | The blocked sentence is not shown. A real-company claim is still not confirmed; the books answer or say the name is not in them |
| Model invents a dollar amount | The cited books, plus a one-line note | The invented sentence is not shown |
| Operator asks about a client that is not in the files | "The books have no records for …" | No estimated figure |
| Throttle or reserved concurrency exhausted | API Gateway 429 or Lambda throttle | Spend cannot fan out. Retry later |
| Bad CSV | HTTP 400 with the parse error | No partial finding set is persisted, because findings are not the source of truth |

There is no queue and no retry storm. A failed explain does not reconcile again.

## 8. Security

- Synthetic data only in v1. No customer CUR, no customer invoice, no secrets in git. `.env.example` documents variables and is safe to commit.
- TLS from the browser to CloudFront, and from CloudFront to API Gateway. S3 is not a public website.
- The API is unauthenticated on purpose for the judge demo. The throttle and the concurrency cap are the cost and abuse controls. A production rollout puts the console behind the MSP's identity provider and removes `allowOrigins: ["*"]`.
- The handler rejects bodies over 32 KB.
- The static file server rejects paths that escape the web root. In AWS the console is on S3, not served by Lambda.
- The agent has no shell, no general HTTP tool, and no write tool against AWS. Its tools only read the in-memory findings.
- Human in the loop: the memo says no billing system was updated. There is no code path that could update one.

## 9. Observability

- Lambda logs in CloudWatch, one week retention, so a judge can show an invocation without keeping logs forever.
- The in-app audit log is the operator-facing trace: reconcile, and each tool name, arguments, and a short result. In AWS it is the DynamoDB table. Locally it is the process.
- Every API payload carries `synthetic: true`, the model id, and the session label (`local-mock` or live).
- The overview reports `source`, so a recording can show whether the rows came from S3 or from the bundle.

The hackathon video's "internal accounts" shot is: the corpus bucket, a Lambda log stream for `/api/ask`, and the audit row. No access keys on screen.

## 10. Cost controls

- No NAT, no RDS, no OpenSearch, no provisioned concurrency, no provisioned throughput.
- On-demand DynamoDB. Pay per request.
- Short model outputs (700 tokens) and temperature 0.
- Reserved concurrency 2 and API throttle 5 rps / burst 10, so a public URL cannot run up a Bedrock bill.
- Guardrail evaluation is on the clerk calls only, not on every static page view.
- Log retention is one week.
- Destroy removes the buckets (`autoDeleteObjects`) and the table. Appropriate because the data is synthetic. A real corpus bucket would be `RETAIN`.

See the README cost section for the numeric estimate.

## 11. How an MSP would roll this out

1. Create one S3 prefix per managed account. Land a CUR-shaped usage export, a licence inventory, and the invoice the MSP issued. Keep the column contract in `scripts/generate-data.ts`.
2. Replace the shared Lambda role's corpus grant with a per-tenant role, or a session policy that can read only that prefix. Do not copy customer credentials into the console.
3. Put the console behind the MSP's IdP. Drop the open CORS policy. Keep the throttle.
4. Keep the human gate. A finding and a memo are a recommendation. Changing a Marketplace subscription or a client invoice stays a separate, reviewed action in the billing system.
5. Keep Bedrock on a cheap model for explanation. Do not move the arithmetic into the model. Add a model only if the explanation quality is the problem, and keep the dollar guard.
6. Run the same `npm test` corpus as a regression fixture beside any real file, so a parser change cannot silently shift the demo numbers or a customer's.

The demo is one stack, three tenants, one operator. Nothing in the data model assumes a single tenant. Nothing in the engine assumes the files are the bundled ones. The S3 path is the production read path.

## 12. Not in v1

- Amazon Bedrock AgentCore.
- Upload of an arbitrary fourth tenant. The parser would reject an unexpected header, but the UI does not offer the upload.
- PDF export.
- Write-back to AWS Billing, Marketplace, or a client's invoice.
- A vector store or Bedrock Knowledge Bases. Retrieval is the findings store, which is the right size for this job.

These are omitted on purpose. The submission does not claim them.

## 13. Production-readiness notes for this deployment

Ready for a public synthetic demo through the end of judging:

- One command deploy, one command destroy, least-privilege runtime role, encryption at rest on S3, TLS, throttles, logs, a guardrail, and tests on the money.
- The live URL must stay up through 22 January 2027. The hackathon credit ends 31 December 2026. That is an account decision, documented in the README, not a hidden dependency.
- Identity, per-tenant IAM, and a real CUR feed are the rollout steps in section 11. They are not blockers for the synthetic demo, and they are not described as already done.
