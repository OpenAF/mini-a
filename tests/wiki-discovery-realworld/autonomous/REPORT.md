# Autonomous wiki answers

**The prerequisite answer improved.** Both the prerequisite and the relationship now have matching evidence in citation 1. The relationship answer was already correct. On the same ten goals the revised agent matched all nine positive fact probes and abstained on the absent mapping. One answer still failed the strict citation format check.

## Evidence and answers

| Measure | [Prior numbered replay](../answers/REPORT.md) | Prior code, full agent | Revised code, full agent |
|---|---:|---:|---:|
| Wiki facts in excerpt summaries | 6/8 | 6/8 | 7/8 |
| Wiki answers matching the fact probe | 7/8 | 7/8 | 8/8 |
| Wiki answers with strict matching citations | 7/8 | 7/8 | 7/8 |
| Repository mapping answered | Yes | No final action | Yes |
| Absent mapping | Abstained | Abstained | Abstained |
| Malformed bracket references across positives | 0 | 0 | 1 |
| Model requests | 10 | 14 | 11 |
| Input / output tokens | 27,779 / 307 | 73,124 / 1,717 | 60,498 / 1,465 |
| Median agent runtime | — | 37.61 s | 27.59 s |

The earlier comparison prompted Ollama separately from a scripted agent. Here MiniAEval calls Mini-A's real executor on every goal. Local Gemma 4 E4B chooses actions, including a wiki action on the negative control. No predetermined response or answer key enters the agent. Each arm uses the combined read-only source. The direct ablations test wiki, graph, page ontology, graph with ontology, and the linked run. The two arms use identical source revisions. Eight of ten actual agent packets were identical.

* The prerequisite heading was missing from the original five citations. A second statement in citation 5 mentioned the networking solution but the original summary and answer missed it. The revised first citation starts at line 44 and the model explains that enforcement requires a supporting networking solution. Its numeric citation is correct. The additional Markdown label `[network plugin]` fails the unchanged all-brackets check. Counting only numeric references with matching evidence gives 9/9 positive answers. The strict result is 8/9.
* The relationship evidence moved from citation 2 to 1 in the linked run. The model correctly says which object creates the other in both versions. All five direct configurations now put the matching passages first for both questions. The scheduling format remains absent from the summary but citation 4 sufficed.
* Both agents received the same documented repository mapping. The control returned four envelopes missing an action. The revised session returned a cited final answer. This difference is model variability. There is no evidence for attributing it to a retrieval change.
* The prior and revised sessions took 498.4 and 323.6 seconds in total, including process startup. Load, model residency and extra action attempts differed. The revised run reused its first prerequisite result and ran the remaining nine goals in batches of three after isolating the other tests. The control ran without forced unloading. These times and token totals describe individual runs. The local model incurred no per-token bill.

## Linked projection timing

Three alternating process pairs per configuration produced 120 direct calls. Every response matched its checkout's reference including citation order, claims and abstentions. The wiki overhead is the median paired difference between linked and unlinked times for the seven warm documentation prompts, excluding both mapping prompts. It estimates the cost of linking at the answer boundary.

| Milliseconds | Before | After |
|---|---:|---:|
| Additional time with a linked run | 259 | 54 |
| Warm linked median | 290 | 84 |
| Warm linked p95 | 409 | 197 |
| First linked request median | 980 | 750 |
| Warm graph and page ontology median without linking | 36 | 41 |
| Linked median including first requests | 291 | 88 |

Warm linked latency fell 71%. The earlier numbered experiment reported a 508.5 ms single-run linked median. The fresh one-pass measurements were 392 and 153 ms with different machine loads. Use the paired series for the comparison. The unlinked path did not get faster.

## Changes and safeguards

English requirement cues join the existing supplementary search. The ranker can move one matching candidate to the front and preserve the relative order of the rest. The excerpt selector retains heading context. Simple exact questions can also match documented requirements or a pair in either order. The recorded edge direction is preserved. Matching prose never promotes a claim.

Linked answers borrow the live filesystem reader only for the current operation and skip browse snapshot hashing and link export. Source authorization, page identity, revision, pending writes, claim assessment and freshness checks still run. No cross-request answer cache was added.

## Validation and limits

The pinned eight-page ingestion repeated without changes. Graph V2 produced 851 nodes and 1,844 edges with 104 dangling links. Discovery retained 442 wiki candidates and verified only the one external mapping supplied by the pinned GitHub response over loopback HTTP MCP. These are development questions. The checks verify literal excerpts against source line ranges and compare reference facts. They cannot establish that every additional sentence is supported.

All 270 wiki tests passed. The focused contracts passed, including unrelated terms, distracting passages, hidden text and stale lead removal. The isolated integration rerun passed the new direction and indirect-pair tests, STDIO access checks, source conflicts and revocation.

[Loaded attempts](loaded.json) are separate from the paired results. With concurrent tests and high memory pressure, two revised sessions missed the initial wiki packet. One timed out, the other recovered via wiki actions. Those attempts added seven provider requests with at least 29,294 input and 544 output tokens. One response had no usage. The old timeout handler left a JVM alive, which was stopped. The runner now bounds the process group. A subsequent launch was interrupted before inference to isolate workloads. A concurrent MCP check returned `time_limit` and a preliminary baseline timing run exceeded the two-second limit on a cold request. These failures warrant monitoring under load.

The scope is the answer suite. No new cloud model, full five-scenario scale run or hosted GitHub MCP authentication test was performed. Next, evaluate held-out paraphrases, separate Markdown links from citation syntax and measure cold-start deadline misses on larger linked runs.

[Execution and replay](README.md) · [Results](results.json) · [Packets and actions](replay.json.gz) · [Timing samples](timing.json)
