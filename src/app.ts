import { reconcile, totalsFor } from "./engine/reconcile.js";
import { formatUsd } from "./money.js";
import { modelId } from "./paths.js";
import { auditEvent, type AuditStore } from "./audit.js";
import { askBedrock, explainBedrock, BedrockCallError, type ClerkReply } from "./clerk/bedrock.js";
import { composeAnswer, composeExplanation, selectFindings, tenantName } from "./clerk/compose.js";
import { renderMemo } from "./clerk/memo.js";
import { sessionLabel, type ClerkMode } from "./clerk/mode.js";
import type { Corpus, Finding, Tenant, Totals } from "./types.js";

export interface LoadCorpus {
  (): Promise<Corpus>;
}

export class App {
  corpus!: Corpus;
  findings: Finding[] = [];

  constructor(
    private readonly load: LoadCorpus,
    readonly mode: ClerkMode,
    private readonly auditStore: AuditStore,
  ) {}

  get configuredModelId(): string {
    return modelId();
  }

  async init(): Promise<void> {
    await this.reload("startup");
  }

  async reload(reason: string): Promise<{ source: string; findingCount: number; totals: Totals }> {
    this.corpus = await this.load();
    this.findings = reconcile(this.corpus);
    const totals = totalsFor(this.findings);
    await this.auditStore.append(
      auditEvent(
        "reconcile",
        "reconcile",
        { reason },
        `${this.findings.length} findings from ${this.corpus.source}`,
        this.mode,
        this.configuredModelId,
      ),
    );
    return { source: this.corpus.source, findingCount: this.findings.length, totals };
  }

  meta() {
    return {
      synthetic: true as const,
      service: "licencerecon",
      notice: this.corpus.notice,
      period: this.corpus.period,
      periodLabel: this.corpus.periodLabel,
      source: this.corpus.source,
      provider: "amazon-bedrock" as const,
      mode: this.mode,
      modelId: this.configuredModelId,
      sessionLabel: sessionLabel(this.mode),
      guardrail: Boolean(process.env.BEDROCK_GUARDRAIL_ID && process.env.BEDROCK_GUARDRAIL_VERSION),
    };
  }

  overview() {
    const totals = totalsFor(this.findings);
    return {
      ...this.meta(),
      totals: {
        ...totals,
        reclaimUsd: formatUsd(totals.reclaimCents),
        underInvoicedUsd: formatUsd(totals.underInvoicedCents),
        overInvoicedUsd: formatUsd(totals.overInvoicedCents),
        coverageUsd: formatUsd(totals.coverageCents),
      },
      tenants: this.corpus.tenants.map((tenant) => this.tenantSummary(tenant)),
      findings: this.findings.map((finding) => this.present(finding)),
    };
  }

  tenant(id: string) {
    const tenant = this.corpus.tenants.find((item) => item.id === id);
    if (!tenant) return null;
    return {
      ...this.meta(),
      tenant: this.tenantSummary(tenant),
      usage: this.corpus.usage.filter((row) => row.tenantId === id),
      licences: this.corpus.licences.filter((row) => row.tenantId === id),
      invoices: this.corpus.invoices.filter((row) => row.tenantId === id),
      findings: this.findings.filter((finding) => finding.tenantId === id).map((finding) => this.present(finding)),
    };
  }

  finding(id: string) {
    const finding = this.findings.find((item) => item.id === id);
    if (!finding) return null;
    return { ...this.meta(), finding: this.present(finding) };
  }

  memo(id: string): { filename: string; text: string } | null {
    const finding = this.findings.find((item) => item.id === id);
    if (!finding) return null;
    const name = tenantName(this.corpus, finding.tenantId);
    return {
      filename: `${finding.id}.txt`,
      text: renderMemo(finding, name, this.corpus.periodLabel),
    };
  }

  async explain(findingId: string): Promise<ClerkReply> {
    const finding = this.findings.find((item) => item.id === findingId);
    if (!finding) {
      return {
        answer: `No finding ${findingId} is in the ${this.corpus.periodLabel} synthetic books.`,
        replaced: false,
        toolCalls: [{ tool: "get_finding", input: { findingId }, outputSummary: "not found" }],
        citations: [],
        findings: [],
      };
    }
    if (this.mode === "mock") {
      const reply: ClerkReply = {
        answer: composeExplanation(this.corpus, finding),
        replaced: false,
        toolCalls: [{ tool: "get_finding", input: { findingId }, outputSummary: finding.id }],
        citations: [{ findingId: finding.id, rows: finding.evidence.map((item) => `${item.artefact}:${item.rowId}`) }],
        findings: [finding],
      };
      await this.record("explain", reply);
      return reply;
    }
    const reply = await explainBedrock(this.corpus, this.findings, findingId);
    await this.record("explain", reply);
    return reply;
  }

  async ask(question: string): Promise<ClerkReply> {
    const trimmed = question.trim();
    if (!trimmed) {
      return {
        answer: "Ask about the synthetic books, for example which licences can be reclaimed.",
        replaced: false,
        toolCalls: [],
        citations: [],
        findings: [],
      };
    }
    if (this.mode === "mock") {
      const selected = selectFindings(trimmed, this.corpus, this.findings);
      const reply: ClerkReply = {
        answer: composeAnswer(this.corpus, selected.findings, selected.unknown),
        replaced: false,
        toolCalls: selected.calls,
        citations: selected.findings.map((finding) => ({
          findingId: finding.id,
          rows: finding.evidence.map((item) => `${item.artefact}:${item.rowId}`),
        })),
        findings: selected.findings,
      };
      await this.record("ask", reply);
      return reply;
    }
    const reply = await askBedrock(this.corpus, this.findings, trimmed);
    await this.record("ask", reply);
    return reply;
  }

  async recentAudit() {
    return this.auditStore.list();
  }

  private async record(action: "ask" | "explain", reply: ClerkReply): Promise<void> {
    const calls = reply.toolCalls.length > 0
      ? reply.toolCalls
      : [{ tool: action, input: {}, outputSummary: "no tool call" }];
    for (const call of calls) {
      await this.auditStore.append(
        auditEvent(action, call.tool, call.input, call.outputSummary, this.mode, this.configuredModelId),
      );
    }
  }

  private tenantSummary(tenant: Tenant) {
    const mine = this.findings.filter((finding) => finding.tenantId === tenant.id);
    const totals = totalsFor(mine);
    return {
      ...tenant,
      findingCount: mine.length,
      reclaimCents: totals.reclaimCents,
      underInvoicedCents: totals.underInvoicedCents,
      coverageCents: totals.coverageCents,
      reclaimUsd: formatUsd(totals.reclaimCents),
      underInvoicedUsd: formatUsd(totals.underInvoicedCents),
      coverageUsd: formatUsd(totals.coverageCents),
    };
  }

  private present(finding: Finding) {
    return {
      ...finding,
      tenantName: tenantName(this.corpus, finding.tenantId),
      impactUsd: formatUsd(finding.impactCents),
    };
  }
}

export function clerkErrorBody(error: unknown): { status: number; body: Record<string, unknown> } | null {
  if (!(error instanceof BedrockCallError)) return null;
  return {
    status: 502,
    body: {
      synthetic: true,
      provider: "amazon-bedrock",
      mode: "bedrock",
      modelId: modelId(),
      error: error.message,
    },
  };
}
