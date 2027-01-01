#!/usr/bin/env node
import { Command } from "commander";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { compileFactory, loadFactorySpec } from "./compiler/expander.js";
import { generateFactoryFromPrompt } from "./compiler/prompt-generator.js";
import { createFactoryServer } from "./daemon/server.js";
import { detectInstalledHarness } from "./harness/adapter.js";
import { fetchGitHubIssues } from "./intake/github.js";
import { introspectRepo } from "./introspect/introspector.js";
import { evaluateFactory, type BenchmarkTicket } from "./meta/evaluator.js";
import { analyzeRunsForGaps } from "./meta/self-improve.js";
import { tuneFactory } from "./meta/tuner.js";
import { runTicket } from "./runtime/orchestrator.js";
import { StateStore } from "./runtime/state-store.js";
import { FactorySpecSchema, type CompiledFactory, type HarnessProvider, type MacroKind } from "./spec/schema.js";

const program = new Command();

program
  .name("ff")
  .description("FactoryFactory — an agentic macro that compiles FactorySpecs into Software Factories")
  .version("0.1.0");

program
  .command("init")
  .description("Introspect target repository and generate a starter factory.yaml")
  .argument("[dir]", "Target repository directory", ".")
  .option("-m, --macro <macro>", "Macro blueprint (bugfix|feature|pr-shepherd|migration|dark-factory)", "bugfix")
  .option("--harness <provider>", "Agent harness (claude-code|codex|gemini-cli|opencode|mock)")
  .action((dir: string, opts: { macro: MacroKind; harness?: HarnessProvider }) => {
    const repoPath = path.resolve(dir);
    const profile = introspectRepo(repoPath);
    const detectedHarness = opts.harness ?? detectInstalledHarness();
    const spec = FactorySpecSchema.parse({
      version: "1",
      name: `${path.basename(repoPath)}-factory`,
      description: `Autonomous ${opts.macro} factory for ${path.basename(repoPath)}`,
      macro: opts.macro,
      target: {
        repo: ".",
        baseBranch: profile.baseBranch,
      },
      harness: {
        provider: detectedHarness,
      },
      verification: {
        autoDetect: true,
        commands: profile.detectedCommands,
      },
    });

    const outPath = path.join(repoPath, "factory.yaml");
    writeFileSync(outPath, YAML.stringify(spec), "utf8");
    console.log(
      `Initialized ${outPath} (detected ${profile.language}/${profile.packageManager}, harness=${detectedHarness})`,
    );
  });

program
  .command("compile")
  .description("Compile factory.yaml into a runnable .factory/ bundle")
  .argument("[config]", "Path to factory.yaml", "factory.yaml")
  .action((config: string) => {
    const configPath = path.resolve(config);
    const spec = loadFactorySpec(configPath);
    const compiled = compileFactory(spec, path.dirname(configPath));
    console.log(`Compiled ${compiled.spec.name} [${compiled.spec.macro}] -> ${compiled.repoProfile.repoPath}/.factory/`);
    console.log(`States: ${compiled.states.join(" -> ")}`);
  });

program
  .command("run")
  .description("Run a ticket through the compiled factory FSM")
  .requiredOption("-t, --ticket <id>", "Ticket ID (e.g. GH-42)")
  .requiredOption("--title <title>", "Ticket title")
  .option("-b, --body <body>", "Ticket description", "")
  .option("-d, --dir <dir>", "Target repository directory", ".")
  .option("--create-pr", "Push branch and open a GitHub PR via gh", false)
  .action(async (opts: { ticket: string; title: string; body: string; dir: string; createPr: boolean }) => {
    const repoPath = path.resolve(opts.dir);
    const compiledPath = path.join(repoPath, ".factory", "compiled.json");
    if (!existsSync(compiledPath)) {
      console.error(`Missing ${compiledPath}. Run "ff compile" first.`);
      process.exit(1);
    }
    const compiled = JSON.parse(readFileSync(compiledPath, "utf8")) as CompiledFactory;
    const record = await runTicket(compiled, {
      id: opts.ticket,
      title: opts.title,
      body: opts.body,
      createPr: opts.createPr,
    });
    console.log(`Run ${record.runId}: state=${record.state} branch=${record.branch}`);
    if (record.prUrl) console.log(`PR: ${record.prUrl}`);
    if (record.error) {
      console.error(record.error);
      process.exit(1);
    }
  });

program
  .command("poll")
  .description("Poll open GitHub issues matching intake.labels and run them")
  .option("-d, --dir <dir>", "Target repository directory", ".")
  .option("-l, --limit <n>", "Max issues to process", "5")
  .option("--create-pr", "Push branch and open GitHub PRs via gh", false)
  .action(async (opts: { dir: string; limit: string; createPr: boolean }) => {
    const repoPath = path.resolve(opts.dir);
    const compiledPath = path.join(repoPath, ".factory", "compiled.json");
    if (!existsSync(compiledPath)) {
      console.error(`Missing ${compiledPath}. Run "ff compile" first.`);
      process.exit(1);
    }
    const compiled = JSON.parse(readFileSync(compiledPath, "utf8")) as CompiledFactory;
    const issues = fetchGitHubIssues(repoPath, compiled.spec.intake.labels, Number(opts.limit));
    if (issues.length === 0) {
      console.log("No matching open GitHub issues found.");
      return;
    }
    for (const issue of issues) {
      const record = await runTicket(compiled, {
        id: `GH-${issue.number}`,
        title: issue.title,
        body: issue.body,
        createPr: opts.createPr,
      });
      console.log(`Issue #${issue.number} -> ${record.state} (${record.branch})`);
    }
  });

program
  .command("status")
  .description("List persisted factory runs")
  .argument("[dir]", "Target repository directory", ".")
  .action((dir: string) => {
    const store = new StateStore(path.resolve(dir));
    const runs = store.list();
    if (runs.length === 0) {
      console.log("No factory runs recorded yet.");
      return;
    }
    for (const r of runs) {
      console.log(`${r.runId}\t${r.state}\t${r.ticketId}\t${r.branch}\t${r.ticketTitle}`);
    }
  });

program
  .command("serve")
  .description("Start the FactoryFactory HTTP webhook & dashboard control plane")
  .option("-p, --port <port>", "HTTP port", "4040")
  .option("-d, --dir <dir>", "Target repository directory", ".")
  .action((opts: { port: string; dir: string }) => {
    const repoPath = path.resolve(opts.dir);
    const compiledPath = path.join(repoPath, ".factory", "compiled.json");
    if (!existsSync(compiledPath)) {
      console.error(`Missing ${compiledPath}. Run "ff compile" first.`);
      process.exit(1);
    }
    const compiled = JSON.parse(readFileSync(compiledPath, "utf8")) as CompiledFactory;
    const port = Number(opts.port);
    const server = createFactoryServer({ port, compiled });
    server.listen(port, () => {
      console.log(`FactoryFactory control plane listening on http://localhost:${port}`);
    });
  });

program
  .command("eval")
  .description("Benchmark a factory.yaml against a JSON/YAML list of tickets")
  .requiredOption("-b, --benchmarks <file>", "Path to benchmarks JSON/YAML file")
  .option("-c, --config <config>", "Path to factory.yaml", "factory.yaml")
  .action(async (opts: { benchmarks: string; config: string }) => {
    const configPath = path.resolve(opts.config);
    const spec = loadFactorySpec(configPath);
    const raw = readFileSync(path.resolve(opts.benchmarks), "utf8");
    const tickets = YAML.parse(raw) as BenchmarkTicket[];
    const res = await evaluateFactory(spec, path.dirname(configPath), tickets);
    console.log(
      `Eval ${res.specName} [${res.macro}]: passed=${res.passedTickets}/${res.totalTickets} (${(res.passRate * 100).toFixed(0)}%) avgRepairs=${res.avgRepairs.toFixed(2)} score=${res.score}`,
    );
  });

program
  .command("tune")
  .description("Auto-tune factory.yaml across candidate configurations using benchmark tickets")
  .requiredOption("-b, --benchmarks <file>", "Path to benchmarks JSON/YAML file")
  .option("-c, --config <config>", "Path to factory.yaml", "factory.yaml")
  .option("-o, --out <file>", "Output path for tuned factory.yaml", "factory.tuned.yaml")
  .action(async (opts: { benchmarks: string; config: string; out: string }) => {
    const configPath = path.resolve(opts.config);
    const spec = loadFactorySpec(configPath);
    const raw = readFileSync(path.resolve(opts.benchmarks), "utf8");
    const tickets = YAML.parse(raw) as BenchmarkTicket[];
    const tuned = await tuneFactory(spec, path.dirname(configPath), tickets);
    const outPath = path.resolve(opts.out);
    writeFileSync(outPath, YAML.stringify(tuned.bestSpec), "utf8");
    console.log(`Tuned spec written to ${outPath} (score=${tuned.bestEval.score}, passRate=${(tuned.bestEval.passRate * 100).toFixed(0)}%)`);
  });

program
  .command("improve")
  .description("Analyze factory runs for gaps/failures, log lessons, and optionally trigger self-improvement")
  .option("-d, --dir <dir>", "Target repository directory", ".")
  .action((opts: { dir: string }) => {
    const report = analyzeRunsForGaps(path.resolve(opts.dir));
    console.log(`Analyzed ${report.runsAnalyzed} run(s); found ${report.findings.length} gap(s).`);
    for (const f of report.findings) {
      console.log(`- [${f.category}] ${f.summary} -> ${f.recommendation}`);
    }
    if (report.findings.length > 0) {
      console.log(`Lessons appended to ${report.lessonsFile}`);
    }
  });

program
  .command("generate")
  .description("Generate a factory.yaml (and task queue) from a natural-language prompt")
  .requiredOption("-p, --prompt <text>", "Natural-language description and optional task list")
  .option("-d, --dir <dir>", "Target repository directory", ".")
  .option("-o, --out <file>", "Output path for factory.yaml")
  .option("--harness <provider>", "Override agent harness (claude-code|codex|gemini-cli|opencode|mock)")
  .option("--run", "Compile and execute all extracted tasks immediately", false)
  .action(
    async (opts: {
      prompt: string;
      dir: string;
      out?: string;
      harness?: HarnessProvider;
      run: boolean;
    }) => {
      const repoPath = path.resolve(opts.dir);
      const generated = generateFactoryFromPrompt(opts.prompt, repoPath, {
        harness: opts.harness,
        outPath: opts.out,
      });

      console.log(
        `Generated ${generated.factoryYamlPath} (macro=${generated.spec.macro}, harness=${generated.spec.harness.provider}, sandbox=${generated.spec.sandbox.mode})`,
      );
      if (generated.tasksYamlPath) {
        console.log(`Extracted ${generated.tasks.length} task(s) -> ${generated.tasksYamlPath}`);
      }

      if (opts.run) {
        const compiled = compileFactory(generated.spec, repoPath);
        const queue =
          generated.tasks.length > 0
            ? generated.tasks
            : [{ id: "PROMPT-1", title: generated.spec.description || "Prompt task", body: opts.prompt }];
        for (const task of queue) {
          const record = await runTicket(compiled, task);
          console.log(`${task.id} -> ${record.state} (${record.branch})`);
        }
      }
    },
  );

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
