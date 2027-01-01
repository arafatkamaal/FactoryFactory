import { execFileSync } from "node:child_process";

export interface DockerSandboxOptions {
  image: string;
  network: "none" | "bridge";
  worktreePath: string;
  command: string;
}

/**
 * Builds `docker run` arguments for executing a verification command
 * inside an isolated container with the worktree mounted at /workspace.
 */
export function buildDockerRunArgs(opts: DockerSandboxOptions): string[] {
  return [
    "run",
    "--rm",
    "--network",
    opts.network,
    "-v",
    `${opts.worktreePath}:/workspace`,
    "-w",
    "/workspace",
    opts.image,
    "sh",
    "-lc",
    opts.command,
  ];
}

/**
 * Executes a shell command inside an ephemeral Docker container.
 */
export function runInDockerSandbox(opts: DockerSandboxOptions): string {
  const args = buildDockerRunArgs(opts);
  return execFileSync("docker", args, {
    encoding: "utf8",
    stdio: "pipe",
  });
}
