# FactoryFactory Architecture

> **FactoryFactory is an agentic macro**: a meta-factory that compiles a declarative `FactorySpec` (`factory.yaml`) and repository introspection into a runnable, autonomous Software Factory.

---

## 1. The 3-Level Model

| Level | Paradigm | Unit of Work |
| :--- | :--- | :--- |
| **Level 1** | Interactive Assistant | Human prompts an agent in an IDE/CLI tab. |
| **Level 2** | Software Factory | Autonomous pipeline turns tickets into verified PRs in isolated sandboxes. |
| **Level 3** | **FactoryFactory (Macro)** | Declarative compiler & control plane that **generates, runs, benchmarks, and evolves** Level 2 factories. |

---

## 2. High-Level Pipeline

```text
  [ factory.yaml ] + [ Target Repo ] + [ Macro Blueprint ]
                          │
                          ▼
             ┌─────────────────────────┐
             │    Repo Introspector    │  Detects stack, test/lint/build cmds, CI
             └────────────┬────────────┘
                          │
                          ▼
             ┌─────────────────────────┐
             │     Macro Expander      │  Compiles FactorySpec -> .factory/ bundle
             │   (Factory Compiler)    │  (FSM, role prompts, verify gates, hooks)
             └────────────┬────────────┘
                          │
                          ▼
        ┌───────────────────────────────────┐
        │   Durable Factory Runtime (FSM)   │
        │  INTAKE ─► SPEC ─► IMPLEMENT ─►   │
        │  VERIFY ─► PR ─► FIX_CI ─► DONE   │
        └────────┬─────────────────┬────────┘
                 │                 │
                 ▼                 ▼
      ┌──────────────────┐  ┌──────────────────┐
      │  Git Worktree /  │  │ Pluggable Agent  │
      │  Sandbox Runner  │  │ Harness (Fresh   │
      └──────────────────┘  │ Context / Phase) │
                            └──────────────────┘
```

---

## 3. Core Components

### 3.1 Repo Introspector (`src/introspect/`)
Inspects a target repository without executing untrusted code:
- Detects language & runtime (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `Makefile`).
- Extracts candidate `test`, `lint`, `typecheck`, and `build` commands.
- Discovers CI workflows (`.github/workflows/*.yml`) and default branch.
- Produces a `RepoProfile` used as defaults when expanding a `FactorySpec`.

### 3.2 Macro Library (`src/macros/`)
Reusable, opinionated factory topologies ("macros"):
- **`bugfix`**: Issue + repro test → minimal patch → inner-loop verify → evidence-linked PR.
- **`feature`**: Spec → task decomposition → implementation → verify → PR.
- **`pr-shepherd`**: Watches open PRs, reads CI failures & review comments, pushes fixes.
- **`migration`**: Fan-out parallel workers across modules/files with a merge coordinator.
- **`dark-factory`**: Zero human code/review; gated by external holdout evaluation scenarios.

### 3.3 Macro Expander (`src/compiler/`)
Takes `FactorySpec` + `RepoProfile` + Macro Blueprint and emits a self-contained `.factory/` directory in the target repo (or workspace):
- `.factory/compiled.json` — Resolved FSM states, transitions, commands, and guardrails.
- `.factory/prompts/*.md` — Role-specific prompts (`triage.md`, `implement.md`, `verify.md`, `pr.md`) tailored to the detected stack.
- `.factory/state/` — Durable run checkpoints (`run-<id>.json`) for crash recovery.

### 3.4 Durable FSM Orchestrator (`src/runtime/`)
Drives each ticket through an explicit Finite State Machine:
- **Checkpointing**: Every state transition is persisted atomically before advancing, so crashes or timeouts resume from the last completed state without re-running expensive LLM steps.
- **Fresh-Context Principle**: Each phase invokes the agent harness cleanly with only the current repo state, git diff, and phase prompt — preventing context-window rot.
- **Budget & Repair Caps**: Enforces `maxRepairAttempts`, `maxMinutesPerTicket`, and `maxTokensPerTicket`; escalates cleanly when budgets are exhausted.

### 3.5 Isolation & Pluggable Harness (`src/harness/`, `src/worktree/`)
- **Isolation**: Creates a dedicated `git worktree` and branch (`factory/<ticket-id>`) per run so multiple tickets never collide.
- **Harness Adapter**: Uniform interface over headless coding CLIs (`claude`, `codex`, `gemini`, `opencode`, and a deterministic `mock` harness for testing).

### 3.6 Verification & Holdout Gate (`src/verify/`)
- **Inner Loop**: Runs repo-detected `typecheck`, `lint`, `test`, and `build` commands inside the worktree.
- **Holdout Gate (Phase 2)**: Runs external scenarios stored *outside* the worktree so coding agents cannot read or weaken them.

---

## 4. Technology Stack

- **Language / Runtime**: **TypeScript on Node.js 20+ (ESM)**
  - TypeScript-first alignment with modern agent SDKs, MCP, and durable execution engines (Inngest / Temporal).
  - Strict compile-time & runtime validation of the `FactorySpec` DSL using **Zod** and **YAML**.
  - Zero-friction CLI distribution (`ff` / `factoryfactory`) and seamless path to a Phase 3 web dashboard & webhook server.
- **Testing**: **Vitest** for unit & integration tests (including end-to-end dry-run factory compilation and FSM execution with a `mock` harness).

---

## 5. Implemented Capabilities

- **Phase 1 — Core Macro & Durable FSM**: `FactorySpec` DSL, Repo Introspector, Macro Expander (`bugfix`, `feature`, `pr-shepherd`, `migration`, `dark-factory`), local `git worktree` + atomic file-backed FSM runner, `ff` CLI (`init`, `compile`, `run`, `status`).
- **Phase 2 — GitHub & Holdout Gates**: GitHub Issues intake (`ff poll`), evidence-linked PR creation (`--create-pr`), external holdout scenario runner (`holdoutDir`), optional LLM-as-judge, and `maxMinutesPerTicket` circuit-breaker.
- **Phase 3 — Swarms & Control Plane**: Topological DAG swarm scheduler (`runDagSwarm`), HTTP webhook & dashboard server (`ff serve`: `/`, `/runs`, `/health`, `/webhook/github`).
- **Phase 4 — Meta-Evolution**: Benchmark evaluator (`ff eval`) and self-tuning configuration search (`ff tune`).
- **Docker**: Multi-stage `Dockerfile`, `docker-compose.yml`, and per-run `sandbox.mode: docker` verification.
