# Devpost submission draft

Not submitted. Cubiczan LLC submits from a signed-in Devpost session. Paste the fields below. Do not claim a live customer result. Do not claim AgentCore, upload, or PDF export.

## Fields

| Field | Value |
| --- | --- |
| Project name | LicenceRecon |
| Tagline | The MSP clerk that reconciles licences, usage, and invoices. |
| Track | Track 1 — Run Your MSP Better |
| AWS Account ID | 268874114756 |
| AWS Partner company | Cubiczan LLC |
| Built during the window | Yes. New project. No pre-existing public repo. |
| Deployed URL | The `LicenceRecon.DemoUrl` stack output, after `npm run deploy`. Keep it up through 22 January 2027. |
| Repository | This private repo, shared with testing@devpost.com and aws-msp@amazon.com. |
| Language | English |

### AWS AI services, and how the requirement is met

Amazon Bedrock is called at runtime on every Explain and Ask in the deployed stack. The Strands Agents SDK runs the tool loop (`list_findings`, `get_finding`, `draft_memo`) against Amazon Nova Micro. The model id is configurable. Amazon Bedrock Guardrails is attached to that Converse request (prompt-injection filter, denied topics for real-customer claims and investment advice, PII anonymisation).

AWS Lambda, Amazon API Gateway, Amazon S3, Amazon DynamoDB, and Amazon CloudFront are the surrounding serverless stack. They are not the AI requirement. The AI requirement is the Bedrock call.

### Built with

Amazon Bedrock, Amazon Bedrock Guardrails, Strands Agents, AWS Lambda, Amazon API Gateway, Amazon S3, Amazon DynamoDB, Amazon CloudFront.

### Text description

MSPs reconcile three artefacts by hand: AWS usage, software-licence entitlements, and the invoice they send the client. Unused seats and unbilled usage leak margin, and the arithmetic is where the mistakes happen.

LicenceRecon is the internal clerk for that job. An operator opens one console over several managed tenants. A deterministic engine compares the three files and emits findings with the formula, the inputs, and the source row. The operator can ask "which licences can we reclaim this month?" or "which client is under-invoiced?". Amazon Bedrock, through Strands Agents, answers from those findings and cites the rows. A guardrail blocks real-customer claims. A dollar that is not in the findings is not shown. A memo downloads as text. Nothing is written back to a billing system.

In the bundled synthetic demo for November 2026, across Northshore Retail Co., Lakeside Payments Ltd., and Harbour Distribution Inc., the engine flags **$1,688.00** of reclaimable entitlements, **$500.80** of under-invoiced usage, and **$233.60** of avoidable on-demand premium. Those figures are reproducible from `data/seed/demo.json`. They are not a customer result.

The project was built new during the submission period.

### Testing instructions

No login. Open the deployed URL. The banner says the data is synthetic.

1. Confirm the overview: $1,688.00 reclaimable, $500.80 under-invoiced, $233.60 coverage premium, 7 findings.
2. Open Northshore Retail Co. Open the Microsoft 365 finding. The impact is $792.00, which is 36 unused seats × $22.00, cited to `lic_ns_m365`.
3. Ask "Which licences can we reclaim this month?"
4. Ask "Which client is under-invoiced?"
5. Download a memo and open Audit to see the tool call.

Local run, if the URL is down: `npm ci && npm test && npm run dev`, then http://127.0.0.1:4173. Without AWS credentials the clerk is labelled as a local mock of Amazon Bedrock. The deployed stack calls Bedrock.

## Video script (about 3 minutes)

No intro card. Start on the findings dashboard. No music. Say "Amazon Bedrock" out loud. All numbers below are the synthetic books.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:15 | Overview, banner visible, $1,688.00 and $500.80 in the tiles | "LicenceRecon. Synthetic demo. November books. $1,688 of licences we can reclaim, $500.80 we never invoiced." |
| 0:15–0:40 | Stay on the overview, gesture at the three tenants | "MSPs reconcile AWS usage, software licences, and the client invoice by hand. Mismatches leak margin. This is for the MSP's own FinOps team. Track 1." |
| 0:40–1:40 | Northshore, then the M365 finding: licence row, invoice row, formula 36 × $22 = $792 | "Northshore Retail, fictional. 120 Microsoft 365 seats purchased, 84 active. The finding is the subtraction, not a guess. The invoice billed all 120. The evidence is these two rows." |
| 1:40–2:20 | Ask: "Which licences can we reclaim this month?" Show the tool call `list_findings` and the four cited lines. Open the memo. | "This question goes to Amazon Bedrock, through Strands Agents. The tool reads the findings store. The answer cites the row ids. The memo is rendered from the finding. Bedrock does not get to invent the dollars." |
| 2:20–2:45 | S3 corpus prefix, a CloudWatch log line for the Lambda, back to the audit page. No access keys. Account id 268874114756 only if the console is already open. | "Upstream is the CSV in S3. The Lambda reconciles and calls Bedrock. Downstream is the audit row. Same figures." |
| 2:45–3:00 | Architecture card (`docs/architecture.png`) with the demo totals repeated | "In the demo data: $1,688 reclaimable, $500.80 under-invoiced, $233.60 of reserved-coverage premium. Amazon Bedrock, Guardrails, Strands Agents, Lambda, API Gateway, S3, DynamoDB, CloudFront." |

Upload to the owner's YouTube channel as **public**, early. Paste the URL into the form. No copyrighted music.

## Still to do before 11 December 2026, 12:00 pm PT

1. Deploy with the command in the README. Record `DemoUrl`.
2. Enable Amazon Nova Micro model access in us-east-1 if the first Ask returns a 502.
3. Click through the judge steps on the public URL, not only locally.
4. Share the private GitHub repo with **testing@devpost.com** and **aws-msp@amazon.com**.
5. Record and upload the video. Paste the public YouTube URL.
6. Save a Devpost draft, then submit. The owner has to be signed in. Do not submit without that OK.
7. Decide how the idle stack stays up from 1 January 2027 through 22 January 2027. The hackathon credit ends 31 December 2026. Do not silently use the longer-dated APN or Devices credits.

Gallery images for Devpost are the six files in `docs/screenshots/`.
