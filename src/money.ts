/** Integer cents. The reconciliation never does money math in binary floats. */

export function parseUsd(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const negative = trimmed.startsWith("-");
  const raw = negative ? trimmed.slice(1) : trimmed;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Not a USD amount: ${value}`);
  }
  const [dollars, fraction = ""] = raw.split(".");
  const cents = Number(dollars) * 100 + Number((fraction + "00").slice(0, 2));
  return negative ? -cents : cents;
}

export function parseUsdRequired(value: string, label: string): number {
  const cents = parseUsd(value);
  if (cents === null) throw new Error(`Missing USD amount for ${label}`);
  return cents;
}

/** $1,688.00 — grouped, always two decimals. */
export function formatUsd(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const fraction = (abs % 100).toString().padStart(2, "0");
  return `${sign}$${dollars.toLocaleString("en-US")}.${fraction}`;
}

/** 1688.00 — no symbol, no grouping. Used in formulas. */
export function formatPlain(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const fraction = (abs % 100).toString().padStart(2, "0");
  return `${sign}${dollars}.${fraction}`;
}

export function sumCents(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
