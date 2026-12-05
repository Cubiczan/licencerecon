import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { App } from "../src/app.js";
import { MemoryAudit } from "../src/audit.js";
import { loadCorpusFromDirectory } from "../src/corpus.js";
import { createServer } from "../src/http.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function getJson(url: string, init?: RequestInit): Promise<Record<string, any>> {
  const response = await fetch(url, init);
  const body = (await response.json()) as Record<string, any>;
  assert.equal(response.ok, true, JSON.stringify(body));
  return body;
}

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const app = new App(
    async () => loadCorpusFromDirectory(path.join(root, "data/generated")),
    "mock",
    new MemoryAudit(),
  );
  await app.init();
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

test("local API serves the console, the books, a cited answer, and the audit", async () => {
  await withServer(async (base) => {
    const health = await getJson(`${base}/api/health`);
    assert.equal(health.ok, true);
    assert.equal(health.synthetic, true);
    assert.equal(health.mode, "mock");
    assert.equal(health.provider, "amazon-bedrock");

    const page = await fetch(`${base}/`).then((response) => response.text());
    assert.match(page, /LicenceRecon/);
    assert.match(page, /Synthetic demo data/);

    const overview = await getJson(`${base}/api/overview`);
    assert.equal(overview.totals.reclaimUsd, "$1,688.00");
    assert.equal(overview.totals.underInvoicedUsd, "$500.80");
    assert.equal(overview.totals.coverageUsd, "$233.60");
    assert.equal(overview.tenants.length, 3);

    const northshore = await getJson(`${base}/api/tenants/northshore`);
    assert.equal(northshore.usage.length > 0 && northshore.licences.length > 0 && northshore.invoices.length > 0, true);

    const memo = await fetch(`${base}/api/findings/f-northshore-unused-lic_ns_m365/memo`).then((response) => response.text());
    assert.match(memo, /SYNTHETIC DEMO DATA/);
    assert.match(memo, /\$792\.00/);

    const chargeback = await getJson(`${base}/api/findings/f-northshore-chargeback-AmazonS3`);
    assert.equal(chargeback.finding.impactUsd, "$92.00");
    const coverage = await getJson(`${base}/api/findings/f-lakeside-coverage-AmazonRDS`);
    assert.equal(coverage.finding.direction, "coverage");
    const varianceMemo = await fetch(`${base}/api/findings/f-lakeside-variance-AmazonRDS/memo`);
    assert.equal(varianceMemo.ok, true);
    assert.match(await varianceMemo.text(), /408\.80/);

    const ask = await getJson(`${base}/api/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "Which licences can we reclaim this month?" }),
    });
    assert.match(ask.answer, /1,688\.00/);
    assert.match(ask.answer, /lic_ns_m365/);
    assert.equal(ask.toolCalls[0].tool, "list_findings");
    assert.match(ask.sessionLabel, /Local mock/);

    const audit = await getJson(`${base}/api/audit`);
    assert.equal(audit.events.some((event: { tool: string }) => event.tool === "list_findings"), true);
  });
});
