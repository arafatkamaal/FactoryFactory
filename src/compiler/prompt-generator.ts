import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { detectInstalledHarness } from "../harness/adapter.js";
import { introspectRepo } from "../introspect/introspector.js";
import {
  FactorySpecSchema,
  type FactorySpec,
  type HarnessProvider,
  type MacroKind,
} from "../spec/schema.js";

export interface ExtractedTask {
  id: string;
  title: string;
  body: string;
}

export interface GenerateFromPromptResult {
  spec: FactorySpec;
  tasks: ExtractedTask[];
  factoryYamlPath: string;
  tasksYamlPath: string | null;
}

function inferMacro(lower: string): MacroKind {
  if (/\b(dark[- ]factory|zero[- ]human|no[- ]human|holdout)\b/.test(lower)) return "dark-factory";
  if (/\b(pr[- ]shepherd|failing ci|review comment|ci failure)\b/.test(lower)) return "pr-shepherd";
  if (/\b(migrat|refactor|upgrade all|across all)\b/.test(lower)) return "migration";
  if (/\b(fix|bug|crash|regression|broken|error|issue)\b/.test(lower)) return "bugfix";
  return "feature";
}

function inferIntakeProvider(lower: string): "github-issues" | "linear" | "local-queue" {
  if (/\b(github|gh issue|issues)\b/.test(lower)) return "github-issues";
  if (/\blinear\b/.test(lower)) return "linear";
  return "local-queue";
}

/**
 * Extracts bulleted or numbered tasks from a natural-language prompt.
 */
export function extractTasksFromPrompt(prompt: string): ExtractedTask[] {
  const tasks: ExtractedTask[] = [];
  const lines = prompt.split(/\r?\n/);
  let index = 1;

  for (const rawLine of lines) {
    const match = rawLine.match(/^\s*(?:[-*+]|\d+[.)])\s+(.+)$/);
    if (match) {
      const title = match[1].trim();
      if (title.length > 0) {
        tasks.push({
          id: `TASK-${index}`,
          title,
          body: `Generated from prompt:\n${prompt}`,
        });
        index += 1;
      }
    }
  }

  return tasks;
}

/**
 * Generates a schema-validated FactorySpec (and optional extracted task queue)
 * from a natural-language prompt and target repository introspection.
 */
export function generateFactoryFromPrompt(
  prompt: string,
  repoPath = ".",
  options?: {
    harness?: HarnessProvider;
    outPath?: string;
    tasksOutPath?: string;
    writeFiles?: boolean;
  },
): GenerateFromPromptResult {
  const absRepo = path.resolve(repoPath);
  const profile = introspectRepo(absRepo);
  const lower = prompt.toLowerCase();

  const macro = inferMacro(lower);
  const intakeProvider = inferIntakeProvider(lower);
  const useDocker = /\b(docker|container|sandbox)\b/.test(lower);
  const autonomy =
    macro === "dark-factory"
      ? "dark"
      : /\bauto[- ]?merge\b/.test(lower)
        ? "auto-merge"
        : "pr-review";

  const harness = options?.harness ?? detectInstalledHarness();
  const tasks = extractTasksFromPrompt(prompt);

  const spec = FactorySpecSchema.parse({
    version: "1",
    name: `${path.basename(absRepo)}-${macro}-factory`,
    description: prompt.split(/\r?\n/)[0].trim().slice(0, 140),
    macro,
    target: {
      repo: ".",
      baseBranch: profile.baseBranch,
      worktreeDir: ".factory/worktrees",
    },
    sandbox: {
      mode: useDocker ? "docker" : "local",
    },
    intake: {
      provider: intakeProvider,
      labels: macro === "bugfix" ? ["auto-build", "bug"] : ["auto-build"],
    },
    harness: {
      provider: harness,
    },
    verification: {
      autoDetect: true,
      commands: profile.detectedCommands,
      llmJudge: macro === "dark-factory",
    },
    guardrails: {
      autonomy,
      maxRepairAttempts: macro === "dark-factory" ? 5 : 3,
    },
  });

  const factoryYamlPath = path.resolve(options?.outPath ?? path.join(absRepo, "factory.yaml"));
  let tasksYamlPath: string | null = null;

  if (options?.writeFiles !== false) {
    mkdirSync(path.dirname(factoryYamlPath), { recursive: true });
    writeFileSync(factoryYamlPath, YAML.stringify(spec), "utf8");

    if (tasks.length > 0) {
      tasksYamlPath = path.resolve(
        options?.tasksOutPath ?? path.join(absRepo, ".factory", "tasks.yaml"),
      );
      mkdirSync(path.dirname(tasksYamlPath), { recursive: true });
      writeFileSync(tasksYamlPath, YAML.stringify(tasks), "utf8");
    }
  }

  return { spec, tasks, factoryYamlPath, tasksYamlPath };
}
