import { execSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compileFactory, parseFactorySpec } from "../src/compiler/expander.js";
import { buildPrBody } from "../src/pr/github-pr.js";
import { runTicket } from "../src/runtime/orchestrator.js";
import { runHoldoutEvaluation } from "../src/verify/holdout.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = path.join(tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

function makeGitRepo(prefix: string): string {
  const dir = makeTempDir(prefix);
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

describe("Phase 2: Holdout evaluation & PR evidence", () => {
  it("runs external holdout scenarios against the worktree", async () => {
    const repo = makeGitRepo("ff-holdout-repo");
    const holdoutDir = makeTempDir("ff-holdout-dir");

    writeFileSync(
      path.join(holdoutDir, "check-readme.mjs"),
      `import { existsSync } from "node:fs";
import path from "node:path";
if (!existsSync(path.join(process.env.FACTORY_WORKTREE, "README.md"))) process.exit(1);
console.log("README verified");
`,
    );

    const spec = parseFactorySpec(`
version: "1"
name: holdout-factory
macro: dark-factory
verification:
  autoDetect: false
  holdoutDir: ${holdoutDir}
  llmJudge: true
`);
    const compiled = compileFactory(spec, repo);
    const record = await runTicket(compiled, { id: "GH-10", title: "Holdout test" });

    expect(record.state).toBe("DONE");
    expect(record.holdoutPassed).toBe(true);
  });

  it("escalates when external holdout scenario fails", async () => {
    const repo = makeGitRepo("ff-holdout-fail");
    const holdoutDir = makeTempDir("ff-holdout-fail-dir");
    writeFileSync(path.join(holdoutDir, "fail.mjs"), "process.exit(1);");

    const res = await runHoldoutEvaluation(holdoutDir, repo, "GH-11", "Fail", false);
    expect(res.passed).toBe(false);
    expect(res.scenariosRun).toBe(1);
  });

  it("formats evidence-linked PR bodies", () => {
    const body = buildPrBody(
      {
        runId: "GH-1-abc",
        ticketId: "GH-1",
        ticketTitle: "Fix auth",
        ticketBody: "",
        macro: "bugfix",
        state: "PR",
        worktreePath: "/tmp/wt",
        branch: "factory/GH-1",
        repairAttempts: 1,
        elapsedMs: 420,
        createdAt: "",
        updatedAt: "",
        history: [{ state: "VERIFY", timestamp: "", status: "ok", summary: "passed" }],
      },
      "All tests passed",
    );
    expect(body).toContain("GH-1");
    expect(body).toContain("All tests passed");
    expect(body).toContain("Repair Attempts:** 1");
  });
});
