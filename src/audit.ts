import { randomUUID } from "node:crypto";
import type { AuditEvent } from "./types.js";
import type { ClerkMode } from "./clerk/mode.js";

export interface AuditStore {
  append(event: AuditEvent): Promise<void>;
  list(): Promise<AuditEvent[]>;
}

export class MemoryAudit implements AuditStore {
  private events: AuditEvent[] = [];

  async append(event: AuditEvent): Promise<void> {
    this.events.unshift(event);
    this.events = this.events.slice(0, 200);
  }

  async list(): Promise<AuditEvent[]> {
    return [...this.events];
  }
}

export function auditEvent(
  action: AuditEvent["action"],
  tool: string,
  input: Record<string, string>,
  outputSummary: string,
  mode: ClerkMode,
  model: string,
): AuditEvent {
  return {
    id: `aud_${randomUUID()}`,
    at: new Date().toISOString(),
    action,
    tool,
    input,
    outputSummary,
    mode,
    modelId: model,
  };
}
