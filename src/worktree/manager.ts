import { existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

export interface WorktreeHandle {
  worktreePath: string;
  branch: string;
}

/**
 * Manages isolated git worktrees so concurrent ticket runs never collide.
 */
export class WorktreeManager {
  constructor(
    private readonly repoPath: string,
    private readonly worktreesRoot: string,
    private readonly baseBranch: string,
  ) {}

  ensureWorktree(ticketId: string): WorktreeHandle {
    const safeId = ticketId.replace(/[^a-zA-Z0-9_-]/g, "-");
    const branch = `factory/${safeId}`;
    const worktreePath = path.resolve(this.repoPath, this.worktreesRoot, safeId);

    if (existsSync(worktreePath)) {
      return { worktreePath, branch };
    }

    mkdirSync(path.dirname(worktreePath), { recursive: true });

    const branchExists = this.gitBranchExists(branch);
    const args = branchExists
      ? ["worktree", "add", worktreePath, branch]
      : ["worktree", "add", "-b", branch, worktreePath, this.baseBranch];

    execFileSync("git", args, { cwd: this.repoPath, stdio: "pipe" });
    return { worktreePath, branch };
  }

  private gitBranchExists(branch: string): boolean {
    try {
      execFileSync("git", ["rev-parse", "--verify", branch], {
        cwd: this.repoPath,
        stdio: "ignore",
      });
      return true;
    } catch {
      return false;
    }
  }
}
