import { parseUsd } from "../money.js";
import type { Finding } from "../types.js";

const MONEY_TOKEN = /\$\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/g;

/** Cents the model is allowed to say: finding impacts, formula inputs, evidence amounts, and their sum. */
export function allowedCents(findings: Finding[]): Set<number> {
  const allowed = new Set<number>([0]);
  let sum = 0;
  for (const finding of findings) {
    allowed.add(finding.impactCents);
    sum += finding.impactCents;
    for (const value of Object.values(finding.inputs)) addIfMoney(allowed, value);
    for (const evidence of finding.evidence) {
      for (const value of Object.values(evidence.fields)) addIfMoney(allowed, value);
    }
  }
  allowed.add(sum);
  return allowed;
}

function addIfMoney(allowed: Set<number>, value: string): void {
  if (!/^-?\d+\.\d{2}$/.test(value)) return;
  const cents = parseUsd(value);
  if (cents !== null) allowed.add(Math.abs(cents));
}

/** Dollar amounts in `text` that are not in the allowed set. Empty means the prose is safe to show. */
export function inventedDollars(text: string, allowed: Set<number>): number[] {
  const invented: number[] = [];
  for (const match of text.matchAll(MONEY_TOKEN)) {
    const whole = match[1].replaceAll(",", "");
    const fraction = (match[2] ?? "00").padEnd(2, "0").slice(0, 2);
    const cents = Number(whole) * 100 + Number(fraction);
    if (!allowed.has(cents)) invented.push(cents);
  }
  return invented;
}

export function settleAnswer(
  modelText: string,
  deterministic: string,
  allowed: Set<number>,
): { text: string; replaced: boolean } {
  const trimmed = modelText.trim();
  if (!trimmed || inventedDollars(trimmed, allowed).length > 0) {
    const note = trimmed
      ? "The model draft mentioned a dollar amount that is not in the findings, so this answer is the cited books instead."
      : "The model returned no text, so this answer is the cited books instead.";
    return { text: `${deterministic}\n\n${note}`, replaced: true };
  }
  return { text: trimmed, replaced: false };
}
