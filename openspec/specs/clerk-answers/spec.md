# clerk-answers Specification

## Purpose

Answer operator questions about the reconciliation in plain English, citing finding and source-row identifiers. Production calls Amazon Bedrock through a tool-using agent. Local runs without AWS credentials use a mock model on the same tools. The model does not invent dollar amounts.

## Requirements

### Requirement: Answers cite the findings store
An explanation or question answer SHALL be produced from tool results over the findings store. The answer SHALL name the finding identifiers and source row identifiers it relies on. Dollar amounts in the answer SHALL match the finding impacts.

#### Scenario: Reclaim question
- **WHEN** an operator asks which licences can be reclaimed this month
- **THEN** the answer lists only reclaim findings, each with its impact and a citation to the licence or invoice row, and the total equals the reclaim roll-up

#### Scenario: Under-invoiced question
- **WHEN** an operator asks which client is under-invoiced
- **THEN** the answer lists under-invoiced findings and does not treat coverage shortfalls as under-invoiced amounts

#### Scenario: Unknown question stays inside the books
- **WHEN** an operator asks about a client or amount that is not in the findings store
- **THEN** the answer says the books do not contain that information and does not invent a figure

### Requirement: Amazon Bedrock in production
When the runtime is configured for Bedrock, the clerk SHALL call Amazon Bedrock with the configured model id and SHALL apply the configured Bedrock Guardrail. The model id SHALL be configurable without a code change. A Bedrock failure in this mode SHALL be returned as an error and SHALL NOT be silently replaced by the mock.

#### Scenario: Production explain calls Bedrock
- **WHEN** an operator requests an explanation and the runtime mode is Bedrock
- **THEN** the response identifies Amazon Bedrock and the configured model id, and the call is made with the guardrail attached when a guardrail id is configured

### Requirement: Local mock fallback
When no AWS credentials are available, or the mode is set to mock, the clerk SHALL answer through the same tools using a deterministic mock model. The response SHALL say that the session used the local mock and name the Bedrock model id that production would call.

#### Scenario: Local ask without credentials
- **WHEN** an operator asks a question locally and no AWS credentials are present
- **THEN** the answer is still cited from findings and the response is labelled as a local mock of Amazon Bedrock

### Requirement: Synthetic framing and guardrail scope
The clerk SHALL send each model turn prefixed so it is explicitly about the synthetic demo books, unless the operator text already starts that way. The denied real-customer topic SHALL be limited to claims about a real company other than the fictional demo tenants. When the guardrail returns its blocked message, the clerk SHALL show the cited books instead of that blocked sentence.

#### Scenario: Built-in reclaim question is framed
- **WHEN** an operator asks which licences can be reclaimed this month
- **THEN** the text sent to the model starts with the synthetic-books framing and still contains the operator's question

#### Scenario: Guardrail holds the draft
- **WHEN** the model draft is the guardrail's blocked message and the question matches findings
- **THEN** the operator sees the cited findings and does not see the blocked sentence as the answer

### Requirement: Tool audit
Each tool invocation made while answering SHALL be returned to the console and recorded in the audit trail, including the tool name and its arguments.

#### Scenario: Tool calls are visible
- **WHEN** an operator asks a question that requires findings
- **THEN** the response includes the tool calls that retrieved those findings
