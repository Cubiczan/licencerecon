import { renderMarkdown } from "./markdown.js";

const main = document.querySelector("#main");
const chips = document.querySelector("#chips");

const state = { overview: null };

const PROMPTS = [
  "Which licences can we reclaim this month?",
  "Which client is under-invoiced?",
  "Where is reserved coverage short?",
];

async function api(path, options) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options,
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, String(value));
  }
  for (const child of [].concat(children)) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function route() {
  const hash = location.hash.replace(/^#/, "") || "/";
  document.querySelectorAll("nav a").forEach((link) => {
    const nav = link.dataset.nav;
    const active = (nav === "overview" && (hash === "/" || hash.startsWith("/tenants") || hash.startsWith("/findings")))
      || (nav === "ask" && hash.startsWith("/ask"))
      || (nav === "audit" && hash.startsWith("/audit"));
    link.classList.toggle("active", active);
  });
  render(hash).catch((error) => {
    main.replaceChildren(el("p", { class: "error" }, error.message));
  });
}

async function ensureOverview() {
  if (!state.overview) state.overview = await api("/api/overview");
  paintChips(state.overview);
  return state.overview;
}

function paintChips(meta) {
  chips.replaceChildren(
    el("span", { class: "chip", dataset: { testid: "bedrock-chip" } }, [
      el("strong", {}, "Amazon Bedrock"),
      ` · ${meta.modelId}`,
    ]),
    el("span", { class: "chip" }, meta.sessionLabel),
    el("span", { class: "chip" }, meta.periodLabel),
  );
}

async function render(hash) {
  const overview = await ensureOverview();
  if (hash === "/" ) return renderOverview(overview);
  if (hash.startsWith("/tenants/")) return renderTenant(hash.split("/")[2]);
  if (hash.startsWith("/findings/")) return renderFinding(hash.split("/")[2]);
  if (hash.startsWith("/ask")) return renderAsk();
  if (hash.startsWith("/audit")) return renderAudit();
  return renderOverview(overview);
}

function renderOverview(overview) {
  const run = el("button", { class: "ghost", dataset: { testid: "reconcile" }, onclick: async (event) => {
    event.currentTarget.disabled = true;
    await api("/api/reconcile", { method: "POST", body: "{}" });
    state.overview = null;
    route();
  } }, "Run reconciliation");

  main.replaceChildren(
    el("h1", {}, "November books"),
    el("p", { class: "lede" }, "Three managed tenants. Usage, licence entitlements, and the MSP invoice are reconciled in cents. Amazon Bedrock explains the findings. It does not invent the dollars."),
    el("div", { class: "toolbar" }, [run, el("span", { class: "status" }, `Source ${overview.source} · ${overview.totals.findingCount} findings`)]),
    el("section", { class: "kpis" }, [
      kpi("Reclaimable", overview.totals.reclaimUsd, "reclaim", "kpi-reclaim"),
      kpi("Under-invoiced", overview.totals.underInvoicedUsd, "under", "kpi-under"),
      kpi("Coverage premium", overview.totals.coverageUsd, "coverage", "kpi-coverage"),
      kpi("Findings", String(overview.totals.findingCount), "", "kpi-count"),
    ]),
    el("section", { class: "tenant-grid" }, overview.tenants.map(tenantCard)),
    findingsTable(overview.findings),
  );
}

function kpi(label, value, kind, testid) {
  return el("article", { class: `kpi ${kind}`, dataset: { testid } }, [
    el("span", {}, label),
    el("strong", {}, value),
  ]);
}

function tenantCard(tenant) {
  return el("article", { class: "card", dataset: { testid: `tenant-${tenant.id}` } }, [
    el("a", { class: "title", href: `#/tenants/${tenant.id}` }, tenant.name),
    el("div", { class: "meta" }, `${tenant.vertical} · account ${tenant.accountId}`),
    el("div", { class: "pills" }, [
      el("span", { class: "pill" }, `Reclaim ${tenant.reclaimUsd}`),
      el("span", { class: "pill" }, `Under-invoiced ${tenant.underInvoicedUsd}`),
      el("span", { class: "pill" }, `${tenant.findingCount} findings`),
    ]),
  ]);
}

function findingsTable(findings) {
  const body = el("tbody", {}, findings.map((finding) => {
    const row = el("tr", { class: "clickable", onclick: () => { location.hash = `#/findings/${finding.id}`; } }, [
      el("td", {}, el("a", { href: `#/findings/${finding.id}` }, finding.tenantName)),
      el("td", {}, finding.title),
      el("td", {}, el("span", { class: `dir ${finding.direction}` }, finding.direction.replaceAll("_", " "))),
      el("td", {}, el("span", { class: `sev ${finding.severity}` }, finding.severity)),
      el("td", {}, finding.impactUsd),
    ]);
    return row;
  }));
  return el("section", { class: "panel" }, [
    el("h2", {}, "Findings"),
    el("table", {}, [
      el("thead", {}, el("tr", {}, ["Tenant", "Finding", "Direction", "Severity", "Impact"].map((label) => el("th", {}, label)))),
      body,
    ]),
  ]);
}

async function renderTenant(id) {
  const detail = await api(`/api/tenants/${id}`);
  const tenant = detail.tenant;
  main.replaceChildren(
    el("p", { class: "status" }, el("a", { href: "#/" }, "All tenants")),
    el("h1", {}, tenant.name),
    el("p", { class: "lede" }, `${tenant.vertical} · AWS account ${tenant.accountId} · ${detail.periodLabel}. Figures below are the source rows, not a model summary.`),
    el("section", { class: "artefacts" }, [
      artefactTable("Usage", "artefact-usage", detail.usage, ["Row", "Service", "Type", "Amount", "Cost"], (row) => [
        row.rowId, row.service, row.usageType, `${row.usageAmount} ${row.unit}`, money(row.unblendedCostCents),
      ]),
      artefactTable("Licences", "artefact-licences", detail.licences, ["Row", "Product", "Purchased", "Active", "Unit"], (row) => [
        row.rowId, row.productName, String(row.purchasedQuantity), String(row.activeQuantity), money(row.unitCostCents),
      ]),
      artefactTable("Invoice", "artefact-invoices", detail.invoices, ["Row", "Description", "Ref", "Amount"], (row) => [
        row.rowId, row.description, row.service || row.sku, money(row.amountCents),
      ]),
    ]),
    findingsTable(detail.findings),
  );
}

function artefactTable(title, testid, rows, headers, cells) {
  return el("section", { class: "panel", dataset: { testid } }, [
    el("h2", {}, `${title} · ${rows.length}`),
    el("table", {}, [
      el("thead", {}, el("tr", {}, headers.map((header) => el("th", {}, header.replace(/Cents$/, ""))))),
      el("tbody", {}, rows.map((row) => el("tr", {}, cells(row).map((value) => el("td", {}, value))))),
    ]),
  ]);
}

function money(cents) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
}

async function renderFinding(id) {
  const detail = await api(`/api/findings/${id}`);
  const finding = detail.finding;
  const explain = el("div", { id: "explain-answer" });
  const button = el("button", { dataset: { testid: "explain" }, onclick: async (event) => {
    const target = event.currentTarget;
    target.disabled = true;
    explain.replaceChildren(el("p", { class: "status" }, "Asking Amazon Bedrock…"));
    try {
      const reply = await api("/api/explain", { method: "POST", body: JSON.stringify({ findingId: id }) });
      explain.replaceChildren(renderReply(reply));
    } catch (error) {
      explain.replaceChildren(el("p", { class: "error" }, error.message));
    } finally {
      target.disabled = false;
    }
  } }, "Explain with Amazon Bedrock");

  main.replaceChildren(
    el("p", { class: "status" }, el("a", { href: `#/tenants/${finding.tenantId}` }, finding.tenantName)),
    el("h1", {}, finding.title),
    el("div", { class: "pills" }, [
      el("span", { class: `dir ${finding.direction}` }, finding.direction.replaceAll("_", " ")),
      el("span", { class: `sev ${finding.severity}` }, finding.severity),
      el("span", { class: "pill", dataset: { testid: "impact" } }, finding.impactUsd),
    ]),
    el("div", { class: "split" }, [
      el("div", {}, [
        el("p", {}, finding.summary),
        el("pre", { class: "math", dataset: { testid: "formula" } }, `${finding.formula}\n${Object.entries(finding.inputs).map(([key, value]) => `${key}: ${value}`).join("\n")}`),
        el("div", { class: "toolbar" }, [
          button,
          el("a", { class: "button ghost", href: `/api/findings/${finding.id}/memo` }, "Download memo"),
        ]),
        explain,
      ]),
      el("div", { class: "evidence", dataset: { testid: "evidence" } }, finding.evidence.map((item) => el("article", {}, [
        el("h3", {}, `${item.artefact} · ${item.rowId}`),
        el("div", { class: "status" }, `${item.sourceFile} line ${item.line}`),
        el("div", { class: "kv" }, Object.entries(item.fields).flatMap(([key, value]) => [el("span", {}, key), el("span", {}, value || "—")])),
      ]))),
    ]),
  );
}

function renderAsk() {
  const input = el("textarea", { id: "ask-input", dataset: { testid: "ask-input" }, rows: "4" });
  input.style.width = "100%";
  input.style.font = "inherit";
  input.style.padding = "10px";
  input.style.borderRadius = "8px";
  input.style.border = "1px solid var(--line)";
  input.style.background = "var(--card)";
  const answer = el("div", { dataset: { testid: "ask-answer" } });
  const submit = el("button", { dataset: { testid: "ask-submit" }, onclick: () => submitAsk(input, answer, submit) }, "Ask");
  main.replaceChildren(
    el("h1", {}, "Ask the clerk"),
    el("p", { class: "lede" }, "Questions run through Strands Agents tools over the findings store. This console names Amazon Bedrock because that is the production model. A local run without credentials uses the mock and says so."),
    el("div", { class: "ask" }, [
      el("div", { class: "prompts" }, PROMPTS.map((prompt) => el("button", { onclick: () => { input.value = prompt; submitAsk(input, answer, submit); } }, prompt))),
      el("div", {}, [
        input,
        el("div", { class: "toolbar" }, [submit]),
        answer,
      ]),
    ]),
  );
}

async function submitAsk(input, answer, submit) {
  submit.disabled = true;
  answer.replaceChildren(el("p", { class: "status" }, "Calling the clerk…"));
  try {
    const reply = await api("/api/ask", { method: "POST", body: JSON.stringify({ question: input.value }) });
    answer.replaceChildren(renderReply(reply));
  } catch (error) {
    answer.replaceChildren(el("p", { class: "error" }, error.message));
  } finally {
    submit.disabled = false;
  }
}

function renderReply(reply) {
  const answer = el("div", { class: "answer", dataset: { testid: "answer-text" } });
  answer.innerHTML = renderMarkdown(reply.answer);
  return el("div", {}, [
    answer,
    el("p", { class: "status" }, `${reply.provider} · ${reply.modelId} · ${reply.sessionLabel}`),
    el("div", { class: "tools", dataset: { testid: "tool-calls" } }, (reply.toolCalls || []).map((call) => {
      const args = Object.entries(call.input || {}).map(([key, value]) => `${key}=${value}`).join(", ");
      return el("div", {}, `${call.tool}(${args}) → ${call.outputSummary}`);
    })),
  ]);
}

async function renderAudit() {
  const body = await api("/api/audit");
  main.replaceChildren(
    el("h1", {}, "Audit"),
    el("p", { class: "lede" }, "Every reconcile and every clerk tool call. In AWS these rows are stored in DynamoDB. Locally they stay in memory for this process."),
    el("section", { class: "panel", dataset: { testid: "audit" } }, [
      el("table", {}, [
        el("thead", {}, el("tr", {}, ["When", "Action", "Tool", "Result", "Runtime"].map((label) => el("th", {}, label)))),
        el("tbody", {}, body.events.map((event) => el("tr", {}, [
          el("td", {}, event.at.replace("T", " ").replace("Z", "Z")),
          el("td", {}, event.action),
          el("td", {}, event.tool),
          el("td", {}, event.outputSummary),
          el("td", {}, `${event.mode} · ${event.modelId}`),
        ]))),
      ]),
    ]),
  );
}

window.addEventListener("hashchange", route);
route();
