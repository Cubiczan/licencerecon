import { formatPlain, formatUsd } from "../money.js";
import { VARIANCE_TOLERANCE_CENTS, type Corpus, type Direction, type Evidence, type Finding, type InvoiceRow, type LicenceRow, type Severity, type Totals, type UsageRow } from "../types.js";

/**
 * Deterministic reconciliation. Dollar amounts come only from the artefact rows.
 * The same corpus always produces the same finding ids and impacts.
 */
export function reconcile(corpus: Corpus): Finding[] {
  const findings: Finding[] = [];
  for (const tenant of corpus.tenants) {
    const usage = corpus.usage.filter((row) => row.tenantId === tenant.id);
    const licences = corpus.licences.filter((row) => row.tenantId === tenant.id);
    const invoices = corpus.invoices.filter((row) => row.tenantId === tenant.id);
    findings.push(...seatFindings(corpus.period, licences, invoices));
    findings.push(...staleFindings(corpus.period, licences, usage, invoices));
    findings.push(...serviceFindings(corpus.period, tenant.id, usage, invoices));
    findings.push(...coverageFindings(corpus.period, usage));
  }
  return findings.sort((a, b) => a.id.localeCompare(b.id));
}

export function totalsFor(findings: Finding[]): Totals {
  const totals: Totals = {
    reclaimCents: 0,
    underInvoicedCents: 0,
    overInvoicedCents: 0,
    coverageCents: 0,
    findingCount: findings.length,
  };
  for (const finding of findings) {
    if (finding.direction === "reclaim") totals.reclaimCents += finding.impactCents;
    else if (finding.direction === "under_invoiced") totals.underInvoicedCents += finding.impactCents;
    else if (finding.direction === "over_invoiced") totals.overInvoicedCents += finding.impactCents;
    else totals.coverageCents += finding.impactCents;
  }
  return totals;
}

export function severityFor(impactCents: number, utilization?: number): Severity {
  if ((utilization !== undefined && utilization < 0.5) || impactCents >= 30_000) return "high";
  if (impactCents >= 5_000) return "medium";
  return "low";
}

function seatFindings(period: string, licences: LicenceRow[], invoices: InvoiceRow[]): Finding[] {
  const findings: Finding[] = [];
  for (const licence of licences) {
    if (licence.billingModel !== "seat") continue;
    const unused = licence.purchasedQuantity - licence.activeQuantity;
    if (unused <= 0) continue;
    const impact = unused * licence.unitCostCents;
    const utilization = licence.activeQuantity / licence.purchasedQuantity;
    const underUsed = utilization < 0.5;
    const invoiceRows = invoices.filter((row) => row.sku === licence.sku);
    findings.push({
      id: `f-${licence.tenantId}-unused-${licence.rowId}`,
      tenantId: licence.tenantId,
      period,
      type: "unused_licence",
      severity: severityFor(impact, utilization),
      direction: "reclaim",
      title: `${unused} ${underUsed ? "under-used" : "unused"} ${licence.productName} seats`,
      summary: `${licence.productName} has ${licence.purchasedQuantity} purchased seats and ${licence.activeQuantity} active. ${unused} seats at ${formatUsd(licence.unitCostCents)} are reclaimable.`,
      impactCents: impact,
      formula: "unused_seats * monthly_unit_cost",
      inputs: {
        purchased_seats: String(licence.purchasedQuantity),
        active_seats: String(licence.activeQuantity),
        unused_seats: String(unused),
        monthly_unit_cost_usd: formatPlain(licence.unitCostCents),
        utilization: utilization.toFixed(4),
        impact_usd: formatPlain(impact),
      },
      evidence: [
        licenceEvidence(licence),
        ...invoiceRows.map(invoiceEvidence),
      ],
    });
  }
  return findings;
}

function staleFindings(
  period: string,
  licences: LicenceRow[],
  usage: UsageRow[],
  invoices: InvoiceRow[],
): Finding[] {
  const findings: Finding[] = [];
  for (const licence of licences) {
    if (licence.billingModel !== "subscription") continue;
    if (!licence.linkedService || !licence.linkedUsageType) continue;
    const usageRows = usage.filter(
      (row) => row.service === licence.linkedService && row.usageType === licence.linkedUsageType,
    );
    if (usageRows.length === 0) continue;
    const usageAmount = usageRows.reduce((total, row) => total + row.usageAmount, 0);
    if (usageAmount !== 0) continue;
    const invoiceRows = invoices.filter((row) => row.sku === licence.sku);
    const amount = invoiceRows.reduce((total, row) => total + row.amountCents, 0);
    if (amount <= VARIANCE_TOLERANCE_CENTS) continue;
    findings.push({
      id: `f-${licence.tenantId}-stale-${licence.rowId}`,
      tenantId: licence.tenantId,
      period,
      type: "stale_subscription",
      severity: severityFor(amount),
      direction: "reclaim",
      title: `${licence.productName} is still invoiced with zero usage`,
      summary: `${licence.productName} recorded ${usageAmount} ${usageRows[0].unit} this period and the invoice still charges ${formatUsd(amount)}. The subscription can be stopped.`,
      impactCents: amount,
      formula: "invoiced_amount where linked usage amount is zero",
      inputs: {
        usage_amount: String(usageAmount),
        usage_unit: usageRows[0].unit,
        invoiced_usd: formatPlain(amount),
        impact_usd: formatPlain(amount),
      },
      evidence: [
        licenceEvidence(licence),
        ...usageRows.map(usageEvidence),
        ...invoiceRows.map(invoiceEvidence),
      ],
    });
  }
  return findings;
}

function serviceFindings(
  period: string,
  tenantId: string,
  usage: UsageRow[],
  invoices: InvoiceRow[],
): Finding[] {
  const findings: Finding[] = [];
  const services = [...new Set(usage.map((row) => row.service))].sort();
  for (const service of services) {
    const usageRows = usage.filter((row) => row.service === service);
    const invoiceRows = invoices.filter((row) => row.service === service);
    const cost = usageRows.reduce((total, row) => total + row.unblendedCostCents, 0);
    const invoiced = invoiceRows.reduce((total, row) => total + row.amountCents, 0);
    const gap = cost - invoiced;
    if (Math.abs(gap) <= VARIANCE_TOLERANCE_CENTS) continue;
    const direction: Direction = gap > 0 ? "under_invoiced" : "over_invoiced";
    const impact = Math.abs(gap);
    const missing = invoiceRows.length === 0;
    findings.push({
      id: `f-${tenantId}-${missing ? "chargeback" : "variance"}-${service}`,
      tenantId,
      period,
      type: missing ? "missing_chargeback" : "invoice_variance",
      severity: severityFor(impact),
      direction,
      title: missing
        ? `${service} usage has no invoice line`
        : `${service} invoice ${gap > 0 ? "is below" : "is above"} unblended cost`,
      summary: missing
        ? `${service} unblended cost is ${formatUsd(cost)} and the client invoice has no line for that service.`
        : `${service} unblended cost is ${formatUsd(cost)} and the invoice charges ${formatUsd(invoiced)}.`,
      impactCents: impact,
      formula: missing ? "sum(unblended_cost) with no invoice line" : "sum(unblended_cost) - sum(invoice_amount)",
      inputs: {
        service,
        unblended_cost_usd: formatPlain(cost),
        invoiced_usd: formatPlain(invoiced),
        impact_usd: formatPlain(impact),
      },
      evidence: [...usageRows.map(usageEvidence), ...invoiceRows.map(invoiceEvidence)],
    });
  }
  return findings;
}

function coverageFindings(period: string, usage: UsageRow[]): Finding[] {
  const findings: Finding[] = [];
  for (const row of usage) {
    if (
      row.onDemandHours === null ||
      row.reservedRateCents === null ||
      row.onDemandRateCents === null ||
      row.onDemandHours <= 0
    ) {
      continue;
    }
    const rateGap = row.onDemandRateCents - row.reservedRateCents;
    const impact = row.onDemandHours * rateGap;
    if (impact <= VARIANCE_TOLERANCE_CENTS) continue;
    const basis = row.coverageBasisHours;
    const additional =
      basis && basis > 0 ? String(Math.ceil(row.onDemandHours / basis)) : "";
    findings.push({
      id: `f-${row.tenantId}-coverage-${row.service}`,
      tenantId: row.tenantId,
      period,
      type: "reserved_coverage_shortfall",
      severity: severityFor(impact),
      direction: "coverage",
      title: `${row.service} reserved coverage shortfall`,
      summary: basis
        ? `${row.service} ran ${row.onDemandHours} on-demand hours above the reserved rate. At ${basis} hours per reservation-month, that is ${additional} more reservations of ${row.usageType}. The avoidable premium is ${formatUsd(impact)}. This is separate from any invoice gap on the same service.`
        : `${row.service} ran ${row.onDemandHours} on-demand hours. The avoidable premium versus the reserved rate is ${formatUsd(impact)}.`,
      impactCents: impact,
      formula: "on_demand_hours * (on_demand_rate - reserved_rate)",
      inputs: {
        service: row.service,
        usage_type: row.usageType,
        on_demand_hours: String(row.onDemandHours),
        reserved_hours: String(row.reservedHours ?? ""),
        on_demand_rate_usd: formatPlain(row.onDemandRateCents),
        reserved_rate_usd: formatPlain(row.reservedRateCents),
        coverage_basis_hours: basis ? String(basis) : "",
        additional_reservations: additional,
        impact_usd: formatPlain(impact),
      },
      evidence: [usageEvidence(row)],
    });
  }
  return findings;
}

function licenceEvidence(row: LicenceRow): Evidence {
  return {
    artefact: "licence",
    sourceFile: row.sourceFile,
    rowId: row.rowId,
    line: row.line,
    fields: {
      sku: row.sku,
      product_name: row.productName,
      billing_model: row.billingModel,
      purchased_quantity: String(row.purchasedQuantity),
      active_quantity: String(row.activeQuantity),
      unit_cost_usd: formatPlain(row.unitCostCents),
    },
  };
}

function usageEvidence(row: UsageRow): Evidence {
  return {
    artefact: "usage",
    sourceFile: row.sourceFile,
    rowId: row.rowId,
    line: row.line,
    fields: {
      service: row.service,
      usage_type: row.usageType,
      usage_amount: String(row.usageAmount),
      unit: row.unit,
      unblended_cost_usd: formatPlain(row.unblendedCostCents),
      reserved_hours: row.reservedHours === null ? "" : String(row.reservedHours),
      on_demand_hours: row.onDemandHours === null ? "" : String(row.onDemandHours),
    },
  };
}

function invoiceEvidence(row: InvoiceRow): Evidence {
  return {
    artefact: "invoice",
    sourceFile: row.sourceFile,
    rowId: row.rowId,
    line: row.line,
    fields: {
      invoice_id: row.invoiceId,
      description: row.description,
      sku: row.sku,
      service: row.service,
      quantity: String(row.quantity),
      amount_usd: formatPlain(row.amountCents),
    },
  };
}
