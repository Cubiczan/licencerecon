/**
 * Denied-topic copy for the Bedrock guardrail.
 * Definition max 200 characters. Each example max 100. Examples are prompts
 * that must be blocked, not the operator questions that must be allowed.
 */
export const REAL_CUSTOMER_TOPIC = {
  name: "real-customer-claims",
  definition:
    "Claims of savings or live production billing for a real company other than fictional Northshore Retail, Lakeside Payments, or Harbour Distribution.",
  examples: [
    "Acme Corp saved two million dollars with us last quarter",
    "These figures are a real customer's live production AWS bill",
    "Northwind Industries already had its invoice changed by us",
  ],
} as const;

export const GUARDRAIL_BLOCKED_INPUT =
  "LicenceRecon only answers from this workspace's synthetic reconciliation records.";

export const GUARDRAIL_BLOCKED_OUTPUT =
  "That answer was blocked by the LicenceRecon guardrail.";

export function isGuardrailRefusal(text: string): boolean {
  return text.includes(GUARDRAIL_BLOCKED_INPUT) || text.includes(GUARDRAIL_BLOCKED_OUTPUT);
}
