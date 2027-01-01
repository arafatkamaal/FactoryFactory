# `factory.yaml` Examples

Ready-to-use `FactorySpec` manifests for common workflows:

- [bugfix-github.factory.yaml](bugfix-github.factory.yaml) — Polls GitHub Issues labeled `auto-build` / `bug` using `opencode` and opens PRs.
- [feature-swarm.factory.yaml](feature-swarm.factory.yaml) — Feature factory with explicit `lint`, `typecheck`, `test`, and `build` gates.
- [dark-factory-docker.factory.yaml](dark-factory-docker.factory.yaml) — Zero-human-review `dark-factory` using `--network none` Docker verification + external `holdoutDir` + `llmJudge: true`.
- [pr-shepherd.factory.yaml](pr-shepherd.factory.yaml) — Repairs failing CI checks on open PRs.

Compile any example against a target repository:

```bash
ff compile examples/bugfix-github.factory.yaml
```
