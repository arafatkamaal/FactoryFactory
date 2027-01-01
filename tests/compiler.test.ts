import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compileFactory, parseFactorySpec } from "../src/compiler/expander.js";
import { introspectRepo } from "../src/introspect/introspector.js";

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

describe("introspectRepo & compileFactory", () => {
  it("detects TypeScript/npm projects and compiles a .factory bundle", () => {
    const repo = makeTempDir("ff-ts");
    writeFileSync(
      path.join(repo, "package.json"),
      JSON.stringify({
        name: "sample-app",
        scripts: {
          lint: "eslint .",
          typecheck: "tsc --noEmit",
          test: "vitest run",
          build: "tsc",
        },
        devDependencies: { typescript: "^5.7.0" },
      }),
    );

    const profile = introspectRepo(repo);
    expect(profile.language).toBe("typescript");
    expect(profile.packageManager).toBe("npm");
    expect(profile.detectedCommands.test).toBe("npm test");

    const spec = parseFactorySpec(`
version: "1"
name: sample-factory
macro: bugfix
target:
  repo: .
`);

    const compiled = compileFactory(spec, repo);
    expect(compiled.resolvedCommands.typecheck).toBe("npm run typecheck");
    expect(existsSync(path.join(repo, ".factory", "compiled.json"))).toBe(true);
    expect(existsSync(path.join(repo, ".factory", "prompts", "implement.md"))).toBe(true);
  });

  it("compiles dark-factory without PR state", () => {
    const repo = makeTempDir("ff-dark");
    const spec = parseFactorySpec(`
version: "1"
name: dark-runner
macro: dark-factory
`);
    const compiled = compileFactory(spec, repo);
    expect(compiled.states).not.toContain("PR");
    expect(compiled.states).toContain("DONE");
  });
});
