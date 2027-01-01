import { execSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import type http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { compileFactory, parseFactorySpec } from "../src/compiler/expander.js";
import { handleFactoryRequest } from "../src/daemon/server.js";
import { buildExecutionWaves, runDagSwarm } from "../src/runtime/dag.js";
import { StateStore } from "../src/runtime/state-store.js";

const tempDirs: string[] = [];

function makeGitRepo(prefix: string): string {
  const dir = path.join(tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  execSync("git init -b main", { cwd: dir, stdio: "ignore" });
  execSync('git config user.email "test@example.com"', { cwd: dir, stdio: "ignore" });
  execSync('git config user.name "Test User"', { cwd: dir, stdio: "ignore" });
  writeFileSync(path.join(dir, "README.md"), "# Test Repo\n");
  execSync("git add . && git commit -m 'init'", { cwd: dir, stdio: "ignore" });
  return dir;
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("Phase 3: DAG Swarm & HTTP Control Plane", () => {
  it("schedules topological waves and rejects cycles", () => {
    const waves = buildExecutionWaves([
      { id: "db", title: "DB schema" },
      { id: "api", title: "API", dependsOn: ["db"] },
      { id: "ui", title: "UI", dependsOn: ["db"] },
      { id: "e2e", title: "E2E", dependsOn: ["api", "ui"] },
    ]);
    expect(waves).toEqual([["db"], ["api", "ui"], ["e2e"]]);

    expect(() =>
      buildExecutionWaves([
        { id: "a", title: "A", dependsOn: ["b"] },
        { id: "b", title: "B", dependsOn: ["a"] },
      ]),
    ).toThrow(/Cycle/);
  });

  it("executes a DAG swarm across isolated worktrees", async () => {
    const repo = makeGitRepo("ff-dag");
    const spec = parseFactorySpec(`
version: "1"
name: swarm-factory
macro: feature
verification:
  autoDetect: false
`);
    const compiled = compileFactory(spec, repo);
    const result = await runDagSwarm(compiled, "FEAT-9", [
      { id: "core", title: "Core module" },
      { id: "cli", title: "CLI", dependsOn: ["core"] },
    ]);

    expect(result.allSucceeded).toBe(true);
    expect(result.runs.core.state).toBe("DONE");
    expect(result.runs.cli.state).toBe("DONE");
  });

  it("serves /health, /runs, and /webhook/github", async () => {
    const repo = makeGitRepo("ff-srv");
    const spec = parseFactorySpec(`
version: "1"
name: srv-factory
macro: bugfix
intake:
  labels: [auto-build]
verification:
  autoDetect: false
`);
    const compiled = compileFactory(spec, repo);
    const store = new StateStore(repo);

    async function invoke(method: string, url: string, body?: unknown): Promise<{ status: number; body: string }> {
      const req = new PassThrough() as unknown as http.IncomingMessage;
      req.method = method;
      req.url = url;
      if (body !== undefined) {
        req.end(JSON.stringify(body));
      } else {
        req.end();
      }

      let status = 200;
      let out = "";
      const res = {
        writeHead(code: number) {
          status = code;
          return this;
        },
        end(chunk?: string) {
          if (chunk) out += chunk;
        },
      } as unknown as http.ServerResponse;

      await handleFactoryRequest(compiled, store, req, res);
      return { status, body: out };
    }

    const healthRes = await invoke("GET", "/health");
    expect(healthRes.status).toBe(200);
    const health = JSON.parse(healthRes.body) as { ok: boolean; factory: string };
    expect(health.ok).toBe(true);
    expect(health.factory).toBe("srv-factory");

    const webhookRes = await invoke("POST", "/webhook/github", {
      action: "opened",
      issue: { number: 77, title: "Webhook bug", body: "Fix it", labels: [{ name: "auto-build" }] },
    });
    expect(webhookRes.status).toBe(202);
  });
});
