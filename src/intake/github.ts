import { execFileSync } from "node:child_process";

export interface GitHubIssue {
  number: number;
  title: string;
  body: string;
  labels: Array<{ name: string }>;
}

/**
 * Fetches open GitHub issues matching any of the configured intake labels using `gh`.
 */
export function fetchGitHubIssues(
  repoPath: string,
  labels: string[],
  limit = 10,
): GitHubIssue[] {
  const args = [
    "issue",
    "list",
    "--state",
    "open",
    "--limit",
    String(limit),
    "--json",
    "number,title,body,labels",
  ];

  for (const label of labels) {
    args.push("--label", label);
  }

  const out = execFileSync("gh", args, {
    cwd: repoPath,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  return JSON.parse(out) as GitHubIssue[];
}
