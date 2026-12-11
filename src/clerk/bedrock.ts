import { Agent, tool } from "@strands-agents/sdk";
import { BedrockModel, type BedrockGuardrailConfig } from "@strands-agents/sdk/models/bedrock";
import { z } from "zod";
import { formatPlain, formatUsd, sumCents } from "../money.js";
import { modelId } from "../paths.js";
import type { Corpus, Finding } from "../types.js";
import { composeAnswer, composeExplanation, selectFindings, tenantName, type ToolCallRecord } from "./compose.js";
import { allowedCents, settleAnswer } from "./dollars.js";
import { renderMemo } from "./memo.js";
import { frameForModel } from "./frame.js";
import { isGuardrailRefusal } from "./guardrail-topic.js";
import { CLERK_SYSTEM_PROMPT } from "./prompt.js";

export class BedrockCallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BedrockCallError";
  }
}

export interface ClerkReply {
  answer: string;
  replaced: boolean;
  toolCalls: ToolCallRecord[];
  citations: Array<{ findingId: string; rows: string[] }>;
  findings: Finding[];
}

const directionSchema = z.enum(["reclaim", "under_invoiced", "over_invoiced", "coverage"]);

export async function askBedrock(corpus: Corpus, findings: Finding[], question: string): Promise<ClerkReply> {
  return runAgent(corpus, findings, question, selectFindings(question, corpus, findings).findings);
}

export async function explainBedrock(corpus: Corpus, findings: Finding[], findingId: string): Promise<ClerkReply> {
  const finding = findings.find((item) => item.id === findingId);
  const prompt = finding
    ? `Explain finding ${findingId} for an MSP operator. Use get_finding first. Cite the source rows.`
    : `Explain finding ${findingId}. Use get_finding first.`;
  return runAgent(corpus, findings, prompt, finding ? [finding] : []);
}

async function runAgent(
  corpus: Corpus,
  findings: Finding[],
  prompt: string,
  fallback: Finding[],
): Promise<ClerkReply> {
  const seen: Finding[] = [];
  const toolCalls: ToolCallRecord[] = [];
  const agent = new Agent({
    name: "LicenceRecon clerk",
    description: "Reconciles synthetic MSP licence, usage, and invoice findings.",
    model: new BedrockModel({
      region: process.env.AWS_REGION ?? "us-east-1",
      modelId: modelId(),
      maxTokens: 700,
      temperature: 0,
      stream: false,
      requestTimeout: 15_000,
      guardrailConfig: guardrailConfig(),
    }),
    systemPrompt: CLERK_SYSTEM_PROMPT,
    printer: false,
    retryStrategy: null,
    tools: clerkTools(corpus, findings, seen, toolCalls),
  });

  let modelText = "";
  try {
    const result = await agent.invoke(frameForModel(prompt));
    modelText = result.toString();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Amazon Bedrock call failed";
    throw new BedrockCallError(message);
  }

  const cited = seen.length > 0 ? dedupe(seen) : fallback;
  const grounds = cited.length > 0 ? cited : fallback;
  const deterministic = fallback.length === 1 && prompt.startsWith("Explain finding")
    ? composeExplanation(corpus, fallback[0])
    : composeAnswer(corpus, grounds, null);
  if (isGuardrailRefusal(modelText)) {
    return {
      answer: `${deterministic}\n\nThe guardrail held the model draft, so this answer is the cited synthetic books.`,
      replaced: true,
      toolCalls,
      citations: citationsFor(grounds),
      findings: grounds,
    };
  }
  const settled = settleAnswer(modelText, deterministic, allowedCents(grounds));
  const answer = settled.replaced ? settled.text : withCitations(settled.text, grounds);
  return {
    answer,
    replaced: settled.replaced,
    toolCalls,
    citations: citationsFor(grounds),
    findings: grounds,
  };
}

function clerkTools(
  corpus: Corpus,
  findings: Finding[],
  seen: Finding[],
  toolCalls: ToolCallRecord[],
) {
  return [
    tool({
      name: "list_findings",
      description: "List reconciliation findings from the synthetic books. Dollar amounts in the result are authoritative.",
      inputSchema: z.object({
        tenantId: z.string().optional().describe("Tenant id: northshore, lakeside, or harbour"),
        direction: directionSchema.optional().describe("reclaim, under_invoiced, over_invoiced, or coverage"),
      }),
      callback: (input) => {
        const selected = findings.filter(
          (finding) =>
            (!input.tenantId || finding.tenantId === input.tenantId) &&
            (!input.direction || finding.direction === input.direction),
        );
        seen.push(...selected);
        const total = sumCents(selected.map((finding) => finding.impactCents));
        toolCalls.push({
          tool: "list_findings",
          input: compactInput(input),
          outputSummary: `${selected.length} findings, total ${formatPlain(total)} USD`,
        });
        return {
          synthetic: true,
          count: selected.length,
          totalUsd: formatPlain(total),
          findings: selected.map((finding) => ({
            id: finding.id,
            tenantId: finding.tenantId,
            tenantName: tenantName(corpus, finding.tenantId),
            type: finding.type,
            direction: finding.direction,
            title: finding.title,
            impactUsd: formatPlain(finding.impactCents),
            rows: finding.evidence.map((item) => `${item.artefact}:${item.rowId}`),
          })),
        };
      },
    }),
    tool({
      name: "get_finding",
      description: "Fetch one finding, including the formula, inputs, and source-row excerpts.",
      inputSchema: z.object({ findingId: z.string() }),
      callback: (input) => {
        const finding = findings.find((item) => item.id === input.findingId);
        toolCalls.push({
          tool: "get_finding",
          input: { findingId: input.findingId },
          outputSummary: finding ? finding.id : "not found",
        });
        if (!finding) return { found: false, findingId: input.findingId };
        seen.push(finding);
        return {
          found: true,
          id: finding.id,
          tenantName: tenantName(corpus, finding.tenantId),
          title: finding.title,
          summary: finding.summary,
          direction: finding.direction,
          impactUsd: formatPlain(finding.impactCents),
          formula: finding.formula,
          inputs: finding.inputs,
          evidence: finding.evidence.map((item) => ({
            artefact: item.artefact,
            rowId: item.rowId,
            sourceFile: item.sourceFile,
            line: item.line,
            fields: item.fields,
          })),
        };
      },
    }),
    tool({
      name: "draft_memo",
      description: "Draft a chargeback memo from a finding. The dollars are copied from the finding, not written by the model.",
      inputSchema: z.object({ findingId: z.string() }),
      callback: (input) => {
        const finding = findings.find((item) => item.id === input.findingId);
        toolCalls.push({
          tool: "draft_memo",
          input: { findingId: input.findingId },
          outputSummary: finding ? `memo ${formatUsd(finding.impactCents)}` : "not found",
        });
        if (!finding) return { found: false, findingId: input.findingId };
        seen.push(finding);
        return {
          found: true,
          memo: renderMemo(finding, tenantName(corpus, finding.tenantId), corpus.periodLabel),
        };
      },
    }),
  ];
}

function guardrailConfig(): BedrockGuardrailConfig | undefined {
  const guardrailIdentifier = process.env.BEDROCK_GUARDRAIL_ID?.trim();
  const guardrailVersion = process.env.BEDROCK_GUARDRAIL_VERSION?.trim();
  if (!guardrailIdentifier || !guardrailVersion) return undefined;
  return { guardrailIdentifier, guardrailVersion, trace: "enabled" };
}

function compactInput(input: { tenantId?: string; direction?: string }): Record<string, string> {
  const record: Record<string, string> = {};
  if (input.tenantId) record.tenantId = input.tenantId;
  if (input.direction) record.direction = input.direction;
  return record;
}

function dedupe(findings: Finding[]): Finding[] {
  const byId = new Map<string, Finding>();
  for (const finding of findings) byId.set(finding.id, finding);
  return [...byId.values()];
}

function citationsFor(findings: Finding[]): Array<{ findingId: string; rows: string[] }> {
  return findings.map((finding) => ({
    findingId: finding.id,
    rows: finding.evidence.map((item) => `${item.artefact}:${item.rowId}`),
  }));
}

function withCitations(text: string, findings: Finding[]): string {
  if (findings.length === 0) return text;
  const missing = findings.some(
    (finding) => !text.includes(finding.id) || !finding.evidence.some((item) => text.includes(item.rowId)),
  );
  if (!missing) return text;
  const extra = findings
    .map((finding) => `${finding.id} (${finding.evidence.map((item) => `${item.artefact}:${item.rowId}`).join(", ")})`)
    .join("; ");
  return `${text}\n\nSources: ${extra}.`;
}
