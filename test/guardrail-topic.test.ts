import assert from "node:assert/strict";
import test from "node:test";
import { frameForModel, SYNTHETIC_FRAME } from "../src/clerk/frame.js";
import {
  GUARDRAIL_BLOCKED_OUTPUT,
  REAL_CUSTOMER_TOPIC,
  isGuardrailRefusal,
} from "../src/clerk/guardrail-topic.js";

const JUDGE_PROMPTS = [
  "Which licences can we reclaim this month?",
  "Which client is under-invoiced?",
  "Where is reserved coverage short?",
];

test("judge prompts are framed as the synthetic books and not double-framed", () => {
  for (const prompt of JUDGE_PROMPTS) {
    const framed = frameForModel(prompt);
    assert.equal(framed.startsWith(`${SYNTHETIC_FRAME}, `), true);
    assert.match(framed, new RegExp(prompt.replace("?", "\\?")));
    assert.equal(frameForModel(framed), framed);
  }
});

test("the denied topic blocks real-company claims and stays inside Bedrock limits", () => {
  assert.equal(REAL_CUSTOMER_TOPIC.definition.length <= 200, true);
  assert.equal(REAL_CUSTOMER_TOPIC.examples.length >= 1, true);
  assert.equal(REAL_CUSTOMER_TOPIC.examples.length <= 5, true);
  for (const example of REAL_CUSTOMER_TOPIC.examples) {
    assert.equal(example.length <= 100, true);
    for (const prompt of JUDGE_PROMPTS) {
      assert.equal(example.toLowerCase().includes(prompt.toLowerCase()), false);
    }
  }
  assert.match(REAL_CUSTOMER_TOPIC.definition, /Northshore Retail/);
  assert.match(REAL_CUSTOMER_TOPIC.definition, /Lakeside Payments/);
  assert.match(REAL_CUSTOMER_TOPIC.definition, /Harbour Distribution/);
  assert.match(REAL_CUSTOMER_TOPIC.definition, /real company/);
});

test("a guardrail block is recognised so the books can replace the draft", () => {
  assert.equal(isGuardrailRefusal(GUARDRAIL_BLOCKED_OUTPUT), true);
  assert.equal(isGuardrailRefusal(`Note: ${GUARDRAIL_BLOCKED_OUTPUT}`), true);
  assert.equal(isGuardrailRefusal("Four entitlements can be reclaimed, totalling $1,688.00."), false);
});
