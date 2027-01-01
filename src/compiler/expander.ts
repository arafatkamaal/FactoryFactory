import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { introspectRepo } from "../introspect/introspector.js";
import { getMacroBlueprint } from "../macros/blueprints.js";
import { FactorySpecSchema, type CompiledFactory, type FactorySpec } from "../spec/schema.js";

export function parseFactorySpec(yamlText: string): FactorySpec {
  const raw = YAML.parse(yamlText);
  return FactorySpecSchema.parse(raw);
}

export function loadFactorySpec(configPath: string): FactorySpec {
  const content = readFileSync(configPath, "utf8");
  return parseFactorySpec(content);
}

/**
 * Compiles a FactorySpec + RepoProfile + MacroBlueprint into a runnable
 * `.factory/` bundle inside the target repository.
 */
export function compileFactory(spec: FactorySpec, baseDir = process.cwd()): CompiledFactory {
  const repoPath = path.resolve(baseDir, spec.target.repo);
  const repoProfile = introspectRepo(repoPath);
  const blueprint = getMacroBlueprint(spec.macro, repoProfile);

  const resolvedCommands = {
    lint: spec.verification.commands.lint ?? (spec.verification.autoDetect ? repoProfile.detectedCommands.lint : undefined),
    typecheck:
      spec.verification.commands.typecheck ??
      (spec.verification.autoDetect ? repoProfile.detectedCommands.typecheck : undefined),
    test: spec.verification.commands.test ?? (spec.verification.autoDetect ? repoProfile.detectedCommands.test : undefined),
    build: spec.verification.commands.build ?? (spec.verification.autoDetect ? repoProfile.detectedCommands.build : undefined),
  };

  const factoryDir = path.join(repoPath, ".factory");
  const promptsDir = path.join(factoryDir, "prompts");
  mkdirSync(promptsDir, { recursive: true });
  mkdirSync(path.join(factoryDir, "state"), { recursive: true });

  writeFileSync(path.join(promptsDir, "spec.md"), blueprint.prompts.spec, "utf8");
  writeFileSync(path.join(promptsDir, "implement.md"), blueprint.prompts.implement, "utf8");
  writeFileSync(path.join(promptsDir, "repair.md"), blueprint.prompts.repair, "utf8");

  const compiled: CompiledFactory = {
    compiledAt: new Date().toISOString(),
    spec,
    repoProfile,
    states: blueprint.states,
    resolvedCommands,
    promptsDir,
  };

  writeFileSync(path.join(factoryDir, "compiled.json"), JSON.stringify(compiled, null, 2), "utf8");
  return compiled;
}
