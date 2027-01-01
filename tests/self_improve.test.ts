import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compileFactory, parseFactorySpec } from "../src/compiler/expander.js";
import { detectInstalledHarness } from "../src/harness/adapter.js";
import { analyzeRunsForGaps } from "../src/meta/self-improve.js";
import { runTicket } from "../src/runtime/orchestrator.js";

const tempDirs: string[] = [];

function makeGitRepo(prefix: string): string {
  const dir = path.join(tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  execSync("git init -b main", { cwd: dir, stdio: "ignore" });
  execSync('git config user.email "test@example.com"', { cwd: dir, stdio: "ignore" });
  execSync('git config user.name "Test User"', { cwd: dir, stdio: "ignore" });
  writeFileSync(path.join(dir, "README.md"), "# Test\n");
  execSync("git add . && git commit -m 'init'", { cwd: dir, stdio: "ignore" });
  return dir;
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("Harness auto-detection & recursive self-improvement", () => {
  it("detects installed coding CLIs in priority order and falls back to mock", () => {
    expect(detectInstalledHarness((b) => b === "opencode")).toBe("opencode");
    expect(detectInstalledHarness((b) => b === "claude" || b === "opencode")).toBe("claude-code");
    expect(detectInstalledHarness(() => false)).toBe("mock");
  });

  it("analyzes runs for gaps and appends lessons to .factory/lessons.md", async () => {
    const repo = makeGitRepo("ff-improve");
    const spec = parseFactorySpec(`
version: "1"
name: improve-test
macro: bugfix
harness:
  provider: mock
guardrails:
  maxRepairAttempts: 0
verification:
  autoDetect: false
  commands:
    test: "node -e 'process.exit(1)'"
`);
    const compiled = compileFactory(spec, repo);
    await runTicket(compiled, { id: "IMP-1", title: "Failing ticket" });

    const report = analyzeRunsForGaps(repo);
    expect(report.runsAnalyzed).toBe(1);
    expect(report.findings.some((f) => f.category === "mock-harness")).toBe(true);
    expect(report.findings.some((f) => f.category === "escalation")).toBe(true);
    expect(existsSync(report.lessonsFile)).toBe(true);
    expect(readFileSync(report.lessonsFile, "utf8")).toContain("IMP-1");
  });
});
