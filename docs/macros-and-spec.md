# FactorySpec (`factory.yaml`) & Macros

## Full `factory.yaml` Reference

```yaml
version: "1"
name: my-service-factory
description: Autonomous bugfix factory
macro: bugfix # bugfix | feature | pr-shepherd | migration | dark-factory

target:
  repo: .
  baseBranch: main
  worktreeDir: .factory/worktrees

sandbox:
  mode: local # local | docker
  image: node:20-bookworm-slim
  network: none # none | bridge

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
  holdoutDir: null # External path to holdout scripts (.sh, .mjs, .js)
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

## Macro Blueprints

| Macro | FSM States | Behavior |
| :--- | :--- | :--- |
| `bugfix` | `INTAKE → SPEC → PLAN → IMPLEMENT → VERIFY → PR → DONE` | Instructs the agent to write a minimal failing reproduction test before fixing. |
| `feature` | `INTAKE → SPEC → PLAN → IMPLEMENT → VERIFY → PR → DONE` | Decomposes the feature into cohesive modules with unit/integration tests. |
| `pr-shepherd` | `INTAKE → SPEC → PLAN → IMPLEMENT → VERIFY → PR → DONE` | Targets failing CI checks or PR review feedback. |
| `migration` | `INTAKE → SPEC → PLAN → IMPLEMENT → VERIFY → PR → DONE` | Repeatable cross-module refactors; pairs with `runDagSwarm`. |
| `dark-factory` | `INTAKE → SPEC → PLAN → IMPLEMENT → VERIFY → DONE` | Skips `PR`; designed for zero-human-review delivery gated by `holdoutDir`. |

## External Holdout Scenarios

To prevent reward hacking (agents modifying tests inside the repo to pass), set `verification.holdoutDir` to a directory **outside** the target repository:

- Place executable `.sh`, `.mjs`, or `.js` scripts inside `holdoutDir`.
- FactoryFactory executes each script in sorted order with:
  - `FACTORY_WORKTREE` — absolute path to the ticket's isolated worktree
  - `FACTORY_TICKET_ID` — current ticket ID
- Any non-zero exit code triggers a `REPAIR` loop (or `ESCALATED` once `maxRepairAttempts` is exhausted).
