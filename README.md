# FactoryFactory

**FactoryFactory is an agentic macro**: a meta-factory that compiles a declarative `factory.yaml` (`FactorySpec`) and repository introspection into a runnable, autonomous Software Factory.

```mermaid
flowchart TD
    SPEC["factory.yaml + Target Repo"] --> COMP["ff compile (Repo Introspector + Macro Expander)"]
    COMP --> BUNDLE[".factory/ Bundle (FSM + Role Prompts + Verify Gates)"]
    BUNDLE --> RUN["Single Ticket (ff run): Worktree -> Verify -> PR"]
    BUNDLE --> GH["GitHub Issues (ff poll / ff serve): Webhook -> Evidence PR"]
    BUNDLE --> TUNE["Meta-Tune (ff eval / ff tune): Replay -> Best FactorySpec"]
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
| `ff generate -p "<prompt>"` | Generate `factory.yaml` + extracted `.factory/tasks.yaml` from a natural-language prompt (`--run` executes immediately). |
| `ff compile [config]` | Validate `factory.yaml` and emit `.factory/compiled.json` + tailored role prompts. |
| `ff run -t <id> --title <title>` | Execute a ticket in an isolated `git worktree` (`--create-pr` opens a GitHub PR). |
| `ff poll` | Fetch open GitHub issues matching `intake.labels` via `gh` and run each. |
| `ff status [dir]` | List persisted factory runs and their current FSM state. |
| `ff serve` | Start the HTTP dashboard, `/runs` API, and `/webhook/github` receiver. |
| `ff eval -b <file>` | Benchmark `factory.yaml` against a JSON/YAML list of replay tickets. |
| `ff tune -b <file>` | Search candidate `FactorySpec` variants and write `factory.tuned.yaml`. |
| `ff improve` | Analyze `.factory/state/` for escalations/gaps and append lessons to `.factory/lessons.md`. |

---

## Example Usages

### 1. Generate & Run a Factory from a Prompt + Task List
```bash
ff generate --dir /path/to/repo --run -p "Make a bugfix factory in docker to fix all of these:
- Fix login timeout on empty token
- Fix pagination off-by-one
- Add healthcheck test"
```

### 2. Poll GitHub Issues & Open Evidence-Linked PRs
```bash
ff init /path/to/repo --macro bugfix --harness opencode
ff compile /path/to/repo/factory.yaml
ff poll --dir /path/to/repo --limit 5 --create-pr
```

### 3. Start the Webhook & Dashboard Control Plane
```bash
ff serve --dir /path/to/repo --port 4040
# Dashboard: http://localhost:4040
# Webhook:   POST http://localhost:4040/webhook/github
```

### 4. Compile & Run a Prebuilt Example Manifest
```bash
ff compile examples/dark-factory-docker.factory.yaml
ff run --dir . --ticket DARK-1 --title "Harden auth middleware"
```

### 5. Benchmark, Auto-Tune & Self-Improve
```bash
ff eval -c factory.yaml -b .factory/tasks.yaml
ff tune -c factory.yaml -b .factory/tasks.yaml -o factory.tuned.yaml
ff improve --dir /path/to/repo
```

### 6. Run in Docker
```bash
TARGET_REPO=/path/to/repo GITHUB_TOKEN=ghp_... docker compose up --build
```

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
