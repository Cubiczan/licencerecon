# AI usage

## Building this repository

LicenceRecon was implemented in Cursor with Grok 4.7, from the written hackathon plan. The model drafted the reconciliation engine, the console, the CDK stack, the tests, and these documents. A person at Cubiczan LLC owns the submission and reviews the deploy.

The reconciliation rules, the seed numbers, and the tests were checked by running `npm test`. A dollar figure in the README is a figure the tests recompute from seat counts or hourly rates. It was not accepted because a model stated it.

## Running the product

Two different things are named "the model" and they must not be confused.

**Production.** `BEDROCK_MODE=bedrock` (the Lambda default) calls Amazon Bedrock through the Strands Agents TypeScript SDK. The default model id is `amazon.nova-micro-v1:0`, overridable with `BEDROCK_MODEL_ID` or `cdk deploy -c modelId=...`. The stack attaches an Amazon Bedrock Guardrail. The model may only explain findings the tools return. If the reply contains a dollar amount that is not in those findings, the API discards the prose and shows the deterministic answer.

**Local, with no AWS credentials.** `BEDROCK_MODE=auto` detects that the credential chain is empty and answers with a deterministic planner over the same tools (`list_findings`, `get_finding`). That planner is ordinary code. It is not a call to Bedrock and it is not a local language model. The response says so, and it still names the Bedrock model id the deployed stack would call.

The chargeback memo is rendered from the finding in both modes. A model does not type the amount.

No customer data is sent to a model. The corpus is the synthetic seed in `data/seed/demo.json`.
