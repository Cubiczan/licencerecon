import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { loadCorpusFromDirectory, loadCorpusFromFiles } from "./corpus.js";
import { App } from "./app.js";
import type { AuditStore } from "./audit.js";
import { handleRequest, type Reply } from "./http.js";
import { generatedDir } from "./paths.js";
import type { AuditEvent } from "./types.js";

interface HttpApiEvent {
  requestContext?: { http?: { method?: string } };
  rawPath?: string;
  rawQueryString?: string;
  body?: string;
  isBase64Encoded?: boolean;
}

let appPromise: Promise<App> | undefined;

export async function handler(event: HttpApiEvent) {
  const app = await ready();
  const method = event.requestContext?.http?.method ?? "GET";
  const path = event.rawPath ?? "/";
  const query = event.rawQueryString ? `?${event.rawQueryString}` : "";
  const raw = !event.body ? "" : event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  const reply = await handleRequest(app, method, `${path}${query}`, raw);
  return toApigw(reply);
}

async function ready(): Promise<App> {
  if (!appPromise) appPromise = build();
  return appPromise;
}

async function build(): Promise<App> {
  const app = new App(loadCorpus, "bedrock", dynamoAudit());
  await app.init();
  return app;
}

async function loadCorpus() {
  const bucket = process.env.ARTEFACT_BUCKET?.trim();
  const prefix = (process.env.ARTEFACT_PREFIX ?? "corpus").replace(/\/$/, "");
  if (bucket) {
    try {
      const files = await readBucket(bucket, prefix);
      if (files["tenants.json"]) {
        return loadCorpusFromFiles(files, `s3://${bucket}/${prefix}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "S3 read failed";
      process.stderr.write(`Corpus bucket read failed, using the bundled files: ${message}\n`);
    }
  }
  return loadCorpusFromDirectory(generatedDir(), "bundled:data/generated");
}

async function readBucket(bucket: string, prefix: string): Promise<Record<string, string>> {
  const s3 = new S3Client({});
  const files: Record<string, string> = {};
  let token: string | undefined;
  do {
    const listed = await s3.send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: `${prefix}/`,
      ContinuationToken: token,
    }));
    for (const object of listed.Contents ?? []) {
      if (!object.Key || object.Key.endsWith("/")) continue;
      const relative = object.Key.slice(prefix.length + 1);
      const got = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: object.Key }));
      files[relative] = (await got.Body?.transformToString("utf8")) ?? "";
    }
    token = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (token);
  return files;
}

function dynamoAudit(): AuditStore {
  const table = process.env.AUDIT_TABLE?.trim();
  if (!table) return memoryAudit();
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  return {
    async append(event: AuditEvent) {
      await doc.send(new PutCommand({
        TableName: table,
        Item: { pk: "AUDIT", sk: `${event.at}#${event.id}`, ...event },
      }));
    },
    async list() {
      const result = await doc.send(new QueryCommand({
        TableName: table,
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": "AUDIT" },
        ScanIndexForward: false,
        Limit: 50,
      }));
      return (result.Items ?? []).map((item) => ({
        id: String(item.id),
        at: String(item.at),
        action: item.action as AuditEvent["action"],
        tool: String(item.tool),
        input: (item.input ?? {}) as Record<string, string>,
        outputSummary: String(item.outputSummary ?? ""),
        mode: item.mode === "bedrock" ? "bedrock" : "mock",
        modelId: String(item.modelId ?? ""),
      }));
    },
  };
}

function memoryAudit(): AuditStore {
  const events: AuditEvent[] = [];
  return {
    async append(event) {
      events.unshift(event);
    },
    async list() {
      return events;
    },
  };
}

function toApigw(reply: Reply) {
  return {
    statusCode: reply.status,
    headers: reply.headers,
    body: reply.body,
  };
}
