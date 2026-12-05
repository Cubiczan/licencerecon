import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(root, "docs/screenshots");
const port = 4173;
const base = `http://127.0.0.1:${port}`;

mkdirSync(shots, { recursive: true });

const server = startServer();
try {
  await waitForHealth();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByTestId("kpi-reclaim").waitFor();
  await page.screenshot({ path: path.join(shots, "01-overview.png") });

  await page.getByTestId("tenant-northshore").getByRole("link").click();
  await page.getByTestId("artefact-usage").waitFor();
  await page.getByTestId("artefact-licences").waitFor();
  await page.getByTestId("artefact-invoices").waitFor();
  await page.screenshot({ path: path.join(shots, "02-tenant-northshore.png"), fullPage: true });

  await page.getByText("36 unused Microsoft 365 Business Standard seats").click();
  await page.getByTestId("formula").waitFor();
  await page.getByTestId("evidence").waitFor();
  await page.getByTestId("explain").click();
  await page.getByTestId("answer-text").waitFor();
  await page.screenshot({ path: path.join(shots, "03-finding-detail.png"), fullPage: true });

  await page.goto(`${base}/#/ask`, { waitUntil: "networkidle" });
  await page.getByTestId("ask-input").fill("Which licences can we reclaim this month?");
  await page.getByTestId("ask-submit").click();
  await page.getByTestId("answer-text").waitFor();
  await page.getByText(/1,688\.00/).waitFor();
  await page.screenshot({ path: path.join(shots, "04-bedrock-ask.png"), fullPage: true });

  await page.goto(`${base}/#/audit`, { waitUntil: "networkidle" });
  await page.getByTestId("audit").waitFor();
  await page.screenshot({ path: path.join(shots, "06-audit.png") });

  await browser.close();
  await renderArchitecture();
  process.stdout.write("Screenshots written to docs/screenshots and docs/architecture.png\n");
} finally {
  server.kill("SIGTERM");
}

function startServer(): ChildProcess {
  return spawn("npx", ["tsx", "src/local.ts"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), BEDROCK_MODE: "mock" },
    stdio: ["ignore", "inherit", "inherit"],
  });
}

async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 20_000;
  let last = "not up";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : "connection failed";
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Local server did not become healthy: ${last}`);
}

async function renderArchitecture(): Promise<void> {
  const source = readFileSync(path.join(root, "docs/architecture.mmd"), "utf8");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:#fbf8f2"></body></html>`);
  await page.addScriptTag({ path: path.join(root, "node_modules/mermaid/dist/mermaid.min.js") });
  await page.evaluate(async (diagram) => {
    const api = (globalThis as unknown as { mermaid: { initialize: (config: unknown) => void; render: (id: string, text: string) => Promise<{ svg: string }> } }).mermaid;
    api.initialize({
      startOnLoad: false,
      securityLevel: "loose",
      theme: "neutral",
      flowchart: { htmlLabels: true, curve: "basis", padding: 16 },
    });
    const { svg } = await api.render("architecture", diagram);
    const doc = (globalThis as unknown as { document: { body: { innerHTML: string } } }).document;
    doc.body.innerHTML = `<div id="host" style="display:inline-block;background:#fbf8f2;padding:28px">${svg}</div>`;
  }, source);
  const host = page.locator("#host");
  await host.waitFor();
  const png = path.join(root, "docs/architecture.png");
  await host.screenshot({ path: png });
  await host.screenshot({ path: path.join(shots, "05-architecture.png") });
  await browser.close();
}
