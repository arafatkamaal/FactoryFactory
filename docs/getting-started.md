# Getting Started

## Prerequisites

- **Node.js 20+** and **npm**
- **Git** (used for isolated per-ticket `git worktree` execution)
- **GitHub CLI (`gh`)** — required only for `ff poll` and `ff run --create-pr`
- **Coding Agent CLI** (optional) — `claude`, `codex`, `gemini`, or `opencode` (defaults to `mock` for dry-runs)

## Installation

```bash
git clone https://github.com/arafatkamaal/FactoryFactory.git
cd FactoryFactory
npm install
npm run build
npm link
```

Verify the CLI is available:
```bash
ff --help
```

## Walkthrough

### 1. Initialize a Factory (`ff init`)
Point `ff init` at any git repository. FactoryFactory introspects `package.json`, `pyproject.toml`, `go.mod`, or `Cargo.toml` to auto-detect test, lint, typecheck, and build commands:

```bash
ff init /path/to/my-repo --macro bugfix
```

This writes `/path/to/my-repo/factory.yaml`.

### 2. Compile the Macro (`ff compile`)
Compile `factory.yaml` into a `.factory/` runtime bundle:

```bash
ff compile /path/to/my-repo/factory.yaml
```

Generated artifacts:
- `.factory/compiled.json` — Resolved FSM states, verification commands, and guardrails.
- `.factory/prompts/{spec,implement,repair}.md` — Stack-aware role prompts.
- `.factory/state/` — Durable run checkpoints.

### 3. Run a Ticket (`ff run`)
```bash
ff run \
  --dir /path/to/my-repo \
  --ticket GH-42 \
  --title "Fix null pointer in auth middleware" \
  --body "Reproduces when Authorization header is empty."
```

Each run:
1. Creates an isolated worktree at `.factory/worktrees/GH-42` on branch `factory/GH-42`.
2. Runs `SPEC → IMPLEMENT → VERIFY` with fresh-context harness invocations.
3. On verification failure, loops through `REPAIR` up to `guardrails.maxRepairAttempts` before escalating.
4. Add `--create-pr` to push the branch and open an evidence-linked GitHub PR via `gh`.

### 4. Poll GitHub Issues (`ff poll`) or Run the Webhook Server (`ff serve`)
```bash
# One-shot poll of open issues matching intake.labels
ff poll --dir /path/to/my-repo --limit 5 --create-pr

# Always-on HTTP dashboard & GitHub webhook receiver
ff serve --dir /path/to/my-repo --port 4040
```

### 5. Benchmark & Auto-Tune (`ff eval` & `ff tune`)
Create a `benchmarks.yaml` file:
```yaml
- id: B-1
  title: Fix pagination off-by-one
- id: B-2
  title: Add healthcheck endpoint
```

Run evaluation or auto-tuning:
```bash
ff eval -c /path/to/my-repo/factory.yaml -b benchmarks.yaml
ff tune -c /path/to/my-repo/factory.yaml -b benchmarks.yaml -o factory.tuned.yaml
```
