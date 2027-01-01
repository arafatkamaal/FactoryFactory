import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractTasksFromPrompt,
  generateFactoryFromPrompt,
} from "../src/compiler/prompt-generator.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = path.join(tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("Prompt-to-FactorySpec generator", () => {
  it("extracts bulleted and numbered tasks from a prompt", () => {
    const tasks = extractTasksFromPrompt(`
Make a factory to fix all of these:
- Fix login timeout on empty token
2. Add rate limiting to /api/v1
* Resolve memory leak in worker
`);
    expect(tasks.map((t) => t.id)).toEqual(["TASK-1", "TASK-2", "TASK-3"]);
    expect(tasks[0].title).toBe("Fix login timeout on empty token");
    expect(tasks[1].title).toBe("Add rate limiting to /api/v1");
  });

  it("generates factory.yaml and .factory/tasks.yaml from a prompt", () => {
    const repo = makeTempDir("ff-prompt-gen");
    writeFileSync(
      path.join(repo, "package.json"),
      JSON.stringify({ name: "demo", scripts: { test: "vitest run" } }),
    );

    const res = generateFactoryFromPrompt(
      `Create a dark-factory in docker using GitHub issues to fix all of these:
- Fix null pointer in auth
- Fix pagination off-by-one`,
      repo,
      { harness: "mock" },
    );

    expect(res.spec.macro).toBe("dark-factory");
    expect(res.spec.sandbox.mode).toBe("docker");
    expect(res.spec.intake.provider).toBe("github-issues");
    expect(res.spec.guardrails.autonomy).toBe("dark");
    expect(res.tasks).toHaveLength(2);
    expect(existsSync(res.factoryYamlPath)).toBe(true);
    expect(res.tasksYamlPath && existsSync(res.tasksYamlPath)).toBe(true);
    expect(readFileSync(res.factoryYamlPath, "utf8")).toContain("dark-factory");
  });
});
