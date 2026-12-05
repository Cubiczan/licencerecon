import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Directory of this module when running under tsx. Empty under the CJS Lambda bundle. */
function moduleDir(): string | null {
  try {
    const url = import.meta.url;
    if (!url) return null;
    return path.dirname(fileURLToPath(url));
  } catch {
    return null;
  }
}

/** Repo root when running from src/ via tsx. Lambda sets DATA_DIR instead. */
export function generatedDir(): string {
  if (process.env.DATA_DIR) return process.env.DATA_DIR;
  const here = moduleDir();
  if (here) {
    const fromSrc = path.resolve(here, "../data/generated");
    if (existsSync(path.join(fromSrc, "tenants.json"))) return fromSrc;
  }
  return path.resolve(process.cwd(), "data/generated");
}

export function webDir(): string {
  if (process.env.WEB_DIR) return process.env.WEB_DIR;
  const here = moduleDir();
  if (here) {
    const fromSrc = path.resolve(here, "../web");
    if (existsSync(path.join(fromSrc, "index.html"))) return fromSrc;
  }
  return path.resolve(process.cwd(), "web");
}

export function modelId(): string {
  return process.env.BEDROCK_MODEL_ID?.trim() || "amazon.nova-micro-v1:0";
}
