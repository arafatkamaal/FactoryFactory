import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import type { RepoProfile } from "../spec/schema.js";

function readJsonIfExists(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function detectBaseBranch(repoPath: string): string {
  try {
    const out = execSync("git symbolic-ref --short HEAD", {
      cwd: repoPath,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    return out || "main";
  } catch {
    return "main";
  }
}

/**
 * Inspects a target repository to detect its language, package manager,
 * base branch, and verification commands without executing untrusted code.
 */
export function introspectRepo(repoPath: string): RepoProfile {
  const absPath = path.resolve(repoPath);
  const baseBranch = detectBaseBranch(absPath);
  const hasGitHubWorkflows = existsSync(path.join(absPath, ".github", "workflows"));

  const pkgPath = path.join(absPath, "package.json");
  const pkg = readJsonIfExists(pkgPath);

  if (pkg) {
    const scripts = (pkg.scripts ?? {}) as Record<string, string>;
    const deps = {
      ...((pkg.dependencies ?? {}) as Record<string, string>),
      ...((pkg.devDependencies ?? {}) as Record<string, string>),
    };
    const isTs = Boolean(deps.typescript || existsSync(path.join(absPath, "tsconfig.json")));
    const pm = existsSync(path.join(absPath, "pnpm-lock.yaml"))
      ? "pnpm"
      : existsSync(path.join(absPath, "yarn.lock"))
        ? "yarn"
        : "npm";

    const runPrefix = pm === "npm" ? "npm run" : pm;
    return {
      repoPath: absPath,
      language: isTs ? "typescript" : "javascript",
      packageManager: pm,
      baseBranch,
      detectedCommands: {
        lint: scripts.lint ? `${runPrefix} lint` : undefined,
        typecheck: scripts.typecheck ? `${runPrefix} typecheck` : undefined,
        test: scripts.test ? (pm === "npm" ? "npm test" : `${pm} test`) : undefined,
        build: scripts.build ? `${runPrefix} build` : undefined,
      },
      hasGitHubWorkflows,
    };
  }

  if (existsSync(path.join(absPath, "pyproject.toml"))) {
    const useUv = existsSync(path.join(absPath, "uv.lock"));
    const prefix = useUv ? "uv run " : "";
    return {
      repoPath: absPath,
      language: "python",
      packageManager: useUv ? "uv" : "pip",
      baseBranch,
      detectedCommands: {
        test: `${prefix}pytest`,
        lint: `${prefix}ruff check .`,
      },
      hasGitHubWorkflows,
    };
  }

  if (existsSync(path.join(absPath, "go.mod"))) {
    return {
      repoPath: absPath,
      language: "go",
      packageManager: "go",
      baseBranch,
      detectedCommands: {
        test: "go test ./...",
        build: "go build ./...",
      },
      hasGitHubWorkflows,
    };
  }

  if (existsSync(path.join(absPath, "Cargo.toml"))) {
    return {
      repoPath: absPath,
      language: "rust",
      packageManager: "cargo",
      baseBranch,
      detectedCommands: {
        test: "cargo test",
        build: "cargo build",
      },
      hasGitHubWorkflows,
    };
  }

  return {
    repoPath: absPath,
    language: "unknown",
    packageManager: "unknown",
    baseBranch,
    detectedCommands: {},
    hasGitHubWorkflows,
  };
}
