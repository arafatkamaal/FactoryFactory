# FactoryFactory

**FactoryFactory is an agentic macro**: a meta-factory that compiles a declarative `factory.yaml` (`FactorySpec`) and repository introspection into a runnable, autonomous Software Factory.

```text
  factory.yaml + Target Repo ──► ff compile ──► .factory/ (FSM + Role Prompts + Verify Gates)
                                                      │
         ┌────────────────────────────────────────────┴────────────────────────────────────────────┐
         ▼                                            ▼                                            ▼
   Single Ticket (ff run)                     GitHub Issues (ff poll / serve)               Meta-Tune (ff eval / tune)
   Isolated git worktree -> Verify -> PR      Webhook/poller -> Evidence-linked PRs         Replay benchmarks -> Best spec
```

---

## Quickstart

### Local
```bash
npm install && npm run build
npm link # exposes `ff`

# 1. Introspect a target repo and generate factory.yaml
ff init /path/to/repo --macro bugfix

# 2. Compile factory.yaml into a .factory/ runtime bundle
ff compile /path/to/repo/factory.yaml

# 3. Run a ticket through the durable FSM in an isolated git worktree
ff run --dir /path/to/repo --ticket GH-42 --title "Fix login timeout"

# 4. Check run status
ff status /path/to/repo
```

### Docker
```bash
TARGET_REPO=/path/to/repo GITHUB_TOKEN=ghp_... docker compose up --build
```
Control plane listens on `http://localhost:4040` (`/`, `/runs`, `/health`, `POST /webhook/github`).

---

## CLI Commands (`ff`)

| Command | Purpose |
| :--- | :--- |
| `ff init [dir]` | Introspect repo (language, package manager, test/lint/build) and write `factory.yaml`. |
| `ff compile [config]` | Validate `factory.yaml` and emit `.factory/compiled.json` + tailored role prompts. |
| `ff run -t <id> --title <title>` | Execute a ticket in an isolated `git worktree` (`--create-pr` opens a GitHub PR). |
| `ff poll` | Fetch open GitHub issues matching `intake.labels` via `gh` and run each. |
| `ff status [dir]` | List persisted factory runs and their current FSM state. |
| `ff serve` | Start the HTTP dashboard, `/runs` API, and `/webhook/github` receiver. |
| `ff eval -b <file>` | Benchmark `factory.yaml` against a JSON/YAML list of replay tickets. |
| `ff tune -b <file>` | Search candidate `FactorySpec` variants and write `factory.tuned.yaml`. |

---

## Key Capabilities

- **Macro Library:** `bugfix`, `feature`, `pr-shepherd`, `migration`, and `dark-factory` (zero-human-review mode).
- **Durable FSM:** Atomic checkpointing in `.factory/state/` (`INTAKE → SPEC → IMPLEMENT → VERIFY → PR → DONE | ESCALATED`) with bounded repair loops.
- **Pluggable Harnesses:** Fresh-context execution per phase via `claude-code`, `codex`, `gemini-cli`, `opencode`, or `mock`.
- **Holdout Evaluation:** Run external scenario scripts (`verification.holdoutDir`) stored *outside* the worktree so coding agents cannot read or weaken them.
- **DAG Swarms:** Topological wave scheduler (`runDagSwarm`) for parallel subtask execution across isolated worktrees.
- **Docker Sandbox:** Optional per-run verification inside ephemeral `--network none` containers (`sandbox.mode: docker`).

---

## Documentation

- [Getting Started](docs/getting-started.md) — Step-by-step walkthrough from `ff init` to `ff tune`
- [FactorySpec & Macros](docs/macros-and-spec.md) — Complete `factory.yaml` schema, macro topologies, and holdout gates
- [Docker & Deployment](docs/docker-and-deployment.md) — Containerized runner, Compose setup, webhooks, and sandbox mode
- [Architecture](ARCHITECTURE.md) — System design and component boundaries
- [DSL & Runtime Spec](SPEC.md) — Formal `FactorySpec` v1 and FSM specification
