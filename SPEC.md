# FactorySpec DSL & Runtime Specification (v1)

`FactorySpec` is the declarative manifest (`factory.yaml`) that **FactoryFactory** compiles into a runnable Level 2 Software Factory.

---

## 1. `factory.yaml` Schema (v1)

```yaml
version: "1"
name: my-service-factory
description: Autonomous bugfix and feature factory for my-service
macro: bugfix # bugfix | feature | migration | pr-shepherd | dark-factory

target:
  repo: . # Local path or owner/name
  baseBranch: main
  worktreeDir: .factory/worktrees

intake:
  provider: local-queue # local-queue | github-issues | linear
  labels:
    - auto-build
  pollIntervalSec: 60

harness:
  provider: mock # claude-code | codex | gemini-cli | opencode | mock
  modelRouting:
    triage: fast
    implement: frontier
    review: frontier

verification:
  autoDetect: true
  commands:
    lint: npm run lint
    typecheck: npm run typecheck
    test: npm test
    build: npm run build
  holdoutDir: null # External path to holdout scenarios (outside worktree)
  llmJudge: false

guardrails:
  autonomy: pr-review # pr-review | auto-merge | dark
  maxRepairAttempts: 3
  maxTokensPerTicket: 250000
  maxMinutesPerTicket: 30
  allowedPaths: []
  blockedPaths:
    - .env*
    - "**/*secret*"
```

---

## 2. Macro Blueprints

| Macro | Intended Workload | Default Pipeline |
| :--- | :--- | :--- |
| `bugfix` | Issue reports & regressions | `INTAKE → SPEC → REPRO_TEST → IMPLEMENT → VERIFY → PR` |
| `feature` | Scoped feature tickets | `INTAKE → SPEC → PLAN → IMPLEMENT → VERIFY → PR` |
| `pr-shepherd` | Open PRs with failing CI / review comments | `INTAKE → DIAGNOSE → IMPLEMENT → VERIFY → PUSH` |
| `migration` | Large multi-file refactors | `INTAKE → DECOMPOSE → FAN_OUT → MERGE → VERIFY → PR` |
| `dark-factory` | Zero-human-review autonomous delivery | `INTAKE → SPEC → IMPLEMENT → VERIFY → HOLDOUT_EVAL → MERGE` |

---

## 3. Durable FSM States

Every ticket run progresses through a persisted state machine:

```text
  INTAKE ──► SPEC ──► PLAN ──► IMPLEMENT ──► VERIFY ──► PR ──► DONE
                                   ▲            │
                                   │ (repair)   │ (fail & attempts < max)
                                   └────────────┘
                                                │ (attempts >= max)
                                                ▼
                                            ESCALATED
```

Each persisted run record (`.factory/state/<runId>.json`) stores:
- `runId`, `ticketId`, `ticketTitle`, `macro`
- `state` (current FSM state)
- `worktreePath`, `branch`
- `repairAttempts` (count)
- `history[]` (timestamped state transitions, command exit codes, and summaries)
- `error` (if failed or escalated)

---

## 4. Emitted `.factory/` Bundle Layout

Running `ff compile` produces:

```text
<target-repo>/
└── .factory/
    ├── compiled.json        # Resolved FactorySpec + RepoProfile + FSM graph
    ├── prompts/
    │   ├── spec.md          # Phase prompt for ticket -> NLSpec
    │   ├── implement.md     # Phase prompt for coding agent
    │   └── repair.md        # Phase prompt for fixing verification failures
    ├── state/               # Durable JSON checkpoints per run
    └── worktrees/           # Isolated git worktrees per ticket
```

---

## 5. CLI Interface (`ff`)

- `ff init [dir]` — Introspects the target repo and generates a starter `factory.yaml`.
- `ff compile [config]` — Validates `factory.yaml`, introspects the repo, and emits the `.factory/` bundle.
- `ff run --ticket <id> --title <title> [--body <body>]` — Executes a ticket through the compiled factory FSM in an isolated `git worktree`.
- `ff status [dir]` — Lists all persisted factory runs and their current FSM states.
