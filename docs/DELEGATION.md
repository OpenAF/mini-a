# Delegation in Mini-A

## Overview

Mini-A supports **delegation** — the ability for a parent agent to spawn child Mini-A agents to handle sub-goals concurrently. This enables hierarchical problem decomposition, parallel execution, and distributed workloads across processes, containers, or hosts.

There are four delegation modes / features:

1. **Local Delegation** — A parent Mini-A instance spawns child agents in the same process using async threads (`$doV`)
2. **Remote Delegation via Worker API** — A headless HTTP API server (`mini-a-worker.yaml`) that accepts goal requests and returns results
3. **Forked Sub-agents** — Child agents that inherit a snapshot of the parent's working memory and/or conversation history
4. **Auto-delegation** — Automatic spawning of a summarization sub-agent when a tool result is "noisy" (exceeds a byte threshold or is in the explicit noisy-tool list)

---

## Part 1: Local Delegation

### When to Use

- You want the LLM to autonomously decide when to delegate sub-goals
- You need concurrent execution of independent subtasks within a single session
- You want to control inherited context independently of delegation permissions (`forkpolicy=clean` requests no automatic parent context)

### Enabling Local Delegation

Set `usedelegation=true` when starting Mini-A:

```bash
mini-a usedelegation=true usetools=true goal="Coordinate multiple research tasks"
```

Or in the interactive console:

```bash
mini-a
/set usedelegation true
/set usetools true
```

### Configuration Parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `forkpolicy` | string | `auto` | Outgoing inheritance: `auto`, `legacy`, `clean`, `memory`, `context`, `full` |
| `forkdecide` | boolean | `true` | Allow bounded configured decision assistance for ambiguous automatic inheritance |
| `forkstatemaxbytes` | number | `65536` | UTF-8 limit on automatic state plus projected context; explicit forks retain established state trimming |
| `usedelegation` | boolean | `false` | Enable subtask delegation |
| `workers` | string | (none) | Comma-separated list of worker URLs. If provided, delegation routes to remote workers instead of local child agents |
| `usea2a` | boolean | `false` | Use A2A HTTP+JSON/REST binding (`/message:send`, `/tasks`, `/tasks:cancel`) for remote worker transport |
| `workerreg` | number | (none) | Port to start worker registration HTTP server for dynamic worker discovery |
| `workerregtoken` | string | (none) | Bearer token required by `/worker-register`, `/worker-deregister`, and `/worker-list` |
| `workerevictionttl` | number | `60000` | Heartbeat TTL (ms) before dynamic workers are auto-evicted |
| `maxconcurrent` | number | `4` | Maximum concurrent child agents |
| `delegationmaxdepth` | number | `3` | Maximum delegation nesting depth |
| `delegationtimeout` | number | `300000` | Default foreground wait and stall timeout (ms); activity extends execution unless a hard timeout is set |
| `delegationmaxretries` | number | `2` | Maximum execution attempts for confirmed failures, including the initial attempt |

When `workers` is set, Mini-A fetches each worker's `/.well-known/agent.json` (canonical A2A AgentCard, protocol 0.4.0+) at startup and routes delegated subtasks by matching A2A skills first. It scores workers using skill IDs, tags, names, and examples against the subtask goal. Worker `name` and `description` are secondary signals. If multiple workers share the same effective profile, Mini-A uses round-robin within that group. It falls back to the best compatible worker when no strong skill match exists.

Set `usea2a=true` to switch the parent-to-worker transport from the legacy `/task` + `/status` + `/result` endpoints to the A2A HTTP+JSON/REST flow (`POST /message:send`, `GET /tasks?id=...`, `POST /tasks:cancel`).

### How It Works

When `usedelegation=true` and `usetools=true`:

1. Mini-A registers two MCP tools: `delegate-subtask` and `subtask-status`
2. The LLM can call `delegate-subtask` to spawn a child agent for a sub-goal
3. Child agents run independently with their own step budget, conversation history, and context
4. Results are returned to the parent when the child completes

#### Tool: `delegate-subtask`

```json
{
  "goal": "Analyze the sales data for Q4",
  "maxsteps": 10,
  "timeout": 300,
  "waitForResult": true,
  "worker": "data-east",
  "skills": ["data-analysis"]
}
```

- `goal` (required): The sub-goal for the child agent
- `maxsteps` (optional): Maximum steps for the child (default: 10)
- `timeout` (optional): Deadline in seconds (default: 300)
- `waitForResult` (optional): Block until child completes (default: true)
- `worker` (optional): Partial name hint to prefer a specific remote worker (matched against name, description, URL)
- `skills` (optional): Array of required skill IDs or tags — only workers with **all** listed skills are considered (e.g. `["shell"]`, `["time"]`, `["network","tls"]`)
- `fork` (optional): Omit it to follow the effective policy. Explicit `false` suppresses automatic inheritance outside `legacy`; explicit `true` requests the established snapshot behavior. Omit `fork`/`forkscope` unless making an explicit request.
- `forkpolicy` (optional): One-shot incoming inheritance override; independent of `args.forkpolicy`, which controls the child's future delegations.
- `forkscope` (optional, default `["memory"]`): Array controlling what parent state is passed to the fork. Values: `"memory"` (working memory + session memory), `"context"` (last 50 conversation history entries)

> **Shell tasks**: use `skills: ["shell"]` to route to a shell-capable worker. Shell capability is declared by the worker via the `shell` A2A skill (set `shellworker=true` when starting the worker).

The tool description is dynamic — when remote workers are registered their names and skill IDs are listed so the LLM can make informed routing decisions.

**Returns:**

```json
{
  "subtaskId": "a1b2c3d4e5f6g7h8",
  "status": "completed",
  "answer": "Q4 sales increased by 23%...",
  "error": null
}
```

#### Tool: `subtask-status`

```json
{
  "subtaskId": "a1b2c3d4e5f6g7h8"
}
```

**Returns:**

```json
{
  "subtaskId": "a1b2c3d4e5f6g7h8",
  "status": "running",
  "goal": "Analyze the sales data for Q4",
  "createdAt": 1707235200000,
  "startedAt": 1707235201000,
  "completedAt": null,
  "attempt": 1,
  "maxAttempts": 2
}
```

### Console Commands

When delegation is enabled, you can manually delegate tasks from the interactive console:

```bash
# Delegate a sub-goal using the effective forkpolicy
/delegate Summarize the README.md file

# Delegate a forked sub-goal (inherits parent memory + conversation history)
/delegate fork Summarize the README.md using what you already know about this project

# Explicitly suppress parent runtime inheritance
/delegate clean Summarize this supplied text

# Request auto for this task, even when the session uses a forced policy
/delegate auto Continue the analysis

# A literal goal beginning with a modifier
/delegate -- clean the workspace

# List all subtasks (forked subtasks show a [fork] badge)
/subtasks

# Show subtask details
/subtask a1b2c3d4

# Show subtask result
/subtask result a1b2c3d4

# Cancel a running subtask
/subtask cancel a1b2c3d4

# Undo last exchange and cancel any active subtasks
/rewind

# Undo last 3 exchanges and cancel active subtasks
/rewind 3
```

Set `showdelegate=true` to display child agent events as separate console lines instead of inline output.

### Key Behaviors

- **Clean Slate** (default): Children start with no parent conversation history or state
- **Forked context** (`fork=true`): Children receive a snapshot of parent working memory and optionally conversation history — see **Part 4: Forked Sub-agents**
- **Config Inheritance**: Children inherit model config (`OAF_MODEL`, `OAF_LC_MODEL`) but can override specific parameters
- **Concurrency Control**: Limited by `maxconcurrent` (default 4); set `subtaskssequential=true` for one-at-a-time execution
- **Depth Tracking**: Maximum nesting depth enforced (default 3)
- **Automatic Retry**: Failed subtasks run up to `maxAttempts` total attempts with knowledge of previous failures. If a remote submission loses its response or returns no task ID, the outcome is unknown and Mini-A does not resubmit automatically: the worker may already be executing the goal. Failures before submission remain retryable; cancellation is attempted only when the current attempt's remote task ID is known.
- **Timeout Enforcement**: Local subtasks time out after inactivity unless `hardTimeoutMs` is set. Worker tasks also enforce their submitted total execution limit from the moment execution starts.
- **Event Forwarding**: Child interaction events forwarded to parent with `[subtask:id]` prefix
- **Auto-delegation guard**: Children never trigger auto-delegation themselves, preventing cascades

### Example: Parallel Research

```javascript
// Parent goal: "Research and compare three cloud providers"
// The LLM might decide to delegate:

delegate-subtask({ goal: "Summarize AWS features and pricing" })
delegate-subtask({ goal: "Summarize Azure features and pricing" })
delegate-subtask({ goal: "Summarize GCP features and pricing" })

// All three run concurrently (up to maxconcurrent limit)
// Parent collects results and synthesizes comparison
```

---

## Part 2: Remote Delegation via Worker API

### When to Use

- You need to distribute agent workload across multiple processes/containers/hosts
- You want a headless API for programmatic agent invocation
- You need to scale horizontally with multiple worker instances
- You want isolation at the process/container level

### Starting the Worker API

```bash
# Start worker with bearer token authentication
mini-a workermode=true onport=8080 apitoken=your-secret-token

# Or without shell wrapper
ojob mini-a-worker.yaml onport=8080 apitoken=your-secret-token
```

### Worker Configuration

| Parameter | Type | Default | Description |
|---|---|---|---|
| `onport` | number | `8080` | API server port |
| `apitoken` | string | (none) | Required bearer token for auth |
| `apiallow` | string | (none) | Comma-separated IP allowlist |
| `maxconcurrent` | number | `4` | Maximum concurrent tasks |
| `defaulttimeout` | number | `300000` | Default total worker execution limit (ms) |
| `maxtimeout` | number | `600000` | Maximum accepted worker execution limit (ms) |
| `taskretention` | number | `3600` | Seconds to keep completed results |
| `workername` | string | `"mini-a-worker"` | Worker name reported by `/info` |
| `workerdesc` | string | `"Mini-A worker API"` | Worker description reported by `/info` |
| `workerskills` | string | (none) | JSON/SLON array of A2A skill objects, or comma-delimited skill IDs (auto-expanded to minimal `{ id, name, tags }` objects) |
| `workertags` | string | (none) | Comma-separated tags appended to the default `run-goal` worker skill |
| `workerspecialties` | string | (none) | Comma-separated specialty tags also injected into `run-goal`. Shorthand alternative to full `workerskills` JSON |
| `shellworker` | boolean | `false` | Sets `useshell=true` and emits a `shell` A2A skill, enabling parent routing via `skills=["shell"]` |
| `workerregurl` | string | (none) | Comma-separated parent registration URL(s) to self-register with |
| `workerregtoken` | string | (none) | Bearer token used for registration endpoint authentication |
| `workerreginterval` | number | `30000` | Heartbeat interval (ms) used to refresh registration |
| `workerurl` | string | `http://<host address>:<onport>` | Public base URL advertised on registration and in the agent card `url`. Set it when the main instance cannot reach the worker's own IP (Docker published ports, NAT, Kubernetes Services) |

Plus all standard Mini-A parameters: `model`, `mcp`, `rules`, `knowledge`, `useshell`, `readwrite`, `maxsteps`, etc.

### API Endpoints

#### `GET /.well-known/agent.json`

The **canonical** A2A AgentCard (protocol 0.4.0+). Parent agents probe this endpoint first for worker discovery and skill-based routing.

```bash
curl http://localhost:8080/.well-known/agent.json
```

**Response:**

```json
{
  "protocolVersion": "0.4.0",
  "name": "network-east",
  "description": "Network diagnostics worker",
  "url": "http://10.0.0.2:8081",
  "preferredTransport": "HTTP+JSON",
  "capabilities": { "streaming": false, "pushNotifications": false, "stateTransitionHistory": true },
  "skills": [
    {
      "id": "network-latency",
      "name": "Network latency",
      "description": "Measure TCP and TLS latency for remote hosts",
      "tags": ["network", "latency", "tls", "port"],
      "examples": ["Measure latency to yahoo.co.jp:443"]
    }
  ]
}
```

#### `GET /info`

Legacy endpoint (protocol 0.3.x compatibility). Returns capabilities and skills. `limits.useshell` was removed in protocol 0.4.0 — shell capability is now declared via the `shell` A2A skill.

### Specializing Workers

Use A2A skills to make routing behave like tool selection. Workers advertise their skills; the parent's `delegate-subtask` tool lists them in its description so the LLM can route intelligently.

```bash
# Shell worker — use shellworker=true for automatic shell skill emission
mini-a workermode=true onport=8081 apitoken=secret \
  workername="shell-worker" workerdesc="Shell execution worker" \
  shellworker=true

# Network worker with a full skill definition
mini-a workermode=true onport=8082 apitoken=secret \
  workername="network-east" workerdesc="Network diagnostics worker" \
  workerspecialties="network,latency,tls" \
  workerskills='[{ "id": "network-latency", "name": "Network latency", "description": "Measure TCP and TLS latency for remote hosts", "tags": ["network","latency","tls","port"], "examples": ["Measure latency to yahoo.co.jp:443"] }]'

# Time worker — plain comma shorthand (auto-expands to minimal skill objects)
mini-a workermode=true onport=8083 apitoken=secret \
  workername="time-worker" workerdesc="Timezone and current time worker" \
  workerspecialties="time,timezone,clock"
```

The equivalent SLON argument for the network worker.

```sh
workerskills='[(id: network-latency, name: "Network latency", description: "Measure TCP and TLS latency for remote hosts", tags: ["network" | "latency" | "tls" | "port"], examples: ["Measure latency to yahoo.co.jp:443"])]'
```

Mini-A also infers skills from enabled features: `mcp=...` entries, `useutils=true`, `useskills=true`, and `useshell=true` (emits `shell` skill). Explicit `workerskills` take precedence.

#### Protocol Version Compatibility

| Version | Profile endpoint | `limits.useshell` | Shell routing |
|---------|-----------------|-------------------|---------------|
| 0.3.x | `GET /info` (primary) | Present | `requiresShell` flag on caller |
| 0.4.0 | `GET /.well-known/agent.json` (primary, `/info` fallback) | Removed | `shell` A2A skill on worker |

Parents on 0.4.x probe `/.well-known/agent.json` first; if unavailable, fall back to `/info`. Workers on 0.3.x still interoperate — their `limits.useshell` field arrives but is ignored. The `shell` skill (absent on 0.3.x workers) will simply not match `skills=["shell"]` filter, which is correct: those workers haven't declared shell capability via the new protocol.

#### `POST /task`

Submit a new task.

```bash
curl -X POST http://localhost:8080/task \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{
    "goal": "Analyze data and produce summary",
    "args": {
      "maxsteps": 10,
      "useplanning": true,
      "format": "json"
    },
    "timeout": 300,
    "metadata": {
      "parentTaskId": "uuid-parent",
      "delegatedBy": "main-agent"
    }
  }'
```

**Request Fields:**

- `goal` (required): Goal for the agent (max 10K chars)
- `args` (optional): Agent configuration overrides (validated against allowlist)
- `timeout` (optional): Deadline in seconds (clamped to `maxtimeout`)
- `metadata` (optional): Custom metadata for tracking
- `submissionId`, `workerInstanceId` (optional, supplied together): Same-process submission receipt identity; see recovery below.

**Allowed `args` keys:**

`goal`, `format`, `raw`, `chatbotmode`, `useplanning`, `updatefreq`, `updateinterval`, `forceupdates`, `planlog`, `planmode`, `planformat`, `convertplan`, `maxsteps`

**Response (202):**

```json
{
  "taskId": "uuid-task-123",
  "status": "queued",
  "createdAt": "2026-02-06T17:00:00.000Z"
}
```

#### Submission recovery

Workers advertise `submission-recovery-v1` and a `workerInstanceId` through `/info` and `/.well-known/agent.json`. Mini-A negotiates recovery automatically when both are present. Each execution attempt gets a fresh submission ID. Legacy `/task` requests carry `submissionId` and `workerInstanceId` at the top level; A2A `/message:send` carries them in `metadata`.

During receipt retention, identical submissions with the same ID return the same task ID, including concurrent requests. A changed payload or worker instance returns HTTP 409. Submission IDs use 1–128 ASCII letters, digits, underscores, or hyphens. Receipts share the worker's `taskretention` lifecycle; cleanup observes completed tasks even if their client disconnected.

`POST /submission/status` accepts `{ "submissionId": "...", "workerInstanceId": "..." }` using the same bearer/IP checks as task submission. A retained receipt returns `{ "taskId": "...", "workerInstanceId": "..." }`; unavailable receipts return 404, changed worker instances return 409, and rejected admissions retain their error response.

After an ambiguous submission response, Mini-A makes up to three bounded receipt lookups against the selected worker, then resumes status/result observation if it recovers the task ID. Cancellation still wins and cancels late-recovered work. Missing or expired receipts, worker restarts, and older workers retain the explicit `Remote outcome unknown` outcome. An ambiguous execution is never automatically resubmitted or sent to another worker. Receipt deduplication applies only while the receipt is retained; external callers must not replay expired IDs as recovery.

Manager counters `remoteSubmissionRecoveries` and `remoteSubmissionRecoveryFailures` appear in agent metrics as `delegation.remote_submission_recoveries` and `delegation.remote_submission_recovery_failures`. Remote cancellation requests, including watchdog cancellation, use a five-second timeout and count failures in `remoteCancelFailures`.

#### `POST /status`

Poll task status.

```bash
curl -X POST http://localhost:8080/status \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{ "taskId": "uuid-task-123" }'
```

**Response:**

```json
{
  "taskId": "uuid-task-123",
  "status": "running",
  "progress": {
    "step": 3,
    "maxSteps": 10
  },
  "startedAt": "2026-02-06T17:00:01.000Z",
  "elapsed": 15000,
  "events": [
    {
      "event": "💡",
      "message": "Analyzing data...",
      "ts": 1707235201000
    }
  ]
}
```

**Status values:** `queued`, `running`, `completed`, `failed`, `cancelled`, `timeout`

#### `POST /result`

Retrieve final result.

```bash
curl -X POST http://localhost:8080/result \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{ "taskId": "uuid-task-123" }'
```

**Response:**

```json
{
  "taskId": "uuid-task-123",
  "status": "completed",
  "result": {
    "goal": "Analyze data and produce summary",
    "answer": "Summary: ...",
    "format": "json",
    "metrics": {},
    "state": {},
    "error": null
  },
  "completedAt": "2026-02-06T17:00:12.000Z",
  "duration": 12000
}
```

#### `POST /cancel`

Cancel a running task.

```bash
curl -X POST http://localhost:8080/cancel \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{
    "taskId": "uuid-task-123",
    "reason": "User cancelled"
  }'
```

**Response:**

```json
{
  "taskId": "uuid-task-123",
  "status": "cancelled"
}
```


### A2A HTTP+JSON/REST Endpoints (additional compatibility)

The worker also exposes A2A-style HTTP+JSON endpoints aligned with section 11 of the A2A protocol specification:

- `POST /message:send` — submits a task from `message.parts[].text`
- `GET /tasks` — lists known tasks
- `GET /tasks?id=<taskId>` — returns one task record (query parameter based lookup)
- `POST /tasks:cancel` — cancels a task using `{ "id": "..." }` or `{ "taskId": "..." }`
- `GET /.well-known/agent.json` — public Agent Card
- `GET /extendedAgentCard` — authenticated extended Agent Card

Example:

```bash
curl -X POST http://localhost:8080/message:send \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{
    "contextId": "ctx-1",
    "message": {
      "messageId": "msg-1",
      "role": "ROLE_USER",
      "parts": [{ "text": "Summarize the release blockers" }]
    }
  }'

curl -H "Authorization: Bearer your-secret-token" \
  "http://localhost:8080/tasks?id=<taskId>"
```


#### `GET /healthz`

Health check endpoint (no auth required).

```bash
curl http://localhost:8080/healthz
```

**Response:**

```json
{
  "status": "ok",
  "uptime": 123456
}
```

#### `GET /metrics`

Task and delegation metrics (no auth required).

```bash
curl http://localhost:8080/metrics
```

**Response:**

```json
{
  "tasks": {
    "total": 10,
    "queued": 1,
    "running": 2,
    "completed": 6,
    "failed": 0,
    "cancelled": 1
  },
  "delegation": {
    "total": 10,
    "running": 2,
    "completed": 6,
    "failed": 0,
    "cancelled": 1,
    "timedout": 0,
    "retried": 1
  }
}
```

---

## Part 3: Dynamic Worker Registration

Dynamic registration allows worker pods to self-register to a parent Mini-A instance at startup and deregister on shutdown. Static `workers=` and dynamic workers coexist in the same pool.

### Parent-Side Parameters

- `workerreg=<port>` starts a dedicated registration HTTP server.
- `workerregtoken=<token>` enables bearer authentication for registration endpoints.
- `workerevictionttl=<ms>` evicts dynamic workers that miss heartbeats beyond TTL.

### Worker-Side Parameters

- `workerregurl="<url1,url2>"` enables self-registration against one or more parents.
- `workerregtoken=<token>` sends `Authorization: Bearer <token>`.
- `workerreginterval=<ms>` controls heartbeat frequency.
- `workerurl=<url>` sets the address the worker advertises. By default it is `http://<host address>:<onport>`, which inside a container is the container's internal IP.

For a step-by-step setup with processes, Docker Compose, and Kubernetes, see [WORKERS-QUICKSTART.md](WORKERS-QUICKSTART.md).

### Registration Endpoints (Parent `workerreg` Port)

- `POST /worker-register` registers or refreshes a worker.
- `POST /worker-deregister` removes a dynamic worker.
- `GET /worker-list` returns worker list plus registration metrics.
- `GET /healthz` simple liveness response.

### Auto-Eviction and Coexistence Rules

- Dynamic workers get a heartbeat timestamp on registration.
- The watchdog checks heartbeats and auto-evicts stale dynamic workers.
- Static workers from `workers=` are never removed by deregistration or TTL eviction.

### Example: Dynamic Registration with Kubernetes HPA

```bash
# Main
mini-a usedelegation=true usetools=true \
  workerreg=12345 workerregtoken=secret workerevictionttl=90000

# Worker pod/container
mini-a workermode=true onport=8080 apitoken=secret \
  workerregurl="http://mini-a-main-reg:12345" \
  workerregtoken=secret workerreginterval=30000
```

---

## Examples

### Example 1: Single Delegation

```bash
# Start Mini-A with delegation
mini-a usedelegation=true usetools=true

# Goal that triggers delegation
Goal: "Fetch the weather for London, then summarize it"
```

The LLM might use:

```json
{
  "thought": "I'll delegate the weather fetch to a child agent",
  "action": "delegate-subtask",
  "params": {
    "goal": "Get current weather for London using an API",
    "maxsteps": 5,
    "useshell": false,
    "waitForResult": true
  }
}
```

### Example 2: Parallel Delegation

```bash
# Goal: "Compare performance of sorting algorithms"
```

The LLM might spawn multiple children in parallel:

```json
// Child 1: Benchmark bubble sort
delegate-subtask({ goal: "Benchmark bubble sort on 10K elements" })

// Child 2: Benchmark quicksort
delegate-subtask({ goal: "Benchmark quicksort on 10K elements" })

// Child 3: Benchmark merge sort
delegate-subtask({ goal: "Benchmark merge sort on 10K elements" })
```

All run concurrently (up to `maxconcurrent`), then parent collects and compares results.

### Example 3: Multi-Level Delegation

```bash
# Depth 0 (Parent): "Plan and execute a multi-phase project"
# Depth 1 (Child):  "Research phase - gather requirements"
# Depth 2 (Child):  "Summarize academic papers on topic X"
```

Each level can delegate to the next, up to `delegationmaxdepth`.

### Example 4: Using the Worker API

```bash
# Terminal 1: Start worker
mini-a workermode=true onport=8080 apitoken=my-secret maxconcurrent=8

# Terminal 2: Submit task
curl -X POST http://localhost:8080/task \
  -H "Authorization: Bearer my-secret" \
  -H "Content-Type: application/json" \
  -d '{
    "goal": "Generate a technical report on quantum computing",
    "args": { "maxsteps": 20, "format": "md" },
    "timeout": 600
  }'

# Returns: { "taskId": "abc123...", "status": "queued", ... }

# Poll for status
curl -X POST http://localhost:8080/status \
  -H "Authorization: Bearer my-secret" \
  -H "Content-Type: application/json" \
  -d '{ "taskId": "abc123..." }'

# Get result when complete
curl -X POST http://localhost:8080/result \
  -H "Authorization: Bearer my-secret" \
  -H "Content-Type: application/json" \
  -d '{ "taskId": "abc123..." }'
```

### Example 5: Dynamic Worker Registration with Kubernetes HPA

```bash
# Parent instance with registration server
mini-a usedelegation=true usetools=true \
  workerreg=12345 workerregtoken=secret workerevictionttl=90000

# Worker instances self-register and heartbeat
mini-a workermode=true onport=8080 apitoken=secret \
  workerregurl="http://mini-a-main-reg:12345" \
  workerregtoken=secret workerreginterval=30000
```

---

## Part 4: Forked Sub-agents

A **forked sub-agent** is a child agent that starts with a snapshot of the parent's context rather than a clean slate. This avoids re-doing research or re-establishing facts the parent has already gathered.

### Automatic inheritance and migration

`forkpolicy=auto` is now the default for outgoing tasks. It does **not** enable delegation, noisy-tool delegation, tools, shell, memory, or shared stores. Opt into those capabilities separately as before. `forkpolicy=legacy` restores the previous inheritance behavior, including trigger-specific forks and virtualization projections. Legacy `fork=false` historically suppresses snapshots but can still receive a projected view; use a per-task `forkpolicy=clean` to suppress both.

Policies choose `clean` (neither runtime source), `memory` (working/session memory), `context` (recent runtime history or a bounded active virtualization view), or `full` (both categories within budgets). `full` does not promise the complete transcript. Independently configured knowledge, persistent memory, and wiki access retain their normal permissions: a clean handoff is not a security sandbox.

Precedence is existing hard controls, explicit per-task `fork`, per-task `forkpolicy`, then run/session policy (default `auto`). `forkscope` alone never enables a fork. Conflicting explicit `fork` and forced per-task policies fail validation; a run default never defeats an explicit task request. Explicit `fork=true` keeps the memory default and existing overflow behavior; adding a compatible forced per-task `forkpolicy` applies that policy's stricter feasibility requirement. `/delegate fork` explicitly requests memory plus context.

Explicit child `state` or `conversation` is preserved exclusively and suppresses automatic inheritance. Combining either with an explicit inheritance request is an error. Remote conversation files are not transported; provide serialized state for a remote child. Top-level submission options select incoming context, while child arguments configure its later delegations:

```javascript
manager.submitAndRun("Continue the analysis", { forkpolicy: "clean" }, { forkpolicy: "context" })
// This child receives parent history; its own outgoing delegations default to clean.
manager.submitAndRun("Independent task", {}, { fork: false })
manager.submitAndRun("Use both sources", {}, { fork: true, forkscope: ["memory", "context"] })
```

The resolver first removes unavailable sources and facts already supplied verbatim. Nonempty storage, complexity, repository names, and a single matching keyword are insufficient dependency evidence. The initial deterministic evidence rule requires at least two distinct lexical tokens and coverage of at least half the nontrivial goal tokens in one source record. It supports Unicode text without interpreting English scope words as commands. This is a relevance heuristic, not proof of semantic necessity. No available sources and known self-contained noisy-tool summaries resolve immediately. Evidence in the sole feasible source, or at least two nonshared goal tokens supported by each of the two source categories, can also resolve without a model; other cases retain an evidence-based deterministic fallback.

Ambiguous tasks may consult the existing `modeldec` / `OAF_DECIDE_MODEL` abstraction. `forkdecide=false` disables only this classifier; `usedecide=false` disables it together with other decision integrations. Neither omission nor `forkdecide=true` enables the public `decide` utility or unrelated opt-in gates. There is no main/low-cost model fallback.

The optional classifier asks one choice question with feasible scopes plus abstention. Its serialized UTF-8 input is at most 8 KiB, subject to lower inheritance/context limits. It uses at most one attempt per submission snapshot, eight allowance reservations per run, a maximum 2,000 ms transport timeout (or a lower configured timeout/remaining deadline), and non-waiting rate admission. Unsupported capabilities, unfamiliar transports, invalid configuration/output, abstention, failure, and rate pressure keep the deterministic fallback. Current OpenAF adapters using the shared decision HTTP transport can enforce the configured timeout; custom transports without that recognizable contract are skipped. No background request is abandoned to simulate a timeout.

Source material is cloned at submission. Resolution runs outside transition/communication locks inside the existing child execution path; retries and argument rebuilding reuse the prepared result. Validated choices alone enter a bounded run-local cache keyed by content, goal, constraints, budgets, model identity, and policy version. Cache keys and raw context are not logged.

Automatic state and projected knowledge share `forkstatemaxbytes`; token ceilings use the existing token estimate independently. Trimming preserves valid state and untrusted-context delimiters. Automatic policy uses feasible alternatives when optional context cannot fit. Forced `memory|context|full` fails if a requested category cannot survive within limits. Explicit/legacy snapshots retain their previous oldest-history/session-memory trimming and overflow error. The selected scope and omitted/truncated sources appear in task `forkPolicy` diagnostics.

Active virtualization projection excludes duplicate memory/configured-knowledge sources and uses deterministic representations. Shadow/degraded modes use runtime history. Automatic projected knowledge is tracked separately so a later clean grandchild cannot recover it through ordinary knowledge merging.

Remote parents resolve once and send prepared state/views through `/task` or A2A metadata. Workers do not classify an incoming handoff; their decision configuration governs future outgoing tasks. Supplied remote knowledge is literal text and never an implicit request to read a worker-local prompt file. Updated workers advertise `prepared-context-v1`, memory availability, and byte/token ceilings. The parent conservatively intersects advertised limits across registered workers without changing routing. Unknown memory availability excludes automatic memory inheritance. Older workers retain snapshot transport; virtualization views require the updated transport. Worker decision opt-outs remain authoritative, and parent decision credentials are removed from outgoing worker arguments.

Offline verification: `ojob tests/forkPolicy.yaml` covers child inputs, precedence, provider mocks, snapshot/retry behavior, both transports, and matched `legacy` / deterministic / assisted MiniAEval fixtures. These tests establish contracts rather than real-world quality gains. Shared process counters do not provide independent parent/child token attribution; do not add child snapshots to parent totals. Live success, tool repetition, total billed usage, latency, and cost comparisons require separate measured runs and known pricing.

### What is inherited

| `forkscope` value | What is passed to the child |
|-------------------|-----------------------------|
| `"memory"` (default) | Working memory snapshot: all sections (`facts`, `decisions`, `evidence`, `risks`, etc.) from both global and session stores |
| `"context"` | Last 50 `[OBS …]` / `[ACT …]` conversation history entries from the parent's runtime context |

Both can be combined: `forkscope: ["memory", "context"]`.

### How it works

1. The parent captures `_agentState.workingMemory` and optionally `_runtime.context` at fork time
2. The snapshot is serialized and passed as `args.state` to the child (reusing the existing `state=` deserialization path)
3. The child's `_initWorkingMemory` seeds from the snapshot — facts, decisions, evidence, etc. are available from step 1
4. If `forkedContext` was included, it pre-populates `runtime.context` before the child's first LLM call
5. The child accumulates its own new entries on top of the seeded state

### Payload size control

For remote workers the fork state is transmitted as JSON. Large payloads are automatically trimmed:
- Oldest conversation history entries (`forkedContext`) are dropped first
- If still oversized, `workingMemorySession` is dropped
- Controlled by `forkstatemaxbytes` (default 64 KB)

The limit counts serialized UTF-8 bytes. Trimming preserves the parent's snapshot. If the remaining state still exceeds the limit, the child fails before execution with an explicit `forkstatemaxbytes` error.

### Requesting a fork

**Via the `delegate-subtask` tool (LLM-driven):**
```json
{
  "goal": "Summarize findings and write the wiki page",
  "fork": true,
  "forkscope": ["memory", "context"]
}
```

**Via console:**
```bash
/delegate fork Write a summary of everything we have found so far
```

**Via CLI pre-specified tasks:**
```yaml
# scouts.yaml
- goal: "Check for security issues using existing findings"
  fork: true
```
```bash
mini-a usedelegation=true subtasksfile=scouts.yaml goal="Security audit"
```

Startup `fork=true` without `forkscope` retains its historical working-memory-only snapshot (no session-memory copy). Supplying `forkscope` explicitly uses the general category definitions above.

### Explicit and legacy fork scope defaults per trigger

| Trigger | Default `forkscope` | Rationale |
|---------|---------------------|-----------|
| Auto-delegation (noisy tool) | `["memory"]` | Narrow summarization task; context history wastes child tokens |
| `delegate-subtask` with `fork=true` | `["memory"]` | Explicit; add `"context"` if needed |
| `/delegate fork` console command | `["memory","context"]` | User explicitly wants full fork |
| CLI `subtasks=` with `fork: true` | `["memory"]` | No live conversation yet at startup |

---

## Part 5: Auto-delegation (Noisy Tools)

Auto-delegation automatically intercepts tool results that are too large or verbose for the parent's context window, replacing the raw observation with a focused summary produced by a sub-agent.

### How it works

1. A tool executes normally in the parent agent
2. After execution, if the result size ≥ `autodelegationthreshold` **or** the tool name is in `noisytools`, a summarization sub-agent is spawned
3. The common `forkpolicy` resolver selects inheritance. `auto` uses `clean` because the summary task includes the input. `legacy` retains the prior memory-enabled/nonempty-memory fork rule; forced policies apply normally.
4. The sub-agent receives the raw tool output (up to 32 KB) and the parent goal; it answers in 2–5 sentences
5. The parent records a usable summary as `[OBS …] [auto-delegated summary] …`. With execution review active, the summary must pass its own check. If it fails or is still pending when the foreground wait ends, the parent keeps the original tool output. The parent can complete its goal independently of that summary.

### Configuration

| Parameter | Default | Description |
|-----------|---------|-------------|
| `autodelegation` | `false` | Master toggle. Also requires `usedelegation=true`. |
| `autodelegationthreshold` | `8192` | Byte length of the observation that triggers auto-delegation. |
| `autodelegationmaxperstep` | `2` | Cap on auto-delegations per agent step. |
| `noisytools` | `""` | Comma-separated tool names always delegated regardless of size. |

### Guards

- **Recursion prevention**: `_autoDelegate=false` is set on every child agent; auto-delegation cannot cascade.
- **Per-step cap**: `autodelegationmaxperstep` prevents a single step with many large tool calls from spawning too many sub-agents.
- **Error skip**: Auto-delegation is skipped when the tool returned an error.
- **Short deadline**: Summarization sub-agents get a 30-second deadline (`maxsteps=5`).
- **Inheritance policy**: Under `auto`, the summary goal already includes the tool output, so the common resolver selects `clean` without a classification call. Forced policies still apply. Under `legacy`, preserve the previous `usememory=true` plus nonempty-memory fork rule.

### Example

```bash
# Shell output larger than 8KB is automatically summarized
mini-a usedelegation=true usetools=true useshell=true \
  autodelegation=true \
  goal="Run diagnostics on this server and report issues"

# Always summarize shell and web-search results regardless of size
mini-a usedelegation=true usetools=true useshell=true \
  autodelegation=true noisytools=shell,web-search \
  goal="Research and report on cloud pricing"

# Lower the threshold and raise the per-step cap
mini-a usedelegation=true usetools=true \
  autodelegation=true autodelegationthreshold=2048 autodelegationmaxperstep=4 \
  goal="Process multiple large API responses"
```

---

## Part 6: Pre-specified Startup Tasks

You can register sub-agent goals at startup, before the main agent loop begins. These **parallel scouts** run alongside the main loop and their results are automatically appended to the parent's working memory as `artifacts`.

### How it works

1. At `init()` time, goals from `subtasks=` or `subtasksfile=` are submitted to the SubtaskManager
2. If `subtaskssequential=false` (default), all scouts run in parallel alongside the main loop
3. If `subtaskssequential=true`, scouts run one at a time **before** the main loop starts
4. When the main agent produces its final answer, any completed scout results are harvested into working memory

### Inline tasks

```bash
# Parallel scouts — pipe-separated goals
mini-a usedelegation=true usetools=true useshell=true \
  subtasks="List all TODO comments in src/|Count lines of code|Find all test files" \
  goal="Give me a project health overview"
```

### Tasks from file

```yaml
# scouts.yaml
- goal: "Count open GitHub issues"
  timeout: 60
- goal: "Summarize recent git commits"
  fork: true
- goal: "Check if CI is passing"
  args:
    maxsteps: 3
```

```bash
mini-a usedelegation=true usetools=true \
  subtasksfile=scouts.yaml \
  goal="Give project status report"
```

### Sequential startup tasks

```bash
# Run scouts one at a time before the main loop
mini-a usedelegation=true usetools=true \
  subtaskssequential=true \
  subtasks="Step 1: gather raw data|Step 2: validate data|Step 3: transform data" \
  goal="Run the ETL pipeline and report results"
```

---

## Security Considerations

### Authentication

- **Worker API**: Always set `apitoken=` in production
- Bearer token sent via `Authorization: Bearer <token>` header
- No OAuth or mTLS in v1

### IP Allowlist

- Set `apiallow=` to restrict access by IP:

```bash
mini-a workermode=true apitoken=secret apiallow="127.0.0.1,192.168.1.0/24"
```

### Parameter Allowlist

The worker API only accepts a whitelist of remote parameters (`goal`, `format`, `maxsteps`, etc.). Server-side config (like `useshell`, `readwrite`, `mcp`) cannot be overridden by clients.

### Shell Access

- Children inherit `useshell` from parent unless overridden
- Worker API disables shell by default; enable with `useshell=true` at server startup

### Depth Limits

Maximum delegation depth prevents infinite recursion and resource exhaustion.

---

## Monitoring and Metrics

### Delegation Metrics

Delegation metrics are included in `agent.getMetrics()`:

```javascript
{
  delegation: {
    total: 10,
    running: 2,
    completed: 6,
    failed: 1,
    cancelled: 1,
    timedout: 0,
    retried: 2,
    workers_total: 5,
    workers_static: 1,
    workers_dynamic: 4,
    workers_healthy: 4,
    avgDurationMs: 12500,
    maxDepthUsed: 2
  }
}
```

### Console Stats

```bash
/stats
```

Shows delegation metrics alongside other agent stats.

### Worker Metrics

```bash
curl http://localhost:8080/metrics
```

Returns task counts and delegation stats from the worker API.

---

## Troubleshooting

### "Delegation is not enabled"

Ensure `usedelegation=true` when starting Mini-A.

### "Maximum delegation depth exceeded"

Increase `delegationmaxdepth=` or reduce nesting levels.

### "Task timeout"

Increase `delegationtimeout=` or `timeout` parameter in task submission.

### "Unauthorized" from Worker API

Check that `Authorization: Bearer <token>` header matches server's `apitoken=`.

### Child agents not starting

Check `maxconcurrent=` setting and ensure parent has available slots.

---

## Limitations

- **No webhooks/callbacks**: Polling only for status/result
- **No Docker isolation**: Future phase
- **No streaming**: Entire result returned when task completes
- **In-memory task queue**: Task state does not survive worker restarts
- **Fork state size**: Very large working memories or long conversation histories may be truncated when sent to remote workers (controlled by `forkstatemaxbytes`)

---

## Relationship to `mcp-mini-a.yaml` and `mcp-a2a.yaml`

- **`mcp-mini-a.yaml`**: Exposes Mini-A as an MCP server (STDIO/HTTP) for integration with other MCP clients. Supports templating (`servername=`, `servertitle=`, `tooldesc=`, `toolprefix=`) to run purpose-specific agent personas from a single YAML.
- **`mcp-a2a.yaml`**: Bridges external Google A2A-protocol agents into Mini-A as MCP tools. Discovers skills via `/.well-known/agent.json` Agent Cards and routes tasks via JSON-RPC 2.0 — enabling interoperability with LangGraph, Vertex AI ADK, CrewAI, and other A2A frameworks.
- **`mini-a-worker.yaml`**: Headless REST API for programmatic goal execution.

They are **complementary**:

- Use `mcp-mini-a.yaml` when you want Mini-A to be discoverable as an MCP tool by other agents or clients
- Use `mcp-a2a.yaml` when you want Mini-A to call out to external A2A-compatible agents as tools
- Use `mini-a-worker.yaml` when you want a pure HTTP API for task submission

All three can run simultaneously if needed.

---

## Future Enhancements

- Webhook/callback support for async notifications
- Docker container isolation for child agents
- Streaming results via SSE
- Persistent task queue (survives worker restart)
- Result size limits and compression

---

## Summary

Mini-A delegation enables:

✅ **Hierarchical problem decomposition** — Break complex goals into manageable subtasks  
✅ **Parallel execution** — Run independent subtasks concurrently  
✅ **Context control** — Automatic inheritance by default; explicit clean requests suppress runtime inheritance<br>
✅ **Context inheritance** — Forked sub-agents start with a snapshot of parent memory and/or conversation history  
✅ **Auto-delegation** — Noisy tool results are automatically summarized by a sub-agent before entering the parent context  
✅ **Startup scouts** — Pre-specified tasks run in parallel with the main loop; results fed into working memory  
✅ **Distributed workloads** — Scale across processes/containers/hosts via Worker API  
✅ **Autonomous delegation** — LLM decides when to delegate, fork, or both  
✅ **Manual delegation** — Use `/delegate` and `/delegate fork` console commands for interactive control
✅ **Rewind with cleanup** — `/rewind [n]` undoes the last n exchanges and automatically cancels any pending/running subtasks

Combine local, remote, and forked delegation to build sophisticated multi-agent workflows!


## Startup parameter reference

Worker startup settings are listed by `ojob mini-a-worker.yaml -jobhelp` and in the
[worker startup reference](../USAGE.md#worker-startup). `defaulttimeout` (300000)
and `maxtimeout` (600000) are milliseconds; `taskretention` (3600) is seconds.
`workerspecialties` adds routing tags and `shellworker=true` enables shell access
and advertises the shell skill. `apiallow` configures the worker IP allowlist.
Shared parent-side settings, including automatic delegation, fork policy and
subtask scheduling, are covered by the [additional reference](../USAGE.md#additional-public-parameter-reference).
