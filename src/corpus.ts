import { readFileSync } from "node:fs";
import path from "node:path";
import { parseCsv } from "./csv.js";
import { parseUsd, parseUsdRequired } from "./money.js";
import type { Corpus, InvoiceRow, LicenceRow, Tenant, UsageRow } from "./types.js";

interface TenantsFile {
  synthetic: true;
  period: string;
  periodLabel: string;
  notice: string;
  tenants: Tenant[];
}

export function loadCorpusFromDirectory(dir: string, source?: string): Corpus {
  const files: Record<string, string> = {
    "tenants.json": readFileSync(path.join(dir, "tenants.json"), "utf8"),
  };
  const tenants = JSON.parse(files["tenants.json"]) as TenantsFile;
  for (const tenant of tenants.tenants) {
    for (const kind of ["usage", "licences", "invoices"] as const) {
      const key = `${tenant.id}/${kind}.csv`;
      files[key] = readFileSync(path.join(dir, tenant.id, `${kind}.csv`), "utf8");
    }
  }
  return loadCorpusFromFiles(files, source ?? `filesystem:${dir}`);
}

export function loadCorpusFromFiles(files: Record<string, string>, source: string): Corpus {
  const meta = JSON.parse(files["tenants.json"]) as TenantsFile;
  if (meta.synthetic !== true) {
    throw new Error("tenants.json must set synthetic: true");
  }
  const tenants = meta.tenants;
  const known = new Set(tenants.map((tenant) => tenant.id));
  const accountOf = new Map(tenants.map((tenant) => [tenant.id, tenant.accountId]));

  const usage: UsageRow[] = [];
  const licences: LicenceRow[] = [];
  const invoices: InvoiceRow[] = [];

  for (const tenant of tenants) {
    const usageFile = `data/generated/${tenant.id}/usage.csv`;
    const licenceFile = `data/generated/${tenant.id}/licences.csv`;
    const invoiceFile = `data/generated/${tenant.id}/invoices.csv`;
    parseCsv(requiredFile(files, `${tenant.id}/usage.csv`)).forEach((row, index) => {
      usage.push(parseUsage(row, index + 2, usageFile, known, accountOf, meta.period));
    });
    parseCsv(requiredFile(files, `${tenant.id}/licences.csv`)).forEach((row, index) => {
      licences.push(parseLicence(row, index + 2, licenceFile, known));
    });
    parseCsv(requiredFile(files, `${tenant.id}/invoices.csv`)).forEach((row, index) => {
      invoices.push(parseInvoice(row, index + 2, invoiceFile, known, meta.period));
    });
  }

  return {
    synthetic: true,
    period: meta.period,
    periodLabel: meta.periodLabel,
    notice: meta.notice,
    source,
    tenants,
    usage,
    licences,
    invoices,
  };
}

function requiredFile(files: Record<string, string>, key: string): string {
  const text = files[key];
  if (text === undefined) throw new Error(`Corpus is missing ${key}`);
  return text;
}

function parseUsage(
  row: Record<string, string>,
  line: number,
  sourceFile: string,
  known: Set<string>,
  accountOf: Map<string, string>,
  period: string,
): UsageRow {
  const tenantId = cell(row, "tenant_id");
  if (!known.has(tenantId)) throw new Error(`${sourceFile}:${line} unknown tenant ${tenantId}`);
  if (cell(row, "period") !== period) {
    throw new Error(`${sourceFile}:${line} period ${cell(row, "period")} does not match ${period}`);
  }
  const accountId = cell(row, "account_id");
  if (accountId !== accountOf.get(tenantId)) {
    throw new Error(`${sourceFile}:${line} account ${accountId} does not match tenant ${tenantId}`);
  }
  return {
    rowId: cell(row, "row_id"),
    accountId,
    tenantId,
    period,
    service: cell(row, "service"),
    usageType: cell(row, "usage_type"),
    usageAmount: Number(cell(row, "usage_amount")),
    unit: cell(row, "unit"),
    unblendedCostCents: parseUsdRequired(cell(row, "unblended_cost_usd"), `${sourceFile}:${line}`),
    reservedHours: optionalNumber(row.reserved_hours),
    onDemandHours: optionalNumber(row.on_demand_hours),
    reservedRateCents: optionalUsd(row.reserved_rate_usd),
    onDemandRateCents: optionalUsd(row.on_demand_rate_usd),
    coverageBasisHours: optionalNumber(row.coverage_basis_hours),
    sourceFile,
    line,
  };
}

function parseLicence(
  row: Record<string, string>,
  line: number,
  sourceFile: string,
  known: Set<string>,
): LicenceRow {
  const tenantId = cell(row, "tenant_id");
  if (!known.has(tenantId)) throw new Error(`${sourceFile}:${line} unknown tenant ${tenantId}`);
  const billingModel = cell(row, "billing_model");
  if (billingModel !== "seat" && billingModel !== "subscription") {
    throw new Error(`${sourceFile}:${line} bad billing_model ${billingModel}`);
  }
  return {
    rowId: cell(row, "row_id"),
    tenantId,
    sku: cell(row, "sku"),
    productName: cell(row, "product_name"),
    billingModel,
    purchasedQuantity: Number(cell(row, "purchased_quantity")),
    activeQuantity: Number(cell(row, "active_quantity")),
    unitCostCents: parseUsdRequired(cell(row, "unit_cost_usd"), `${sourceFile}:${line}`),
    termMonths: Number(cell(row, "term_months")),
    effectiveStart: cell(row, "effective_start"),
    effectiveEnd: cell(row, "effective_end"),
    linkedService: row.linked_service ?? "",
    linkedUsageType: row.linked_usage_type ?? "",
    sourceFile,
    line,
  };
}

function parseInvoice(
  row: Record<string, string>,
  line: number,
  sourceFile: string,
  known: Set<string>,
  period: string,
): InvoiceRow {
  const tenantId = cell(row, "tenant_id");
  if (!known.has(tenantId)) throw new Error(`${sourceFile}:${line} unknown tenant ${tenantId}`);
  if (cell(row, "period") !== period) {
    throw new Error(`${sourceFile}:${line} period does not match ${period}`);
  }
  return {
    rowId: cell(row, "row_id"),
    tenantId,
    invoiceId: cell(row, "invoice_id"),
    period,
    description: cell(row, "description"),
    sku: row.sku ?? "",
    service: row.service ?? "",
    quantity: Number(cell(row, "quantity")),
    unitPriceCents: parseUsdRequired(cell(row, "unit_price_usd"), `${sourceFile}:${line}`),
    amountCents: parseUsdRequired(cell(row, "amount_usd"), `${sourceFile}:${line}`),
    sourceFile,
    line,
  };
}

function cell(row: Record<string, string>, key: string): string {
  const value = row[key];
  if (value === undefined || value === "") throw new Error(`Missing ${key}`);
  return value;
}

function optionalNumber(value: string | undefined): number | null {
  if (!value || !value.trim()) return null;
  return Number(value);
}

function optionalUsd(value: string | undefined): number | null {
  if (!value || !value.trim()) return null;
  return parseUsd(value);
}
