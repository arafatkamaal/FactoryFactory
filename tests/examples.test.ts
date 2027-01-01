import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseFactorySpec } from "../src/compiler/expander.js";

describe("examples/*.factory.yaml", () => {
  const examplesDir = path.resolve("examples");
  const files = readdirSync(examplesDir).filter((f) => f.endsWith(".yaml"));

  it("includes at least 4 example manifests", () => {
    expect(files.length).toBeGreaterThanOrEqual(4);
  });

  for (const file of files) {
    it(`validates ${file} against FactorySpecSchema`, () => {
      const content = readFileSync(path.join(examplesDir, file), "utf8");
      const spec = parseFactorySpec(content);
      expect(spec.version).toBe("1");
      expect(spec.name.length).toBeGreaterThan(0);
    });
  }
});
