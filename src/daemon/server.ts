import http from "node:http";
import type { CompiledFactory } from "../spec/schema.js";
import { runTicket } from "../runtime/orchestrator.js";
import { StateStore } from "../runtime/state-store.js";

export interface FactoryServerOptions {
  port?: number;
  compiled: CompiledFactory;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function renderDashboardHtml(compiled: CompiledFactory, store: StateStore): string {
  const runs = store.list();
  const rows = runs
    .map(
      (r) =>
        `<tr><td>${r.runId}</td><td>${r.ticketId}</td><td>${r.state}</td><td>${r.branch}</td><td>${r.repairAttempts}</td><td>${r.ticketTitle}</td></tr>`,
    )
    .join("");

  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${compiled.spec.name} — FactoryFactory</title>
<style>body{font-family:system-ui,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#f5f5f5}</style>
</head>
<body>
<h1>${compiled.spec.name} <small>(${compiled.spec.macro})</small></h1>
<p>Repo: <code>${compiled.repoProfile.repoPath}</code> | Harness: <code>${compiled.spec.harness.provider}</code></p>
<table><thead><tr><th>Run ID</th><th>Ticket</th><th>State</th><th>Branch</th><th>Repairs</th><th>Title</th></tr></thead>
<tbody>${rows || "<tr><td colspan='6'>No runs yet</td></tr>"}</tbody></table>
</body></html>`;
}

/**
 * Request handler for the FactoryFactory HTTP control plane (dashboard, /runs, /health, /webhook/github).
 */
export async function handleFactoryRequest(
  compiled: CompiledFactory,
  store: StateStore,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const url = req.url ?? "/";

  if (req.method === "GET" && url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        factory: compiled.spec.name,
        macro: compiled.spec.macro,
      }),
    );
    return;
  }

  if (req.method === "GET" && url === "/runs") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(store.list()));
    return;
  }

  if (req.method === "GET" && url === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(renderDashboardHtml(compiled, store));
    return;
  }

  if (req.method === "POST" && url === "/webhook/github") {
    try {
      const payload = await readJsonBody(req);
      const action = String(payload.action ?? "");
      const issue = payload.issue as
        | { number?: number; title?: string; body?: string; labels?: Array<{ name: string }> }
        | undefined;

      if (!issue || !issue.number || !["opened", "labeled"].includes(action)) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ignored: true }));
        return;
      }

      const issueLabels = (issue.labels ?? []).map((l) => l.name);
      const required = compiled.spec.intake.labels;
      const matches = required.length === 0 || required.some((l) => issueLabels.includes(l));

      if (!matches) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ignored: true, reason: "label mismatch" }));
        return;
      }

      void runTicket(compiled, {
        id: `GH-${issue.number}`,
        title: issue.title ?? `Issue #${issue.number}`,
        body: issue.body ?? "",
      });

      res.writeHead(202, { "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: true, ticketId: `GH-${issue.number}` }));
    } catch (err) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
}

/**
 * Creates the FactoryFactory HTTP control plane server.
 */
export function createFactoryServer(opts: FactoryServerOptions): http.Server {
  const store = new StateStore(opts.compiled.repoProfile.repoPath);
  return http.createServer((req, res) => {
    void handleFactoryRequest(opts.compiled, store, req, res);
  });
}
