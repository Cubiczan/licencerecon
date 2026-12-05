import { formatUsd, sumCents } from "../money.js";
import type { Corpus, Finding, Tenant } from "../types.js";

export interface ToolCallRecord {
  tool: string;
  input: Record<string, string>;
  outputSummary: string;
}

const PROPER = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g;

export function unknownSubject(question: string, corpus: Corpus): string | null {
  const known = knownPhrases(corpus);
  for (const match of question.matchAll(PROPER)) {
    const phrase = match[1].toLowerCase();
    const familiar = known.some((part) => part.includes(phrase) || phrase.includes(part));
    if (!familiar) return match[1];
  }
  return null;
}

function knownPhrases(corpus: Corpus): string[] {
  const phrases = [
    "licence recon",
    "synthetic demo",
    ...corpus.tenants.flatMap((tenant) => [tenant.name, tenant.vertical, tenant.id]),
    ...corpus.licences.map((row) => row.productName),
    ...corpus.usage.flatMap((row) => [row.service, splitService(row.service), row.usageType]),
  ];
  return phrases.map((phrase) => phrase.toLowerCase());
}

function splitService(service: string): string {
  return service.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^AWS(?=[A-Z])/, "AWS ");
}

export function selectFindings(
  question: string,
  corpus: Corpus,
  findings: Finding[],
): { findings: Finding[]; unknown: string | null; calls: ToolCallRecord[] } {
  const unknown = unknownSubject(question, corpus);
  if (unknown) {
    return {
      findings: [],
      unknown,
      calls: [{ tool: "list_findings", input: {}, outputSummary: "0 findings — subject is not in the books" }],
    };
  }
  const q = question.toLowerCase();
  const input: Record<string, string> = {};
  let direction: Finding["direction"] | undefined;
  if (/\breclaim|\bunused|\bunder-used|\bunderused|which licen[cs]e/.test(q)) direction = "reclaim";
  else if (/under-?invoic|chargeback|unbilled|not billed|missing charge/.test(q)) direction = "under_invoiced";
  else if (/reserv|coverage|on-demand|capacity/.test(q)) direction = "coverage";
  if (direction) input.direction = direction;
  const tenant = corpus.tenants.find(
    (item) => q.includes(item.name.toLowerCase()) || q.includes(item.id),
  );
  if (tenant) input.tenantId = tenant.id;
  const selected = findings.filter(
    (finding) =>
      (!direction || finding.direction === direction) && (!tenant || finding.tenantId === tenant.id),
  );
  return {
    findings: selected,
    unknown: null,
    calls: [{ tool: "list_findings", input, outputSummary: `${selected.length} findings` }],
  };
}

export function composeAnswer(corpus: Corpus, findings: Finding[], unknown: string | null): string {
  if (unknown) {
    return `The ${corpus.periodLabel} synthetic books have no records for ${unknown}. LicenceRecon will not estimate a figure that is not in the usage, licence, or invoice files.`;
  }
  if (findings.length === 0) {
    return `Nothing in the ${corpus.periodLabel} synthetic books matches that question.`;
  }
  const names = new Map(corpus.tenants.map((tenant) => [tenant.id, tenant.name]));
  const total = sumCents(findings.map((finding) => finding.impactCents));
  const lead = leadFor(corpus.periodLabel, findings, names, total);
  const lines = findings.map((finding, index) => {
    const sources = finding.evidence.map((item) => `${item.artefact}:${item.rowId}`).join(", ");
    return `${index + 1}. ${names.get(finding.tenantId)} — ${finding.title} — ${formatUsd(finding.impactCents)}. ${finding.summary} Sources: ${sources}. Finding ${finding.id}.`;
  });
  return [`Synthetic demo data, ${corpus.periodLabel}.`, lead, ...lines, `Total for this answer: ${formatUsd(total)}.`].join("\n\n");
}

function leadFor(period: string, findings: Finding[], names: Map<string, string>, total: number): string {
  const directions = new Set(findings.map((finding) => finding.direction));
  if (directions.size === 1 && directions.has("reclaim")) {
    return `${findings.length} entitlement${findings.length === 1 ? "" : "s"} can be reclaimed in ${period}, totalling ${formatUsd(total)}.`;
  }
  if (directions.size === 1 && directions.has("under_invoiced")) {
    const largest = [...findings].sort((a, b) => b.impactCents - a.impactCents)[0];
    return `${names.get(largest.tenantId)} is the larger under-invoice in this set, at ${formatUsd(largest.impactCents)}. Combined under-invoiced amount: ${formatUsd(total)}. Coverage shortfalls are a separate bucket and are not included here.`;
  }
  if (directions.size === 1 && directions.has("coverage")) {
    return `Reserved coverage is short by ${formatUsd(total)} of avoidable on-demand premium in ${period}. This is not an invoice variance.`;
  }
  return `${findings.length} findings match, totalling ${formatUsd(total)}.`;
}

export function composeExplanation(corpus: Corpus, finding: Finding): string {
  const tenant = corpus.tenants.find((item) => item.id === finding.tenantId);
  const sources = finding.evidence.map((item) => `${item.artefact}:${item.rowId} (${item.sourceFile} line ${item.line})`).join("; ");
  return [
    `Synthetic demo data, ${corpus.periodLabel}.`,
    `${tenant?.name ?? finding.tenantId}: ${finding.title}. Impact ${formatUsd(finding.impactCents)}, direction ${finding.direction.replaceAll("_", " ")}.`,
    finding.summary,
    `Formula: ${finding.formula}. Inputs: ${Object.entries(finding.inputs).map(([key, value]) => `${key}=${value}`).join(", ")}.`,
    `Sources: ${sources}. Finding ${finding.id}.`,
  ].join("\n\n");
}

export function tenantName(corpus: Corpus, tenantId: string): string {
  return corpus.tenants.find((tenant) => tenant.id === tenantId)?.name ?? tenantId;
}

export type { Tenant };
