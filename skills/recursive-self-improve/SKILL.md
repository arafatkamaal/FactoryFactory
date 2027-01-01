---
name: recursive-self-improve
description: Recursive post-run self-improvement loop for FactoryFactory. Run after every FactoryFactory session to diagnose gaps, log lessons, and patch FactoryFactory itself.
---

# FactoryFactory Recursive Self-Improvement Skill

Use this skill **every time FactoryFactory is used** on a repository (or on itself) to identify where it came short or can improve, and immediately upgrade FactoryFactory.

## 1. Run Post-Session Diagnostics

Inspect the target repository's `.factory/state/` and compiled config:

```bash
ff improve --dir <target-repo>
```

Check `.factory/lessons.md` and `ff status <target-repo>` for:
- `ESCALATED` runs or repeated `REPAIR` loops (`repairAttempts >= 2`)
- `harness.provider: mock` instead of a real coding CLI (`opencode`, `claude-code`, `codex`, `gemini-cli`)
- Missing verification commands (`test`, `lint`, `typecheck`, `build`)
- Missing language/framework detection in `src/introspect/introspector.ts`
- Harness flag/timeout/prompt gaps in `src/harness/adapter.ts` or `src/macros/blueprints.ts`

## 2. Patch FactoryFactory Root Causes

When a shortcoming is found in FactoryFactory itself (`/Users/kamaal/Workarea/Antigravity/FactoryFactory`):
1. Implement the fix or enhancement in `src/`.
2. Add a regression test in `tests/`.
3. Verify locally:
   ```bash
   cd /Users/kamaal/Workarea/Antigravity/FactoryFactory
   npm run typecheck && npm run build && npm test
   ```
4. Re-run `ff tune` if prompt/guardrail tuning is needed:
   ```bash
   ff tune -c factory.yaml -b benchmarks.yaml -o factory.tuned.yaml
   ```

## 3. Commit & Sync

Commit and push improvements to `origin/main` so every future factory compiled by FactoryFactory inherits the upgrade.
