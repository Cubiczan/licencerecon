import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeCsv } from "../src/csv.js";
import { parseUsd } from "../src/money.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const seedPath = path.join(repoRoot, "data/seed/demo.json");
const outRoot = path.join(repoRoot, "data/generated");

interface SeedTenant {
  id: string;
  name: string;
  vertical: string;
  accountId: string;
  region: string;
}

interface Seed {
  synthetic: true;
  period: string;
  periodLabel: string;
  notice: string;
  tenants: SeedTenant[];
  licences: Array<Record<string, string | number>>;
  usage: Array<Record<string, string>>;
  invoices: Array<Record<string, string>>;
}

const USAGE_HEADERS = [
  "row_id",
  "account_id",
  "tenant_id",
  "period",
  "service",
  "usage_type",
  "usage_amount",
  "unit",
  "unblended_cost_usd",
  "reserved_hours",
  "on_demand_hours",
  "reserved_rate_usd",
  "on_demand_rate_usd",
  "coverage_basis_hours",
];

const LICENCE_HEADERS = [
  "row_id",
  "tenant_id",
  "sku",
  "product_name",
  "billing_model",
  "purchased_quantity",
  "active_quantity",
  "unit_cost_usd",
  "term_months",
  "effective_start",
  "effective_end",
  "linked_service",
  "linked_usage_type",
];

const INVOICE_HEADERS = [
  "row_id",
  "tenant_id",
  "invoice_id",
  "period",
  "description",
  "sku",
  "service",
  "quantity",
  "unit_price_usd",
  "amount_usd",
];

function main(): void {
  const check = process.argv.includes("--check");
  const seed = JSON.parse(readFileSync(seedPath, "utf8")) as Seed;
  if (seed.synthetic !== true) throw new Error("Seed must be marked synthetic");
  const files = render(seed);
  const target = check ? path.join(os.tmpdir(), `licencerecon-check-${process.pid}`) : outRoot;
  if (check) rmSync(target, { recursive: true, force: true });
  for (const [relative, text] of Object.entries(files)) {
    const full = path.join(target, relative);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  if (!check) {
    process.stdout.write(`Wrote ${Object.keys(files).length} files under data/generated\n`);
    return;
  }
  const mismatches = compareTrees(target, outRoot);
  rmSync(target, { recursive: true, force: true });
  if (mismatches.length > 0) {
    process.stderr.write(`Generated artefacts differ from data/generated:\n${mismatches.join("\n")}\n`);
    process.stderr.write("Run npm run generate and commit the result.\n");
    process.exit(1);
  }
  process.stdout.write("data/generated matches the seed\n");
}

function render(seed: Seed): Record<string, string> {
  const accountOf = new Map(seed.tenants.map((tenant) => [tenant.id, tenant.accountId]));
  const files: Record<string, string> = {};
  files["tenants.json"] = `${JSON.stringify({
    synthetic: true,
    period: seed.period,
    periodLabel: seed.periodLabel,
    notice: seed.notice,
    tenants: seed.tenants,
  }, null, 2)}\n`;

  for (const tenant of seed.tenants) {
    const usage = seed.usage.filter((row) => row.tenantId === tenant.id);
    const licences = seed.licences.filter((row) => row.tenantId === tenant.id);
    const invoices = seed.invoices.filter((row) => row.tenantId === tenant.id);
    files[`${tenant.id}/usage.csv`] = writeCsv(
      USAGE_HEADERS,
      usage.map((row) => {
        assertRateMath(row);
        return [
          row.rowId,
          accountOf.get(tenant.id) ?? "",
          tenant.id,
          seed.period,
          row.service,
          row.usageType,
          row.usageAmount,
          row.unit,
          row.unblendedCostUsd,
          row.reservedHours,
          row.onDemandHours,
          row.reservedRateUsd,
          row.onDemandRateUsd,
          row.coverageBasisHours,
        ];
      }),
    );
    files[`${tenant.id}/licences.csv`] = writeCsv(
      LICENCE_HEADERS,
      licences.map((row) => [
        String(row.rowId),
        tenant.id,
        String(row.sku),
        String(row.productName),
        String(row.billingModel),
        String(row.purchasedQuantity),
        String(row.activeQuantity),
        String(row.unitCostUsd),
        String(row.termMonths),
        String(row.effectiveStart),
        String(row.effectiveEnd),
        String(row.linkedService ?? ""),
        String(row.linkedUsageType ?? ""),
      ]),
    );
    files[`${tenant.id}/invoices.csv`] = writeCsv(
      INVOICE_HEADERS,
      invoices.map((row) => {
        assertQuantityMath(row);
        return [
          row.rowId,
          tenant.id,
          row.invoiceId,
          seed.period,
          row.description,
          row.sku,
          row.service,
          row.quantity,
          row.unitPriceUsd,
          row.amountUsd,
        ];
      }),
    );
  }
  return files;
}

/** Reserved + on-demand hours must explain the unblended cost, when both rates are present. */
function assertRateMath(row: Record<string, string>): void {
  if (!row.reservedHours || !row.onDemandHours || !row.reservedRateUsd || !row.onDemandRateUsd) return;
  const reserved = Number(row.reservedHours) * (parseUsd(row.reservedRateUsd) ?? 0);
  const onDemand = Number(row.onDemandHours) * (parseUsd(row.onDemandRateUsd) ?? 0);
  const stated = parseUsd(row.unblendedCostUsd);
  if (stated !== reserved + onDemand) {
    throw new Error(
      `${row.rowId} unblended ${row.unblendedCostUsd} != reserved+on-demand cents ${reserved + onDemand}`,
    );
  }
}

function assertQuantityMath(row: Record<string, string>): void {
  const quantity = Number(row.quantity);
  const unit = parseUsd(row.unitPriceUsd) ?? 0;
  const amount = parseUsd(row.amountUsd);
  if (quantity * unit !== amount) {
    throw new Error(`${row.rowId} quantity * unit price != amount`);
  }
}

function compareTrees(actual: string, expected: string): string[] {
  const mismatches: string[] = [];
  const walk = (dir: string): string[] => {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...walk(full));
      else found.push(full);
    }
    return found;
  };
  const actualFiles = new Set(walk(actual).map((file) => path.relative(actual, file)));
  const expectedFiles = new Set(walk(expected).map((file) => path.relative(expected, file)));
  for (const relative of new Set([...actualFiles, ...expectedFiles])) {
    if (!expectedFiles.has(relative)) {
      mismatches.push(`missing committed file ${relative}`);
      continue;
    }
    if (!actualFiles.has(relative)) {
      mismatches.push(`unexpected committed file ${relative}`);
      continue;
    }
    const left = readFileSync(path.join(actual, relative), "utf8");
    const right = readFileSync(path.join(expected, relative), "utf8");
    if (left !== right) mismatches.push(`content differs ${relative}`);
  }
  return mismatches;
}

main();
