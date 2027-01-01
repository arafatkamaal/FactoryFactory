import { describe, expect, it } from "vitest";
import { parseFactorySpec } from "../src/compiler/expander.js";
import { buildDockerRunArgs } from "../src/sandbox/docker.js";

describe("Docker containerization & sandbox runner", () => {
  it("parses sandbox defaults and docker overrides in FactorySpec", () => {
    const defaultSpec = parseFactorySpec(`
version: "1"
name: local-factory
`);
    expect(defaultSpec.sandbox.mode).toBe("local");
    expect(defaultSpec.sandbox.network).toBe("none");

    const dockerSpec = parseFactorySpec(`
version: "1"
name: docker-factory
sandbox:
  mode: docker
  image: node:20-bookworm-slim
  network: bridge
`);
    expect(dockerSpec.sandbox.mode).toBe("docker");
    expect(dockerSpec.sandbox.image).toBe("node:20-bookworm-slim");
    expect(dockerSpec.sandbox.network).toBe("bridge");
  });

  it("builds isolated docker run arguments with worktree mount", () => {
    const args = buildDockerRunArgs({
      image: "node:20-bookworm-slim",
      network: "none",
      worktreePath: "/tmp/worktrees/GH-1",
      command: "npm test",
    });

    expect(args).toEqual([
      "run",
      "--rm",
      "--network",
      "none",
      "-v",
      "/tmp/worktrees/GH-1:/workspace",
      "-w",
      "/workspace",
      "node:20-bookworm-slim",
      "sh",
      "-lc",
      "npm test",
    ]);
  });
});
