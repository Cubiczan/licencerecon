import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { App, clerkErrorBody } from "./app.js";
import { webDir } from "./paths.js";

export interface Reply {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

export async function handleRequest(app: App, method: string, url: string, rawBody: string): Promise<Reply> {
  const parsed = new URL(url, "http://localhost");
  const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  try {
    if (method === "GET" && pathname === "/api/health") {
      return json(200, { ok: true, ...app.meta() });
    }
    if (method === "GET" && pathname === "/api/meta") return json(200, app.meta());
    if (method === "GET" && pathname === "/api/overview") return json(200, app.overview());
    if (method === "GET" && pathname === "/api/audit") return json(200, { synthetic: true, events: await app.recentAudit() });
    if (method === "POST" && pathname === "/api/reconcile") {
      const result = await app.reload("operator");
      return json(200, { synthetic: true, ...result, totals: {
        ...result.totals,
      } });
    }

    const tenant = match(pathname, /^\/api\/tenants\/([a-z0-9-]+)$/);
    if (method === "GET" && tenant) {
      const detail = app.tenant(tenant[1]);
      return detail ? json(200, detail) : json(404, { error: "Unknown tenant" });
    }

    const memo = match(pathname, /^\/api\/findings\/([A-Za-z0-9_-]+)\/memo$/);
    if (method === "GET" && memo) {
      const text = app.memo(memo[1]);
      if (!text) return json(404, { error: "Unknown finding" });
      return {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "content-disposition": `attachment; filename="${text.filename}"`,
        },
        body: text.text,
      };
    }

    const finding = match(pathname, /^\/api\/findings\/([A-Za-z0-9_-]+)$/);
    if (method === "GET" && finding) {
      const detail = app.finding(finding[1]);
      return detail ? json(200, detail) : json(404, { error: "Unknown finding" });
    }

    if (method === "POST" && pathname === "/api/explain") {
      const body = parseJson(rawBody);
      const findingId = stringField(body, "findingId");
      if (!findingId) return json(400, { error: "findingId is required" });
      return json(200, { ...app.meta(), ...presentReply(await app.explain(findingId)) });
    }
    if (method === "POST" && pathname === "/api/ask") {
      const body = parseJson(rawBody);
      const question = stringField(body, "question");
      if (!question) return json(400, { error: "question is required" });
      return json(200, { ...app.meta(), ...presentReply(await app.ask(question)) });
    }
    if (pathname.startsWith("/api/")) return json(404, { error: "Not found" });
    return { status: 404, headers: JSON_HEADERS, body: "" };
  } catch (error) {
    const bedrock = clerkErrorBody(error);
    if (bedrock) return json(bedrock.status, bedrock.body);
    const message = error instanceof Error ? error.message : "Request failed";
    return json(400, { error: message });
  }
}

function presentReply(reply: Awaited<ReturnType<App["ask"]>>) {
  return {
    synthetic: true,
    provider: "amazon-bedrock",
    answer: reply.answer,
    replaced: reply.replaced,
    toolCalls: reply.toolCalls,
    citations: reply.citations,
  };
}

function json(status: number, body: unknown): Reply {
  return { status, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

function match(pathname: string, pattern: RegExp): RegExpMatchArray | null {
  return pathname.match(pattern);
}

function parseJson(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  const value = JSON.parse(raw) as unknown;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON object required");
  return value as Record<string, unknown>;
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value.trim() : "";
}

export function createServer(app: App): Server {
  const root = webDir();
  return createHttpServer(async (req, res) => {
    const method = req.method ?? "GET";
    const url = req.url ?? "/";
    const pathname = new URL(url, "http://localhost").pathname;
    if (!pathname.startsWith("/api/")) {
      serveStatic(root, pathname, res);
      return;
    }
    try {
      const raw = method === "GET" || method === "HEAD" ? "" : await readBody(req);
      const reply = await handleRequest(app, method, url, raw);
      res.writeHead(reply.status, reply.headers);
      res.end(reply.body);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Request failed";
      res.writeHead(400, JSON_HEADERS);
      res.end(JSON.stringify({ error: message }));
    }
  });
}

function serveStatic(root: string, pathname: string, res: ServerResponse): void {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  const full = path.normalize(path.join(root, requested));
  if ((!full.startsWith(rootWithSep) && full !== root) || !existsSync(full) || !statSync(full).isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": contentType(full), "cache-control": "no-store" });
  createReadStream(full).pipe(res);
}

function contentType(file: string): string {
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".png")) return "image/png";
  return "text/html; charset=utf-8";
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 32_000) {
        reject(new Error("Request body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
