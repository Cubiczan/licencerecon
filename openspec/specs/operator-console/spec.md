# operator-console Specification

## Purpose

Give an MSP operator a no-login demo console over the reconciliation: tenants, artefacts, finding evidence, a downloadable memo, and an audit trail, with synthetic data labelled on every screen.

## Requirements

### Requirement: Open demo mode
The console SHALL be usable without an account. Every screen SHALL show a synthetic-demo-data banner. The console SHALL NOT present the bundled figures as results from a real customer engagement.

#### Scenario: Judge opens the overview
- **WHEN** an operator opens the console with no credentials
- **THEN** the overview lists the three tenants, the finding roll-up, and a visible synthetic-demo-data banner

### Requirement: Tenant artefacts and finding evidence
The console SHALL show each tenant's usage, licence, and invoice rows and SHALL open a finding with its formula, dollar impact, and source-row excerpts.

#### Scenario: Operator inspects a finding
- **WHEN** an operator opens a finding from a tenant
- **THEN** the view shows the impact, the formula inputs, and the evidence rows that produced it

### Requirement: Reconciliation rerun
The console SHALL offer a control that reruns reconciliation against the loaded artefacts and refreshes findings.

#### Scenario: Operator reruns reconciliation
- **WHEN** an operator runs reconciliation
- **THEN** the findings shown afterwards match a fresh run of the engine on the same artefacts

### Requirement: Chargeback memo
The system SHALL produce a plain-text memo for a finding whose dollar amounts are taken from that finding, labelled synthetic, and downloadable.

#### Scenario: Operator downloads a memo
- **WHEN** an operator requests the memo for a finding
- **THEN** the memo names the tenant, the impact, the formula, and the source row identifiers, and states that the data is synthetic

### Requirement: Markdown answers stay text-safe
The console SHALL render emphasis, inline code, and tight lists in a clerk answer as formatting. Any HTML in the answer SHALL be shown as text and SHALL NOT be interpreted as markup.

#### Scenario: Bold text renders
- **WHEN** an answer contains bold markdown
- **THEN** the console shows the emphasised words without the asterisks

#### Scenario: HTML is not executed
- **WHEN** an answer contains a script or image tag
- **THEN** the console shows that tag as text

### Requirement: Audit trail
The system SHALL record each clerk tool call and explanation request with the time, tool name, and a short result summary, and the console SHALL list those records.

#### Scenario: A question leaves an audit row
- **WHEN** an operator asks a question or requests an explanation
- **THEN** the audit log gains one or more rows describing the tool calls used to answer
