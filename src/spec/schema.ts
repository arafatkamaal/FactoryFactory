import { z } from "zod";

export const MacroKindSchema = z.enum([
  "bugfix",
  "feature",
  "pr-shepherd",
  "migration",
  "dark-factory",
]);
export type MacroKind = z.infer<typeof MacroKindSchema>;

export const HarnessProviderSchema = z.enum([
  "claude-code",
  "codex",
  "gemini-cli",
  "opencode",
  "mock",
]);
export type HarnessProvider = z.infer<typeof HarnessProviderSchema>;

export const IntakeProviderSchema = z.enum([
  "local-queue",
  "github-issues",
  "linear",
]);

export const AutonomyModeSchema = z.enum(["pr-review", "auto-merge", "dark"]);

export const VerificationCommandsSchema = z.object({
  lint: z.string().optional(),
  typecheck: z.string().optional(),
  test: z.string().optional(),
  build: z.string().optional(),
});

export const FactorySpecSchema = z.object({
  version: z.literal("1").default("1"),
  name: z.string().min(1),
  description: z.string().default(""),
  macro: MacroKindSchema.default("bugfix"),
  target: z
    .object({
      repo: z.string().default("."),
      baseBranch: z.string().default("main"),
      worktreeDir: z.string().default(".factory/worktrees"),
    })
    .default({}),
  sandbox: z
    .object({
      mode: z.enum(["local", "docker"]).default("local"),
      image: z.string().default("node:20-bookworm-slim"),
      network: z.enum(["none", "bridge"]).default("none"),
    })
    .default({}),
  intake: z
    .object({
      provider: IntakeProviderSchema.default("local-queue"),
      labels: z.array(z.string()).default(["auto-build"]),
      pollIntervalSec: z.number().int().positive().default(60),
    })
    .default({}),
  harness: z
    .object({
      provider: HarnessProviderSchema.default("mock"),
      modelRouting: z
        .object({
          triage: z.string().default("fast"),
          implement: z.string().default("frontier"),
          review: z.string().default("frontier"),
        })
        .default({}),
    })
    .default({}),
  verification: z
    .object({
      autoDetect: z.boolean().default(true),
      commands: VerificationCommandsSchema.default({}),
      holdoutDir: z.string().nullable().default(null),
      llmJudge: z.boolean().default(false),
    })
    .default({}),
  guardrails: z
    .object({
      autonomy: AutonomyModeSchema.default("pr-review"),
      autoPush: z.boolean().default(true),
      autoReview: z.boolean().default(true),
      maxReviewCycles: z.number().int().min(0).max(10).default(3),
      maxRepairAttempts: z.number().int().min(0).max(10).default(3),
      maxTokensPerTicket: z.number().int().positive().default(250_000),
      maxMinutesPerTicket: z.number().int().positive().default(30),
      allowedPaths: z.array(z.string()).default([]),
      blockedPaths: z.array(z.string()).default([".env*", "**/*secret*"]),
    })
    .default({}),
});

export type FactorySpec = z.infer<typeof FactorySpecSchema>;

export interface RepoProfile {
  repoPath: string;
  language: "typescript" | "javascript" | "python" | "go" | "rust" | "unknown";
  packageManager: "npm" | "pnpm" | "yarn" | "uv" | "pip" | "cargo" | "go" | "unknown";
  baseBranch: string;
  detectedCommands: {
    lint?: string;
    typecheck?: string;
    test?: string;
    build?: string;
  };
  hasGitHubWorkflows: boolean;
}

export type FsmState =
  | "INTAKE"
  | "SPEC"
  | "PLAN"
  | "IMPLEMENT"
  | "VERIFY"
  | "PR"
  | "DONE"
  | "ESCALATED";

export interface CompiledFactory {
  compiledAt: string;
  spec: FactorySpec;
  repoProfile: RepoProfile;
  states: FsmState[];
  resolvedCommands: {
    lint?: string;
    typecheck?: string;
    test?: string;
    build?: string;
  };
  promptsDir: string;
}

export interface RunHistoryEntry {
  state: FsmState;
  timestamp: string;
  status: "ok" | "fail";
  summary: string;
}

export interface RunRecord {
  runId: string;
  ticketId: string;
  ticketTitle: string;
  ticketBody: string;
  macro: MacroKind;
  state: FsmState;
  worktreePath: string;
  branch: string;
  repairAttempts: number;
  reviewCycles?: number;
  reviewApproved?: boolean;
  merged?: boolean;
  elapsedMs?: number;
  holdoutPassed?: boolean;
  pushed?: boolean;
  prUrl?: string;
  createdAt: string;
  updatedAt: string;
  history: RunHistoryEntry[];
  error?: string;
}
