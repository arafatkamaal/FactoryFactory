import type { FsmState, MacroKind, RepoProfile } from "../spec/schema.js";

export interface MacroBlueprint {
  kind: MacroKind;
  states: FsmState[];
  prompts: {
    spec: string;
    implement: string;
    repair: string;
  };
}

function stackContext(profile: RepoProfile): string {
  return [
    `- Language: ${profile.language}`,
    `- Package Manager: ${profile.packageManager}`,
    `- Base Branch: ${profile.baseBranch}`,
    `- Test Command: ${profile.detectedCommands.test ?? "none"}`,
    `- Typecheck Command: ${profile.detectedCommands.typecheck ?? "none"}`,
    `- Lint Command: ${profile.detectedCommands.lint ?? "none"}`,
  ].join("\n");
}

/**
 * Returns the FSM topology and tailored role prompts for a given macro kind.
 */
export function getMacroBlueprint(kind: MacroKind, profile: RepoProfile): MacroBlueprint {
  const ctx = stackContext(profile);

  const baseStates: FsmState[] =
    kind === "dark-factory"
      ? ["INTAKE", "SPEC", "PLAN", "IMPLEMENT", "VERIFY", "DONE"]
      : ["INTAKE", "SPEC", "PLAN", "IMPLEMENT", "VERIFY", "PR", "DONE"];

  const focusByMacro: Record<MacroKind, string> = {
    bugfix: "Write a minimal failing reproduction test first, then implement the smallest clean fix.",
    feature: "Decompose the feature into cohesive modules, implement cleanly, and add thorough tests.",
    "pr-shepherd": "Diagnose failing CI checks or review feedback and push targeted fixes.",
    migration: "Apply systematic, repeatable changes across target modules without breaking existing behavior.",
    "dark-factory":
      "Operate with zero human review: ensure all edge cases, invariants, and verification checks are airtight.",
  };

  return {
    kind,
    states: baseStates,
    prompts: {
      spec: `# Spec Compiler (${kind})\n\nConvert the incoming ticket into a crisp, machine-verifiable specification with explicit acceptance criteria.\n\n## Repository Context\n${ctx}\n`,
      implement: `# Implementation Agent (${kind})\n\n${focusByMacro[kind]}\n\n## Repository Context\n${ctx}\n\nCommit your changes to the worktree branch when complete.\n`,
      repair: `# Repair Agent (${kind})\n\nVerification failed. Inspect the error output, fix the root cause without weakening tests, and re-verify.\n\n## Repository Context\n${ctx}\n`,
    },
  };
}
