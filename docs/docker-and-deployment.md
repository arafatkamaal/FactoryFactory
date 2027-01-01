# Docker & Deployment

FactoryFactory supports Docker at two levels:
1. **Running FactoryFactory itself in a container** (`Dockerfile` + `docker-compose.yml`).
2. **Running per-ticket verification inside ephemeral Docker containers** (`sandbox.mode: docker`).

---

## 1. Running FactoryFactory in Docker

### Build & Start with Docker Compose
```bash
TARGET_REPO=/absolute/path/to/target-repo \
GITHUB_TOKEN=ghp_your_token \
ANTHROPIC_API_KEY=sk-ant-... \
docker compose up --build
```

The container:
- Includes **Node.js 20**, **git**, and **GitHub CLI (`gh`)**.
- Mounts `TARGET_REPO` to `/workspace`.
- Runs `ff serve --port 4040 --dir /workspace`.

### One-Off CLI Commands via Docker
```bash
docker run --rm -v "$(pwd):/workspace" factoryfactory:latest init /workspace
docker run --rm -v "$(pwd):/workspace" factoryfactory:latest compile /workspace/factory.yaml
docker run --rm -v "$(pwd):/workspace" factoryfactory:latest run --dir /workspace -t GH-1 --title "Demo"
```

---

## 2. HTTP Control Plane & Webhooks (`ff serve`)

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/` | `GET` | Live HTML status dashboard of all persisted factory runs. |
| `/runs` | `GET` | JSON list of `RunRecord` objects from `.factory/state/`. |
| `/health` | `GET` | Returns `{ ok: true, factory, macro }`. |
| `/webhook/github` | `POST` | Accepts GitHub `issues` (`opened` / `labeled`) events matching `intake.labels`; queues `runTicket` and returns `202 Accepted`. |

---

## 3. Per-Ticket Docker Verification Sandbox

To isolate untrusted test/build commands in an ephemeral container with no network access, configure `sandbox` in `factory.yaml`:

```yaml
sandbox:
  mode: docker
  image: node:20-bookworm-slim
  network: none
```

During `VERIFY`, each command runs via:
```bash
docker run --rm --network none -v <worktreePath>:/workspace -w /workspace <image> sh -lc <command>
```
