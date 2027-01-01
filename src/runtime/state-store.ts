import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RunRecord } from "../spec/schema.js";

/**
 * Durable file-backed state store for factory runs.
 * Uses atomic temp-file + rename writes so crashes never corrupt checkpoints.
 */
export class StateStore {
  private readonly stateDir: string;

  constructor(repoPath: string) {
    this.stateDir = path.join(repoPath, ".factory", "state");
    mkdirSync(this.stateDir, { recursive: true });
  }

  save(record: RunRecord): void {
    record.updatedAt = new Date().toISOString();
    const target = path.join(this.stateDir, `${record.runId}.json`);
    const tmp = `${target}.tmp`;
    writeFileSync(tmp, JSON.stringify(record, null, 2), "utf8");
    renameSync(tmp, target);
  }

  load(runId: string): RunRecord | null {
    const target = path.join(this.stateDir, `${runId}.json`);
    if (!existsSync(target)) return null;
    return JSON.parse(readFileSync(target, "utf8")) as RunRecord;
  }

  list(): RunRecord[] {
    if (!existsSync(this.stateDir)) return [];
    return readdirSync(this.stateDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(readFileSync(path.join(this.stateDir, f), "utf8")) as RunRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
