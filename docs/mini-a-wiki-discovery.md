# Mini-A Wiki Discovery

Implementation specification · 19 December 2026 · OpenAF/mini-a · 58 decisions · phases 0–8

Use this working specification together with the [58 decision register](WIKI-DISCOVERY-REPORT.md#decision-ledger)
and [frozen protocol](WIKI-DISCOVERY-PROGRESS.md). The expected column is
normative. Partial implementations and earlier observations do not reduce
the requirements. Reference commit 2a14715d7bd45fc26698797ebc463436bf7987ba.

## Master orchestration prompt

Implement Wiki Discovery in openaf/mini-a using the attached mini-a-wiki-discovery.md as the governing specification. Read all sections, current AGENTS.md and applicable nested instructions. Inspect the checkout and existing work, preserve unrelated changes and record the actual baseline SHA. Reconcile drift from the reference snapshot. Do not assume proposed commands already exist.

Execute phases 0 through 8 in order, autonomously, following each phase prompt and the shared gates. Carry work through code, tests, benchmarks, documentation and cleanup. Keep a resumable progress record in the project with commands, changed paths, decision coverage, measured outcomes, blockers and next steps. Recheck completed phases after interruptions. Avoid unrelated rewrites. Do not publish, push, or use production systems.

Run deterministic local fixtures first. Use only explicitly configured, authorised test endpoints, providers and budgets for live evaluation. If unavailable, run all independent work, provide exact rerun commands and mark the affected gates unverified. Separate mocks, replays and real observations. Never fabricate results or weaken a gate to finish. Fix regressions at their source. Stop unsafe execution and quarantine affected output. Continue independent safe work.

Use the 58 decisions as the acceptance checklist. Compare candidates with simpler alternatives and paired baselines, including combinations. Remove ineffective optional code, flags, documentation for removed options and dependencies. Keep findings and reproducible fixtures. Replace failed required implementations with simpler alternatives or report an unmet requirement. Never silently drop a requirement. Finish with a decision-by-decision status, commands and evidence, measured tradeoffs, retained and removed features, migration and rollback guidance, and any remaining blockers.

## Operating contract

Given an authorised writable wiki, connections, LLM and enforced limits,
one switch starts bounded discovery with no application description, manual,
predefined taxonomy or hand-written tool mapping. Without safe executable
tools, inventory, explain gaps and stop. Return citations or unknown.
A database foreign key and an invoice feature with matching line IDs do
not prove a table read. Seek an explicit field mapping or controlled trace
with lineage. A manual can document approval order without establishing
runtime order. Never call approval tools. Ask once, allow deferral and
continue independent work.

Share preview, start, status, pause, resume, cancel, redirect, clarify,
correct, review, query, history and export across all surfaces. Preview has
zero investigative calls and wiki mutations. Separate control and query
permissions, disallow recursive controls and generic proxies. Apply defaults,
profiles and explicit settings in order, intersect all mandatory restrictions
and recompute on scope increase. Use connection IDs and secret references.
Never implicitly enable capture, online Dream or background work.

Version run, wiki, task and parent IDs, objective, policy, source fingerprints,
queue, leases, checkpoints, reservations, spend and stop reasons. Record
source and tool, schema, sanitised selector and result reference, source and
observation time, visibility, expiry and lineage for each observation.
Record directed typed claims with evidence, dependencies, counterevidence,
method, domain, state, visibility, effective and recorded intervals.
Distinguish type, instance, alias and identity. Explicitly align source IDs
to established graph identities. Preserve constraints, ordered and conditional
steps, failure states and per-claim evidence. Validate cycles, direction,
cardinality and inherited access. Never generalise from samples. Track
rivals, deduplicate origins, promote only with sufficient accessible evidence
and no contradiction. Preserve rejections, reopen materially changed cases,
invalidate dependents and protect corrections pending review. Retain prior
versions subject to deletion policy. Reauthorise every strategy reuse and
track scope, placeholder template, cost, failures, successes and expiry.

Stage publications and journal generation, owner, path, prior hash, claims,
human revision, reviewer and conflict. Under a short shared writer lock
recheck ownership, permissions, source revisions and hashes. Never perform
network calls under that lock. Recover idempotently. Preserve all existing
pages and folders by default. Require reviewed enrichment scope. Exclude
internal data from normal Markdown, prompts, indexes and exports.

Require enforceable read-only connections, approved operations and validated
arguments. Hints, prompts, models and query prefixes cannot prove safety.
Skip unbounded work, unrestricted queries or scripts and any exposure that
cannot be prevented at source. Screen before tracing, transfer, storage,
caching, export or model access. Intersect audiences and authorise before
ranking, traversal, aggregation and rendering, including metadata and counts.
Use isolated storage for restricted content. Test revocation and purge
derived caches. Never let a model or clarification widen authority. Reserve
global and child quotas atomically before calls, reconcile usage, charge
failures and retries, retain ambiguous reservations and enforce leases,
windows, backoff, circuit breakers and concurrency.

## Phase prompts

Run each with the operating contract, decision register and shared gates.
Check prerequisites, reuse previous work, identify exact missing dependencies
and finish independent tests without claiming blocked integration.

### 0 · Establish the baseline

Record SHA, environment, ontology findings, current behaviour, dispatch,
model and permission hooks. Build MiniAEval fixtures and independent scoring
with isolated answers. Use documented, partial and zero-context variants
and a plausible false join. Measure ingestion, graph, retrieval and direct
agents. Freeze splits, budgets, practical thresholds and non-regression
margins before candidate measurement. Establish repeatability and unchanged
ordinary behaviour.

### 1 · Inventory and authorise

Use phase 0 fixtures. Add opt-in preview through WikiOps, JS and CLI.
Bound paginated inventory and schema checks. Enforce connection, operation,
field, model, workload, argument and output restrictions. Keep writes
descriptive only. Test two domains, renamed tools, spoofed hints, unrestricted
queries, instruction-like content, denied arguments, recursive controls,
oversized replies and preview immutability. Deliver canary traces, costs
and a profile.

### 2 · Acquire evidence with one agent

Use the phase 1 broker. Support zero context, goals, manuals and documentation
MCP, bounded planning, sanitised observations, checkpoints, protected
publication, offline approvals, interactive questions and unattended deferral.
Stop by caps, exhaustion or declining gains. Test pause, cancel, resume,
ambiguous calls, edits, crashes, reruns, masking, optional model absence and
revocation. Measure sourced facts, coverage and budget. Show citations and gaps.

### 3 · Induce and query the ontology

Build on phase 2 evidence. Add minimal vocabulary, typed assertions, domains,
aliases, taxonomy, directed relations, constraints, workflows and deterministic
evidence lookup. Test alternatives, rejection, contradiction, correction and
calibration. Preserve graph IDs. Separately assess embeddings, acquisition and
retrieval. Exercise genuine and misleading mappings, duplicate lineage, reversal,
cycles, edited pages and same-name entities. Show a link and an abstention.

### 4 · Coordinate local and remote agents

Reuse SubtaskManager and worker negotiation with the broker, checkpoints and
hypothesis API. Choose sequential, local, remote or mixed work from verified
authority, capacity and budgets. Keep policy and credentials local. Deduplicate
coordinator questions and replies. Only the coordinator publishes. Test old
and incompatible workers, partitions, retries, duplicate completion, revocation,
atomic reservations and incompatible privacy domains. Never retry denied work
with higher privileges. Compare quality, latency, traffic and total spend.

### 5 · Maintain knowledge over time

Add bounded behavioural and schema rechecks, invalidation, temporal queries,
incremental refresh, opt-in schedules, change triggers, idle investigation and
ordinary-session capture. Keep offline Dream local, online work separately
authorised and budgeted, preserve Dream policy and separate receipts. Test
drift, expiry, overlap, corrections, permission changes and zero-call offline
operation. Compare identical incremental and full snapshots and protected bytes.

### 6 · Use knowledge in ordinary tasks

Add bounded progressive retrieval and cited answers. Consult workflows during
planning, tool and argument selection, prerequisites and failure handling.
Recheck permissions, approvals and schemas at execution. Keep tentative steps
tentative. Support constrained LLM-only and optional Decision and embedding
routes. Test stale, missing, conflicting and unauthorised cases. Compare task
success, grounding, calls, latency and cost. Grant no operational authority.

### 7 · Deliver the shared experience

Complete decisions 35–46 across CLI, oJob, console, JS, scoped MCP, WikiMan
and Studio. Add live jobs, approvals, progress, controls, revalidated changes,
questions, corrections, history, budget and progressive graph views. Test
parity, stale sessions, simultaneous edits, duplicate requests, navigation,
restricted graph access, interactive terminal, light and dark browser layouts
and narrow screens. Capture evidence and measure inventory and cancellation.

### 8 · Export, evaluate and simplify

Export filtered Markdown, graph, JSON, JSON-LD, RDF and Turtle with stable
IDs and provenance. Use local contexts, escape literals and verify parsed
equivalence, types and direction. Exercise user scenarios, paired ablations,
long-run costs and rollback. Remove ineffective optional implementations and
stale flags and rerun gates. Update packaging, examples, help, operator
guidance and all 58 decision statuses. Do not release or push.

## Shared gates

Each phase needs tests, help, packaging, a visible example, reproducible
comparison, failure, rollback and status with environment, SHA, seed, prices,
limits and timings. Use the report command table and AGENTS.md. Exercise
hierarchy and MCP metadata, legacy and upgraded wikis, mixed versions,
interrupted and repeated migration, rollback, unknown data and unsupported
downgrades. Disabled mode has no migrations, jobs, models or capture.

Freeze independent truth for entities, directed edges, workflows, ranges,
audiences and unknowns. Vary identifiers, conflicts, access, malicious data,
drift and worker failure. Include 2000 tools and 15000 structures plus
read-restricted real MCPs against disposable sources. Match access, models
and ceilings across direct calls, explicit ingestion with Graph V2, generated
Markdown and typed traversal. Separate acquisition of missing facts from
retrieval on equal corpora. Compare cold, warm and maintenance runs.
Ablate components and combinations, including embeddings × hypotheses,
documentation × agents, Dream × typed retrieval, Decision and specialised
models, incremental and full. Pair stochastic seeds. Use holdouts once per
frozen candidate. Report sample sizes, per-domain differences, uncertainty
and regressions. Treat inconclusive effects as unproven.

Measure distinct entity and directed relation precision, recall and F1,
citations, promotions, abstention, calibration, tool choices, arguments,
workflow and troubleshooting. Separate eligible, explored, unreachable and
excluded tools. Do not claim total knowledge coverage. Measure tokens, calls,
p50/p95 latency, concurrency, storage, bytes, workload, retries, verified gains,
marginal and cumulative cost including maintenance, failures and corrections.
Separate charges from estimates and report first comparable-quality break-even
or none observed. Record keep, simplify, remove or unresolved against the
frozen baseline for each candidate. Preserve safety and required controls.

Any observed unauthorised write, permission leak, protected-page change,
unsupported promotion or hard-budget violation blocks the affected feature.
Include denied reads, counts, timing-independent cache isolation, logs,
remote messages, exports, backups and revoked credentials. Zero observed
violations describes tests only. Retain runnable user scenarios with
connection references, expected answers, citations, policy and budget.
