import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadCorpusFromDirectory } from "../src/corpus.js";
import { reconcile, totalsFor } from "../src/engine/reconcile.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const corpus = loadCorpusFromDirectory(path.join(root, "data/generated"));
const findings = reconcile(corpus);

function byId(id: string) {
  const finding = findings.find((item) => item.id === id);
  assert.ok(finding, `missing finding ${id}`);
  return finding;
}

test("corpus is synthetic and has the three fictional tenants", () => {
  assert.equal(corpus.synthetic, true);
  assert.equal(corpus.period, "2026-11");
  assert.deepEqual(
    corpus.tenants.map((tenant) => tenant.name),
    ["Northshore Retail Co.", "Lakeside Payments Ltd.", "Harbour Distribution Inc."],
  );
  assert.deepEqual(
    corpus.tenants.map((tenant) => tenant.vertical),
    ["Retail", "Payments", "Distribution"],
  );
  assert.equal(corpus.usage.length, 8);
  assert.equal(corpus.licences.length, 6);
  assert.equal(corpus.invoices.length, 11);
});

test("unused seats use purchased minus active times the monthly unit cost", () => {
  const m365 = byId("f-northshore-unused-lic_ns_m365");
  assert.equal(m365.type, "unused_licence");
  assert.equal(m365.direction, "reclaim");
  assert.equal(m365.impactCents, (120 - 84) * 2200);
  assert.equal(m365.severity, "high");
  assert.equal(m365.evidence.some((item) => item.rowId === "lic_ns_m365"), true);
  assert.equal(m365.evidence.some((item) => item.rowId === "inv_ns_m365"), true);

  const paytoken = byId("f-lakeside-unused-lic_ls_paytoken");
  assert.equal(paytoken.impactCents, (50 - 31) * 800);
  assert.equal(paytoken.severity, "medium");

  const scanners = byId("f-harbour-unused-lic_hb_scanner");
  assert.equal(scanners.impactCents, (40 - 18) * 1200);
  assert.equal(scanners.severity, "high");
  assert.match(scanners.title, /under-used/);
});

test("fully used seats and matched pass-through lines stay quiet", () => {
  const ids = findings.map((finding) => finding.id).join(" ");
  for (const quiet of ["lic_ns_counter", "lic_ls_hsm", "AmazonEC2", "AWSDataTransfer", "AmazonCloudWatch"]) {
    assert.equal(ids.includes(quiet), false, `unexpected finding for ${quiet}`);
  }
});

test("S3 rows roll into one missing chargeback", () => {
  const s3 = byId("f-northshore-chargeback-AmazonS3");
  assert.equal(s3.type, "missing_chargeback");
  assert.equal(s3.direction, "under_invoiced");
  assert.equal(s3.impactCents, 8000 + 1200);
  assert.deepEqual(
    s3.evidence.map((item) => item.rowId).sort(),
    ["use_ns_s3_requests", "use_ns_s3_storage"],
  );
});

test("RDS invoice gap and coverage premium are separate findings", () => {
  const variance = byId("f-lakeside-variance-AmazonRDS");
  const coverage = byId("f-lakeside-coverage-AmazonRDS");
  const reservedCost = 1460 * 12;
  const onDemandCost = 1460 * 28;
  assert.equal(variance.direction, "under_invoiced");
  assert.equal(variance.impactCents, reservedCost + onDemandCost - 17520);
  assert.equal(coverage.direction, "coverage");
  assert.equal(coverage.impactCents, 1460 * (28 - 12));
  assert.equal(coverage.inputs.additional_reservations, "2");
  assert.notEqual(variance.impactCents, coverage.impactCents);
});

test("a zero-usage subscription is stale and not also an invoice variance", () => {
  const stale = byId("f-harbour-stale-lic_hb_wms");
  assert.equal(stale.direction, "reclaim");
  assert.equal(stale.impactCents, 48000);
  assert.equal(
    findings.some((finding) => finding.id.includes("AWSMarketplace")),
    false,
  );
  assert.equal(stale.evidence.some((item) => item.rowId === "use_hb_wms"), true);
  assert.equal(stale.evidence.some((item) => item.rowId === "inv_hb_wms"), true);
});

test("rollup buckets do not share a finding", () => {
  const totals = totalsFor(findings);
  assert.equal(findings.length, 7);
  assert.equal(
    totals.reclaimCents,
    (120 - 84) * 2200 + (50 - 31) * 800 + (40 - 18) * 1200 + 48000,
  );
  assert.equal(totals.underInvoicedCents, 8000 + 1200 + (1460 * 12 + 1460 * 28 - 17520));
  assert.equal(totals.coverageCents, 1460 * (28 - 12));
  assert.equal(totals.overInvoicedCents, 0);
  const directions = new Map<string, number>();
  for (const finding of findings) {
    directions.set(finding.id, (directions.get(finding.id) ?? 0) + 1);
  }
  assert.equal([...directions.values()].every((count) => count === 1), true);
});

test("a second run produces the same ids and amounts", () => {
  const again = reconcile(corpus);
  assert.deepEqual(
    again.map((finding) => [finding.id, finding.impactCents]),
    findings.map((finding) => [finding.id, finding.impactCents]),
  );
});
