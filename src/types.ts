export const VARIANCE_TOLERANCE_CENTS = 5;

export type Direction = "reclaim" | "under_invoiced" | "over_invoiced" | "coverage";

export type FindingType =
  | "unused_licence"
  | "missing_chargeback"
  | "invoice_variance"
  | "stale_subscription"
  | "reserved_coverage_shortfall";

export type Severity = "high" | "medium" | "low";

export interface Tenant {
  id: string;
  name: string;
  vertical: string;
  accountId: string;
  region: string;
}

export interface UsageRow {
  rowId: string;
  accountId: string;
  tenantId: string;
  period: string;
  service: string;
  usageType: string;
  usageAmount: number;
  unit: string;
  unblendedCostCents: number;
  reservedHours: number | null;
  onDemandHours: number | null;
  /** Cents per hour. */
  reservedRateCents: number | null;
  /** Cents per hour. */
  onDemandRateCents: number | null;
  coverageBasisHours: number | null;
  sourceFile: string;
  line: number;
}

export interface LicenceRow {
  rowId: string;
  tenantId: string;
  sku: string;
  productName: string;
  billingModel: "seat" | "subscription";
  purchasedQuantity: number;
  activeQuantity: number;
  unitCostCents: number;
  termMonths: number;
  effectiveStart: string;
  effectiveEnd: string;
  linkedService: string;
  linkedUsageType: string;
  sourceFile: string;
  line: number;
}

export interface InvoiceRow {
  rowId: string;
  tenantId: string;
  invoiceId: string;
  period: string;
  description: string;
  sku: string;
  service: string;
  quantity: number;
  unitPriceCents: number;
  amountCents: number;
  sourceFile: string;
  line: number;
}

export interface Evidence {
  artefact: "usage" | "licence" | "invoice";
  sourceFile: string;
  rowId: string;
  line: number;
  fields: Record<string, string>;
}

export interface Finding {
  id: string;
  tenantId: string;
  period: string;
  type: FindingType;
  severity: Severity;
  direction: Direction;
  title: string;
  summary: string;
  impactCents: number;
  formula: string;
  inputs: Record<string, string>;
  evidence: Evidence[];
}

export interface Corpus {
  synthetic: true;
  period: string;
  periodLabel: string;
  notice: string;
  source: string;
  tenants: Tenant[];
  usage: UsageRow[];
  licences: LicenceRow[];
  invoices: InvoiceRow[];
}

export interface Totals {
  reclaimCents: number;
  underInvoicedCents: number;
  overInvoicedCents: number;
  coverageCents: number;
  findingCount: number;
}

export interface AuditEvent {
  id: string;
  at: string;
  action: "ask" | "explain" | "reconcile" | "memo";
  tool: string;
  input: Record<string, string>;
  outputSummary: string;
  mode: "mock" | "bedrock";
  modelId: string;
}
