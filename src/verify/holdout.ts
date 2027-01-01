import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { AgentHarness } from "../harness/adapter.js";

export interface HoldoutResult {
  passed: boolean;
  scenariosRun: number;
  output: string;
}

/**
 * Executes external holdout scenarios stored outside the worktree so coding
 * agents cannot read or weaken them (StrongDM Dark Factory pattern).
 */
export async function runHoldoutEvaluation(
  holdoutDir: string | null,
  worktreePath: string,
  ticketId: string,
  ticketTitle: string,
  llmJudge: boolean,
  harness?: AgentHarness,
): Promise<HoldoutResult> {
  if (!holdoutDir) {
    return { passed: true, scenariosRun: 0, output: "No holdoutDir configured; skipped." };
  }

  const absHoldout = path.resolve(holdoutDir);
  if (!existsSync(absHoldout)) {
    return {
      passed: false,
      scenariosRun: 0,
      output: `Holdout directory does not exist: ${absHoldout}`,
    };
  }

  const files = readdirSync(absHoldout)
    .filter((f) => f.endsWith(".sh") || f.endsWith(".mjs") || f.endsWith(".js"))
    .sort();

  const logs: string[] = [];
  let scenariosRun = 0;

  for (const file of files) {
    const full = path.join(absHoldout, file);
    scenariosRun += 1;
    const cmd = file.endsWith(".sh") ? "bash" : "node";
    try {
      const out = execFileSync(cmd, [full], {
        cwd: absHoldout,
        encoding: "utf8",
        env: {
          ...process.env,
          FACTORY_WORKTREE: worktreePath,
          FACTORY_TICKET_ID: ticketId,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      logs.push(`[holdout:${file}] PASS\n${out.trim()}`);
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message: string };
      const detail = [e.stdout, e.stderr, e.message].filter(Boolean).join("\n").trim();
      logs.push(`[holdout:${file}] FAIL\n${detail}`);
      return { passed: false, scenariosRun, output: logs.join("\n\n") };
    }
  }

  if (llmJudge && harness) {
    const judgeRes = await harness.runPhase({
      phase: "SPEC",
      prompt: "Judge whether the implementation satisfies the ticket acceptance criteria without regressions.",
      worktreePath,
      ticketId,
      ticketTitle,
      ticketBody: logs.join("\n"),
    });
    logs.push(`[llm-judge] ${judgeRes.success ? "PASS" : "FAIL"}: ${judgeRes.output}`);
    if (!judgeRes.success) {
      return { passed: false, scenariosRun, output: logs.join("\n\n") };
    }
  }

  return {
    passed: true,
    scenariosRun,
    output: scenariosRun === 0 ? "No executable holdout scripts found." : logs.join("\n\n"),
  };
}
