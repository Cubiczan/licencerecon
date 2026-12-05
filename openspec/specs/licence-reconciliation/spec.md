# licence-reconciliation Specification

## Purpose

Reconcile synthetic AWS usage, software-licence entitlements, and MSP client invoices into typed findings whose dollar impacts and source-row citations are reproducible from the bundled seed.

## Requirements

### Requirement: Synthetic multi-tenant corpus
The system SHALL ship a checked-in seed and generated artefacts for at least three fictional tenants in retail, payments, and distribution. Every figure SHALL be labelled synthetic. The corpus SHALL NOT use real customer names, mining themes, or critical-minerals themes.

#### Scenario: Three tenants load
- **WHEN** the bundled corpus is loaded
- **THEN** Northshore Retail Co., Lakeside Payments Ltd., and Harbour Distribution Inc. are present, each with usage, licence, and invoice artefacts for the same billing period

#### Scenario: Regenerated artefacts match the seed
- **WHEN** the generator runs against the checked-in seed
- **THEN** the generated artefact files are byte-stable and match the files committed in the repository

### Requirement: Deterministic findings
The reconciliation engine SHALL emit findings only from artefact rows. Each finding SHALL include a stable identifier, a type, a severity, a direction, an impact in US dollars computed in integer cents, the formula inputs, and evidence pointers to source row identifiers. The same corpus SHALL always produce the same finding identifiers and amounts.

#### Scenario: Unused seats are reclaimable
- **WHEN** a seat licence has more purchased seats than active seats
- **THEN** the engine emits one unused-licence finding whose impact equals the unused seat count times the monthly unit cost, citing the licence row

#### Scenario: Usage with no invoice is a missing chargeback
- **WHEN** a service has a positive unblended cost and no invoice line for that service
- **THEN** the engine emits one missing-chargeback finding for the summed cost of that service

#### Scenario: Invoice below usage is under-invoiced
- **WHEN** an invoice line exists for a service and the invoiced amount differs from the summed unblended cost by more than five cents
- **THEN** the engine emits one invoice-variance finding whose impact is the cost minus the invoiced amount

#### Scenario: Zero usage with a live subscription is stale
- **WHEN** a subscription licence is linked to a usage row whose usage amount is zero and an invoice still charges for it
- **THEN** the engine emits one stale-subscription finding for the invoiced amount and does not also emit an invoice variance for that matched amount

#### Scenario: On-demand hours are a coverage shortfall
- **WHEN** a usage row records on-demand hours, a reserved rate, and an on-demand rate
- **THEN** the engine emits one reserved-coverage finding whose impact is the on-demand hours times the rate difference, separate from any invoice variance on the same service

#### Scenario: Matched rows stay quiet
- **WHEN** a usage total equals its invoice amount within five cents and a seat licence is fully active and billed at the purchased quantity
- **THEN** the engine emits no finding for those rows

### Requirement: No double-counted rollup
The system SHALL roll findings up into reclaim, under-invoiced, and coverage buckets without placing the same finding in more than one bucket.

#### Scenario: Dashboard totals match the findings
- **WHEN** findings for the bundled corpus are totalled by direction
- **THEN** the reclaim, under-invoiced, and coverage sums equal the sum of finding impacts in each direction
