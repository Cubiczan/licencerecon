import { formatUsd } from "../money.js";
import type { Finding } from "../types.js";

/** The memo is rendered from the finding. A model never supplies the dollars. */
export function renderMemo(finding: Finding, tenantName: string, periodLabel: string): string {
  const sources = finding.evidence.map(
    (item) => `- ${item.artefact} ${item.sourceFile} row ${item.rowId} (line ${item.line})`,
  );
  const inputs = Object.entries(finding.inputs).map(([key, value]) => `  ${key}: ${value}`);
  return [
    "LICENCERECON CHARGEBACK MEMO",
    "SYNTHETIC DEMO DATA — not a customer result. Do not send this to a client as a live invoice.",
    "",
    `Tenant: ${tenantName}`,
    `Period: ${periodLabel}`,
    `Finding: ${finding.id}`,
    `Type: ${finding.type}`,
    `Direction: ${finding.direction}`,
    `Impact: ${formatUsd(finding.impactCents)}`,
    "",
    finding.summary,
    "",
    `Formula: ${finding.formula}`,
    ...inputs,
    "",
    "Sources:",
    ...sources,
    "",
    "No billing system was updated. An operator reviews this memo before any invoice change.",
  ].join("\n");
}
