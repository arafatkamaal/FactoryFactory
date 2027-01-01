import { execFileSync } from "node:child_process";
import type { RunRecord } from "../spec/schema.js";

/**
 * Formats an evidence-linked Pull Request body from a completed RunRecord.
 */
export function buildPrBody(record: RunRecord, verifySummary: string): string {
  const lines = [
    `## FactoryFactory Automated PR`,
    ``,
    `- **Ticket:** \`${record.ticketId}\` — ${record.ticketTitle}`,
    `- **Macro:** \`${record.macro}\``,
    `- **Branch:** \`${record.branch}\``,
    `- **Repair Attempts:** ${record.repairAttempts}`,
    `- **Elapsed:** ${record.elapsedMs ?? 0} ms`,
    ``,
    `### Verification Evidence`,
    "```",
    verifySummary.slice(0, 4000),
    "```",
    ``,
    `### State Transitions`,
    ...record.history.map((h) => `- \`${h.state}\` (${h.status}) — ${h.summary.split("\n")[0]}`),
  ];
  return lines.join("\n");
}

/**
 * Pushes the worktree branch and opens a GitHub PR using `gh pr create`.
 */
export function createGitHubPr(
  worktreePath: string,
  baseBranch: string,
  record: RunRecord,
  verifySummary: string,
): string {
  execFileSync("git", ["push", "-u", "origin", record.branch], {
    cwd: worktreePath,
    stdio: "pipe",
  });

  const title = `[${record.ticketId}] ${record.ticketTitle}`;
  const body = buildPrBody(record, verifySummary);

  const out = execFileSync(
    "gh",
    ["pr", "create", "--base", baseBranch, "--head", record.branch, "--title", title, "--body", body],
    {
      cwd: worktreePath,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  return out.trim();
}
