import { spawnSync } from "node:child_process";
import type { HarnessProvider } from "../spec/schema.js";

export interface HarnessInput {
  phase: "SPEC" | "PLAN" | "IMPLEMENT" | "REPAIR";
  prompt: string;
  worktreePath: string;
  ticketId: string;
  ticketTitle: string;
  ticketBody: string;
  lastError?: string;
}

export interface HarnessResult {
  success: boolean;
  output: string;
}

export interface AgentHarness {
  readonly provider: HarnessProvider;
  runPhase(input: HarnessInput): Promise<HarnessResult>;
}

/**
 * Deterministic mock harness for dry-runs, CI, and end-to-end tests.
 */
export class MockHarness implements AgentHarness {
  readonly provider: HarnessProvider = "mock";

  async runPhase(input: HarnessInput): Promise<HarnessResult> {
    return {
      success: true,
      output: `[mock:${input.phase}] Completed ${input.ticketId}: ${input.ticketTitle}`,
    };
  }
}

const CLI_BINARIES: Record<Exclude<HarnessProvider, "mock">, string> = {
  "claude-code": "claude",
  codex: "codex",
  "gemini-cli": "gemini",
  opencode: "opencode",
};

/**
 * Subprocess harness that invokes a headless coding CLI with a fresh context per phase.
 */
export class CliHarness implements AgentHarness {
  constructor(readonly provider: Exclude<HarnessProvider, "mock">) {}

  async runPhase(input: HarnessInput): Promise<HarnessResult> {
    const bin = CLI_BINARIES[this.provider];
    const fullPrompt = [
      input.prompt,
      `## Ticket ${input.ticketId}: ${input.ticketTitle}`,
      input.ticketBody || "(No description provided)",
      input.lastError ? `## Previous Verification Failure\n\`\`\`\n${input.lastError}\n\`\`\`` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const args = this.buildArgs(fullPrompt);
    const res = spawnSync(bin, args, {
      cwd: input.worktreePath,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });

    if (res.error) {
      return { success: false, output: `Failed to invoke ${bin}: ${res.error.message}` };
    }

    return {
      success: res.status === 0,
      output: (res.stdout || res.stderr || "").trim(),
    };
  }

  private buildArgs(prompt: string): string[] {
    switch (this.provider) {
      case "claude-code":
        return ["-p", prompt];
      case "codex":
        return ["exec", prompt];
      case "gemini-cli":
        return ["-p", prompt];
      case "opencode":
        return ["run", prompt];
    }
  }
}

export function createHarness(provider: HarnessProvider): AgentHarness {
  if (provider === "mock") return new MockHarness();
  return new CliHarness(provider);
}

/**
 * Probes PATH for installed headless coding CLIs and returns the first available
 * provider, falling back to "mock" if none are found.
 */
export function detectInstalledHarness(
  hasBinary: (bin: string) => boolean = (bin) =>
    spawnSync("which", [bin], { stdio: "ignore" }).status === 0,
): HarnessProvider {
  const order: Array<Exclude<HarnessProvider, "mock">> = [
    "claude-code",
    "codex",
    "gemini-cli",
    "opencode",
  ];
  for (const provider of order) {
    if (hasBinary(CLI_BINARIES[provider])) {
      return provider;
    }
  }
  return "mock";
}
