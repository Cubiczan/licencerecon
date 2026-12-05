import { constants } from "node:fs";
import { access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type ClerkMode = "mock" | "bedrock";

/**
 * auto (the local default): Bedrock only when AWS credentials are actually
 * configured. Otherwise the deterministic mock runs and says so.
 * bedrock: always call Amazon Bedrock. A failure is returned, never swapped for the mock.
 */
export async function resolveMode(): Promise<ClerkMode> {
  const requested = (process.env.BEDROCK_MODE ?? "auto").trim().toLowerCase();
  if (requested === "mock" || requested === "bedrock") return requested;
  return (await credentialsLookConfigured()) ? "bedrock" : "mock";
}

export async function credentialsLookConfigured(): Promise<boolean> {
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) return true;
  if (process.env.AWS_WEB_IDENTITY_TOKEN_FILE) return true;
  if (process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI || process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI) {
    return true;
  }
  const file = process.env.AWS_SHARED_CREDENTIALS_FILE ?? path.join(os.homedir(), ".aws", "credentials");
  try {
    await access(file, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function sessionLabel(mode: ClerkMode): string {
  return mode === "bedrock"
    ? "Live Amazon Bedrock"
    : "Local mock — no AWS credentials. Production calls Amazon Bedrock.";
}
