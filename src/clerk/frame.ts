/** Opening that the live guardrail already allows for these books. */
export const SYNTHETIC_FRAME = "From these synthetic demo books only";

/** Tell the model, and the guardrail, that the turn is about the fictional tenants. */
export function frameForModel(text: string): string {
  const trimmed = text.trim();
  if (trimmed.toLowerCase().startsWith(SYNTHETIC_FRAME.toLowerCase())) return trimmed;
  return `${SYNTHETIC_FRAME}, ${trimmed}`;
}
