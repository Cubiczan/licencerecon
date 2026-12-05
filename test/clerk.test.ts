import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadCorpusFromDirectory } from "../src/corpus.js";
import { reconcile, totalsFor } from "../src/engine/reconcile.js";
import { composeAnswer, selectFindings } from "../src/clerk/compose.js";
import { allowedCents, inventedDollars, settleAnswer } from "../src/clerk/dollars.js";
import { renderMemo } from "../src/clerk/memo.js";
import { tenantName } from "../src/clerk/compose.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const corpus = loadCorpusFromDirectory(path.join(root, "data/generated"));
const findings = reconcile(corpus);
const totals = totalsFor(findings);

test("reclaim question cites the four entitlements and no coverage premium", () => {
  const selected = selectFindings("Which licences can we reclaim this month?", corpus, findings);
  assert.equal(selected.unknown, null);
  assert.equal(selected.calls[0].tool, "list_findings");
  assert.equal(selected.calls[0].input.direction, "reclaim");
  const answer = composeAnswer(corpus, selected.findings, null);
  assert.match(answer, /1,688\.00/);
  assert.match(answer, /792\.00/);
  assert.match(answer, /f-northshore-unused-lic_ns_m365/);
  assert.match(answer, /lic_ns_m365/);
  assert.equal(answer.includes("175.20"), false);
  assert.equal(
    selected.findings.reduce((sum, finding) => sum + finding.impactCents, 0),
    totals.reclaimCents,
  );
});

test("under-invoiced question excludes the coverage bucket", () => {
  const selected = selectFindings("Which client is under-invoiced?", corpus, findings);
  const answer = composeAnswer(corpus, selected.findings, null);
  assert.match(answer, /Lakeside Payments Ltd\./);
  assert.match(answer, /408\.80/);
  assert.match(answer, /500\.80/);
  assert.equal(answer.includes("233.60"), false);
  assert.equal(answer.includes("f-lakeside-coverage"), false);
  assert.equal(selected.findings.every((finding) => finding.direction === "under_invoiced"), true);
});

test("an unknown client produces no invented amount", () => {
  const selected = selectFindings("What did Fjord Minerals save last quarter?", corpus, findings);
  assert.equal(selected.unknown, "Fjord Minerals");
  const answer = composeAnswer(corpus, selected.findings, selected.unknown);
  assert.match(answer, /no records for Fjord Minerals/);
  assert.equal(answer.includes("$"), false);
});

test("a model dollar that is not in the findings is replaced", () => {
  const selected = selectFindings("Which licences can we reclaim this month?", corpus, findings);
  const deterministic = composeAnswer(corpus, selected.findings, null);
  const allowed = allowedCents(selected.findings);
  assert.deepEqual(inventedDollars("Reclaim $792.00, total $1,688.00.", allowed), []);
  assert.deepEqual(inventedDollars("They saved $9,999.00.", allowed), [999900]);
  const settled = settleAnswer("They saved $9,999.00 on a real engagement.", deterministic, allowed);
  assert.equal(settled.replaced, true);
  assert.match(settled.text, /792\.00/);
  assert.match(settled.text, /cited books/);
  assert.equal(settled.text.includes("9,999.00"), false);
});

test("the memo is rendered from the finding and labelled synthetic", () => {
  const finding = findings.find((item) => item.id === "f-northshore-unused-lic_ns_m365");
  assert.ok(finding);
  const memo = renderMemo(finding, tenantName(corpus, finding.tenantId), corpus.periodLabel);
  assert.match(memo, /SYNTHETIC DEMO DATA/);
  assert.match(memo, /\$792\.00/);
  assert.match(memo, /lic_ns_m365/);
  assert.match(memo, /Northshore Retail Co\./);
  assert.match(memo, /No billing system was updated/);
});
