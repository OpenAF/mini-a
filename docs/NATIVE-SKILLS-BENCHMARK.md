# Native Skills measurements

See the [vskills comparison](VSKILLS-BENCHMARK.md) for before and after results
with exact selection, authenticated native grants and restricted retrieval.

## Phase 4 with authenticated grants

The [deployment guide](NATIVE-SKILLS.md#direct-lookup-on-openaf-t8) describes
the trust boundary. These local runs use the OpenAF t8 resolver and issuing
tool hook committed as `504b4ec9` and `02c28255`, a matching oJob-common and
Mini-A based on `51a6dd1`. The installed runtime was left in place. The
[raw offline results](../tests/results/native-skills/offline.jsonl) cover 32
configurations on macOS. The [pre-change guide measurements](../tests/results/native-skills/guide-before.jsonl)
use `51a6dd1` with the first resolver build, before the tool hook.

### What the comparison measures

Each server starts with the same physical fixture and existing lexical index.
Index times come from the original fixture preparation described below. They
were not retimed. Startup ends with the first successful server/discover.
Peak RSS is sampled every 250 ms and can miss brief peaks. A cold operation
is its first call in a fresh JVM, with OS caches intact. HTTP uses ten serial
probes then ten probes with four workers, all targeting the same ten IDs.
The independent session and tenant tests use distinct credentials. A single
STDIO pipe has ten serial probes after the cold one. Timings are local,
including transport, with other JVMs running. A ten-sample p95 is the maximum.

The HTTP baseline runs the tools-only `e938d45` archive. Guide, curated and
domain use the current server. HTTP hybrid requests all features without a
verified identity and therefore serves three listed entries and virtual refs.
Hybrid STDIO combines those three entries with working private grants. The two
OAuth HTTP runs use the same local introspection service, no introspection
cache and the same scope policy. Only `skillsmcpdirect` changes. OAuth suppresses
custom listed packages in both cases.

### Startup, index and memory

Each server cell gives **startup ms / peak RSS MiB**. The first guide column
is the earlier checkout. The other columns use the updated code.

| Skills | Index ms | Guide before | Baseline | Guide | Curated | Domain | Hybrid HTTP | Hybrid STDIO | OAuth, grants off | OAuth direct |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 21711 | 3863 / 388 | 3669 / 392 | 4608 / 386 | 4867 / 389 | 2497 / 389 | 4699 / 396 | 2879 / 383 | 2709 / 529 | 2600 / 404 |
| 1000 | 72403 | 3922 / 439 | 5591 / 387 | 5464 / 383 | 8825 / 392 | 5595 / 370 | 5529 / 373 | 4202 / 377 | 2602 / 548 | 2581 / 406 |
| 10000 | 568458 | 4012 / 399 | 5591 / 395 | 2947 / 390 | 4761 / 541 | 4949 / 395 | 3070 / 391 | 2566 / 387 | 2569 / 552 | 2697 / 408 |
| 100000 | 97153 | 4022 / 391 | 20107 / 532 | 2772 / 395 | 3178 / 375 | 3180 / 379 | 3470 / 397 | 2862 / 371 | 2850 / 519 | 3921 / 403 |

### Offline retrieval and disclosure

All 632 positive probes passed precision@1, recall@1, scripted activation and
task completion. Every search and recommendation agreed on the exact identifier.
All 32 unrelated queries returned no recommendation. The 128 direct probes
also checked the unlisted URI, source ref, private zero-TTL hints, expected
device number and manifest size and SHA-256. No grant appeared in discovery.
All eight cross-session requests in the OAuth benchmark were denied. These
fixtures test exact retrieval and delivery. They do not measure free-form
semantic generalization.

Each positive probe makes four tool calls (search, recommend, open, read).
Listed modes add one native read, and direct modes instead add skills/get and
resources/read. Negative probes use one recommend call. HTTP discovery stays
at **6,878 bytes** with one 564-byte listed guide in both OAuth configurations,
about 1,720 tokens using four ASCII bytes per token. The other HTTP modes retain
the discovery sizes in the historical table. Hybrid STDIO uses 7,727 bytes.
The new guide body is 1,700 bytes, retrieved only when requested. Returning a
grant in both ranking results adds 234 characters across the four tool results.
A client taking just search → get → native read sees 2,064–2,066 compact
JSON characters (about 516–517 estimated tokens), excluding RPC envelopes.

### Latency in milliseconds

The OAuth comparison below gives **serial p50 / p95**. With grants off,
the native read is the listed retrieval guide. With grants on, the native
read is the exact hit. The same package is fetched again in the parallel
phase. Detailed timings for all operations in all modes are in the raw rows.

| Skills | Transport and grants | Search | Recommend | Open | Read | Get | Native read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | OAuth, grants off | 208 / 217 | 209 / 221 | 197 / 207 | 199 / 208 | — | 115 / 117 |
| 100 | OAuth, grants on | 132 / 156 | 131 / 150 | 121 / 127 | 123 / 136 | 118 / 130 | 119 / 135 |
| 100 | Hybrid STDIO | 40 / 50 | 36 / 44 | 9 / 12 | 15 / 19 | 6 / 9 | 8 / 9 |
| 1000 | OAuth, grants off | 207 / 219 | 209 / 216 | 197 / 212 | 199 / 208 | — | 116 / 122 |
| 1000 | OAuth, grants on | 132 / 149 | 132 / 141 | 120 / 122 | 123 / 125 | 114 / 120 | 117 / 121 |
| 1000 | Hybrid STDIO | 30 / 52 | 28 / 41 | 9 / 14 | 12 / 25 | 6 / 10 | 8 / 14 |
| 10000 | OAuth, grants off | 226 / 321 | 220 / 321 | 207 / 305 | 209 / 303 | — | 116 / 121 |
| 10000 | OAuth, grants on | 163 / 169 | 155 / 187 | 130 / 132 | 133 / 136 | 125 / 131 | 120 / 126 |
| 10000 | Hybrid STDIO | 25 / 38 | 19 / 22 | 5 / 6 | 7 / 8 | 3 / 4 | 4 / 5 |
| 100000 | OAuth, grants off | 319 / 345 | 325 / 344 | 295 / 319 | 298 / 332 | — | 117 / 123 |
| 100000 | OAuth, grants on | 155 / 173 | 154 / 171 | 130 / 133 | 135 / 139 | 125 / 128 | 126 / 134 |
| 100000 | Hybrid STDIO | 22 / 27 | 21 / 23 | 6 / 7 | 8 / 17 | 4 / 7 | 5 / 9 |

Direct OAuth HTTP first calls and **four-worker p50 / p95** follow.

| Skills | Sample | Search | Recommend | Open | Read | Get | Native read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | Cold | 315 | 147 | 137 | 147 | 133 | 134 |
| 100 | Concurrent | 126 / 240 | 128 / 354 | 110 / 231 | 119 / 233 | 117 / 231 | 115 / 232 |
| 1000 | Cold | 380 | 140 | 129 | 134 | 125 | 125 |
| 1000 | Concurrent | 43 / 355 | 119 / 239 | 7 / 120 | 120 / 232 | 117 / 228 | 118 / 232 |
| 10000 | Cold | 395 | 134 | 130 | 135 | 120 | 150 |
| 10000 | Concurrent | 40 / 238 | 129 / 245 | 8 / 231 | 121 / 226 | 118 / 239 | 118 / 428 |
| 100000 | Cold | 505 | 176 | 155 | 161 | 145 | 146 |
| 100000 | Concurrent | 144 / 264 | 150 / 378 | 16 / 239 | 132 / 343 | 117 / 236 | 126 / 349 |

The [first 1k comparison](../tests/results/native-skills/before-template-fix.jsonl)
raised the existing search p95 alert. The combined serial and concurrent p95
was 783 ms versus 323 ms with grants disabled, exceeding 2× baseline plus
100 ms. Rebuilding templated tool descriptions on every authorization check
added work even to open and read. Direct mode now resolves the three static
label templates once. It still checks the current tool list, scopes and mount
on every lookup. The regression test compares complete tool lists. The final
1k search p95 was 242 ms versus 316 ms with grants disabled. None of the
final pairs exceeded the existing latency, startup or RSS thresholds.
The timing benefit includes template rendering savings. At 100k, direct
startup took 3,921 ms versus 2,850 ms with grants off. One run cannot
establish a distribution for startup or peak memory. A
[reverse-order repeat](../tests/results/native-skills/reverse.jsonl) under
heavier load saw 8,762 ms with direct grants and 10,037 ms without at 100k.
The corresponding 1k startups were 9,031 and 9,069 ms. All 84 repeat probes
passed. Startup differences did not reproduce consistently. The timings
include JVM compilation and scheduling, so do not use them as service targets.

### Separate model evaluation

The [model run](../tests/results/native-skills/model.jsonl) used `ergo:cloud`
from `OAF_MODEL`. Each mode used one decision batch with two relevant tasks
and two vocabulary-matched distractors. The client removed grants before
sending candidate metadata to the model. In direct mode it verified the
selected package through get and read. Calls count recommend and all follow-up
tool or native requests, excluding discovery and guide loading. Usage is
provider-reported for the decision batch. There was no monetary price in
the response.

| Mode | Correct activations | False activations | Completed | Calls | Prompt | Completion | Total tokens | Model ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | 2/2 | 0/2 | 4/4 | 8 | 702 | 165 | 867 | 2199 |
| guide | 2/2 | 0/2 | 4/4 | 8 | 1066 | 129 | 1195 | 2508 |
| direct | 2/2 | 0/2 | 4/4 | 10 | 1066 | 129 | 1195 | 2023 |

These four examples test the client sequence. They do not show a model-quality
improvement. The direct and guide prompts intentionally contain the same data.

### Phase 4 regression coverage

- Mini-A's aggregate suite on installed OpenAF t8 20261228 passed
  **1,066/1,066 tests and 9,177 assertions** before and after the integration.
  The two isolated runs produced identical pass names and result files.
  After the second snapshot, the adapter explicitly selected secure UUIDs
  (already the runtime default) and separated audit lines. The final
  direct and ledger suites cover these edits. Aggregate tests alone do not
  exercise the new OpenAF hook.
- The updated OpenAF build passed 15/15 advanced MCP and 28/28 OAuth tests.
  The combined MCP suite passed 38/40. The unsupported-version error code and
  mirrored Mcp-Param header cases failed identically on the previous build.
  The local build logged an oJob saved-file warning during repacking.
  The resulting JAR successfully ran both Mini-A transports.
- The standalone direct suite verified matching tool schemas, operation with
  and without a prefix, the master switch, legacy calls on a modern server,
  redacted audit events, malformed packages, edited references, deleted files,
  symlinks, expiry, published V2 drift and mounted duplicate names. On OAuth
  HTTP, separate sessions, tenants, subjects, missing session claims and
  insufficient scope could not reuse another caller's URI. Concurrent tests
  interleaved two authenticated sessions on one endpoint. A revoked token
  received HTTP 401 on both native methods.
- The ledger test exercised authorization before source reads, a replaced
  manager, cleanup after exceptions and exhaustion of one audience's quota.
  The restricted HTTP suite recorded zero successes in ten unauthenticated
  attempts and one winner in a race for a single-use ref. A previously valid
  direct URI was denied by both restricted profiles. The resolver-only build
  and pre-Skills oJob-common retained virtual retrieval.
- The independent Mini-A runner passed 66/69 before and after. The same
  latency (repositoryOptions), parameterCoverage (wikirepositoryretrieve help)
  and startupPreparation (_setUsage) checks failed. The 28 local skill runtime
  tests, module paths, extracted bundle, wiki guides, approval, evidence,
  virtual skill, transfer and publication tests passed. Testing both JARs
  changes the ignored precompile markers. The bundle test passed after
  regenerating the installed runtime's 93 listed artifacts. No deployment
  or cross-replica grant sharing was tested.

### Phase 4 reproduction

Use the rebuilt OpenAF launcher for `WIKI_MCP_OJOB` with the needed oPacks.
The default launcher is `ojob`. Run in an isolated checkout with free loopback
ports. The large fixture generator and aggregate suite can each take minutes.
The OAuth fixture uses a temporary local introspection listener. No external
model runs unless the last optional command is invoked.

```sh
unset OAF_EMBED_MODEL OAF_MINI_A_WIKI_LEXICAL
export PYTHONDONTWRITEBYTECODE=1
work=$(mktemp -d)
export SKILLS_BASELINE="$work/base"
mkdir "$SKILLS_BASELINE"
git archive e938d45 | tar -xf - -C "$SKILLS_BASELINE"
export OAF_JARGS="-Xmx640m -XX:ActiveProcessorCount=2 -XX:TieredStopAtLevel=1"
oaf -f tests/nativeSkillsGrants.js
python3 tests/nativeSkillsDirect.py --require-direct
python3 tests/nativeSkillsIsolation.py
# Run these in each checkout for the independent and aggregate comparisons.
oaf -f tests/run.js -- --all
OAF_JARGS="-XX:ActiveProcessorCount=4 -Xmx4g" ojob tests/autoTestAll.yaml
python3 tests/nativeSkillsBenchmark.py "$work/corpora" index
python3 tests/nativeSkillsBenchmark.py "$work/corpora" authenticated direct
python3 tests/nativeSkillsBenchmark.py "$work/corpora" baseline guide curated domain hybrid hybrid-stdio
SIZES=100000,1000 python3 tests/nativeSkillsBenchmark.py "$work/corpora" direct authenticated
# On the older resolver-only runtime use the fallback assertion.
# WIKI_MCP_OJOB=/path/to/older/ojob python3 tests/nativeSkillsDirect.py --fallback
# Optional model evaluation
# python3 tests/nativeSkillsModel.py --direct
```

## Historical measurements before the direct resolver

Measured locally on macOS with OpenAF 20261228 and loopback HTTP. The
[deployment guide](NATIVE-SKILLS.md) covers publication, approval and t8 limitations.
The baseline is a checkout archive of `e938d45` before native Skills integration.
All modes use the same seven tools, physical pages and prebuilt lexical index
with `wikiretrievalv2=false`. The current checkout was under concurrent development.
Treat timings as local observations. Other JVMs, including regression jobs, ran
during these measurements.

## What changes with the mode

Guide adds the trusted retrieval procedure. Curated adds one named virtual
package to that guide. Domain adds one primary selector to the guide. Hybrid
combines both and requests direct lookup, which falls back to virtual refs.
Discovery counts compact JSON result bytes for server/discover, tools/list and
skills/list when present. Catalog bytes are the skills/list subset. Estimates
divide the ASCII payload by four and round up. The RPC envelope, guide text and
retrieval responses are excluded. The last column is one separate resource read,
selecting the curated package when present, otherwise the first listed guide
(the domain guide in domain mode).

| Mode | Native entries | Catalog B | Discovery B | Est. tokens | Native read B |
| --- | --- | --- | --- | --- | --- |
| baseline | 0 | 0 | 6250 | 1563 | 0 |
| guide | 1 | 564 | 6878 | 1720 | 1276 |
| curated | 2 | 1139 | 7453 | 1864 | 375 |
| domain | 2 | 949 | 7263 | 1816 | 693 |
| hybrid | 3 | 1524 | 7838 | 1960 | 375 |

Each mode and size passed **21/21** exact identifier probes plus one irrelevant
query. Each positive probe required search and recommend to agree at rank one,
open to match the name and a section read to contain the expected device number.
With one relevant item, precision@1, recall@1, scripted activation accuracy and
section success were all 100% (420/420). There were 0/20 false activations on
the unrelated identifier. These results test transport and deterministic lookup.
The ten identifiers repeat across phases. They cannot establish semantic ranking
quality on unseen natural-language tasks.

Each positive probe used four tool calls plus one resource read in native modes.
Each negative probe used one recommend call. The client verified length and
SHA-256 against the listed manifest for every native read. The four tool responses
averaged about 488 estimated tokens per probe. Model costs appear separately.

## Startup and index preparation

Startup includes launching oJob, connection retries and the first server/discover
response. RSS is the highest observed server PID sample every 250 ms, in MiB.
Sampling can miss a short peak. Each pair below gives **startup ms / peak MiB**.
Index preparation happened once per size outside the timed server process.


| Skills | Index ms | baseline | guide | curated | domain | hybrid |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | 21711 | 6309 / 456.6 | 5888 / 466.7 | 6100 / 458.5 | 7854 / 467.8 | 5731 / 456.8 |
| 1000 | 72403 | 4899 / 458.0 | 4861 / 468.9 | 4743 / 470.6 | 4746 / 458.4 | 5612 / 461.6 |
| 10000 | 568458 | 8208 / 512.2 | 5367 / 499.8 | 5480 / 495.1 | 5968 / 486.1 | 6006 / 495.0 |
| 100000 | 97153 | 50171 / 584.8 | 8899 / 467.0 | 4137 / 466.8 | 4599 / 456.4 | 8918 / 462.9 |

The first three sizes use ordinary legacy reindex. The 100k fixture uses the
existing searchdb bulk loader in 1,000-row batches, checks 100,000 indexed records
and writes the matching lexical manifest. It omits a full metadata prebuild.
That time measures fixture preparation and is **not comparable** to a normal
100k reindex. No index performance improvement is inferred. Read-only modern
startup skips the empty-directory scan and defers mount counts. Search and
explicit context requests retain their existing costs.

## Latency

Each row uses a fresh process. Cold means its first task, without flushing the
OS disk cache. Warm uses ten serial tasks, then ten tasks from four HTTP workers.
Identifiers span the first through last page. Warm pairs are nearest-rank
**p50 / p95 in milliseconds**, rounded after measuring. With ten observations
p95 is the maximum. Concurrent calls include queueing and transport overhead.
A dash indicates no native package.

### First request per operation

| Skills | Mode | Search | Recommend | Open | Read | Native |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | baseline | 984 | 347 | 286 | 305 | — |
| 100 | guide | 921 | 342 | 287 | 317 | 12 |
| 100 | curated | 1325 | 642 | 425 | 540 | 36 |
| 100 | domain | 865 | 316 | 244 | 290 | 10 |
| 100 | hybrid | 871 | 285 | 255 | 292 | 19 |
| 1000 | baseline | 700 | 277 | 226 | 224 | — |
| 1000 | guide | 705 | 289 | 240 | 258 | 11 |
| 1000 | curated | 761 | 292 | 229 | 258 | 19 |
| 1000 | domain | 731 | 277 | 227 | 249 | 9 |
| 1000 | hybrid | 798 | 327 | 247 | 285 | 16 |
| 10000 | baseline | 922 | 322 | 318 | 251 | — |
| 10000 | guide | 914 | 302 | 344 | 245 | 12 |
| 10000 | curated | 1010 | 360 | 353 | 287 | 22 |
| 10000 | domain | 1103 | 366 | 358 | 284 | 10 |
| 10000 | hybrid | 1123 | 474 | 359 | 377 | 35 |
| 100000 | baseline | 1060 | 403 | 249 | 247 | — |
| 100000 | guide | 937 | 375 | 307 | 283 | 12 |
| 100000 | curated | 388 | 149 | 102 | 116 | 8 |
| 100000 | domain | 779 | 322 | 222 | 233 | 10 |
| 100000 | hybrid | 804 | 329 | 227 | 253 | 16 |


### Warm serial

| Skills | Mode | Search | Recommend | Open | Read | Native |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | baseline | 297 / 325 | 295 / 336 | 230 / 287 | 237 / 265 | — |
| 100 | guide | 302 / 378 | 299 / 343 | 231 / 334 | 243 / 300 | 6 / 10 |
| 100 | curated | 339 / 504 | 347 / 604 | 313 / 429 | 283 / 449 | 13 / 21 |
| 100 | domain | 284 / 302 | 274 / 315 | 205 / 244 | 204 / 246 | 5 / 6 |
| 100 | hybrid | 293 / 332 | 286 / 322 | 230 / 287 | 233 / 245 | 11 / 13 |
| 1000 | baseline | 232 / 267 | 230 / 251 | 190 / 207 | 190 / 208 | — |
| 1000 | guide | 240 / 298 | 242 / 283 | 196 / 236 | 195 / 245 | 5 / 6 |
| 1000 | curated | 233 / 273 | 236 / 291 | 184 / 222 | 183 / 202 | 9 / 11 |
| 1000 | domain | 285 / 306 | 296 / 315 | 231 / 254 | 235 / 254 | 6 / 7 |
| 1000 | hybrid | 285 / 356 | 286 / 337 | 230 / 296 | 224 / 283 | 10 / 16 |
| 10000 | baseline | 276 / 321 | 267 / 354 | 195 / 270 | 209 / 245 | — |
| 10000 | guide | 270 / 375 | 265 / 340 | 215 / 270 | 215 / 250 | 5 / 7 |
| 10000 | curated | 295 / 337 | 295 / 329 | 226 / 269 | 225 / 237 | 10 / 12 |
| 10000 | domain | 325 / 370 | 318 / 346 | 240 / 268 | 239 / 276 | 6 / 11 |
| 10000 | hybrid | 360 / 588 | 384 / 509 | 273 / 430 | 279 / 369 | 14 / 46 |
| 100000 | baseline | 312 / 365 | 313 / 389 | 202 / 236 | 216 / 239 | — |
| 100000 | guide | 343 / 389 | 358 / 385 | 233 / 271 | 226 / 256 | 5 / 7 |
| 100000 | curated | 140 / 296 | 141 / 329 | 95 / 232 | 97 / 243 | 5 / 11 |
| 100000 | domain | 290 / 315 | 297 / 323 | 189 / 224 | 193 / 211 | 5 / 5 |
| 100000 | hybrid | 288 / 346 | 297 / 343 | 187 / 260 | 181 / 222 | 10 / 15 |


### Warm concurrent

| Skills | Mode | Search | Recommend | Open | Read | Native |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | baseline | 601 / 1306 | 641 / 1101 | 423 / 1130 | 510 / 762 | — |
| 100 | guide | 564 / 959 | 629 / 1052 | 548 / 665 | 428 / 681 | 35 / 145 |
| 100 | curated | 587 / 852 | 703 / 1735 | 502 / 922 | 388 / 1636 | 32 / 552 |
| 100 | domain | 572 / 903 | 469 / 1243 | 315 / 695 | 449 / 778 | 16 / 73 |
| 100 | hybrid | 387 / 923 | 403 / 936 | 336 / 990 | 377 / 969 | 22 / 154 |
| 1000 | baseline | 314 / 1015 | 334 / 1088 | 332 / 526 | 368 / 828 | — |
| 1000 | guide | 396 / 704 | 535 / 965 | 340 / 560 | 430 / 669 | 29 / 214 |
| 1000 | curated | 310 / 673 | 336 / 766 | 237 / 775 | 326 / 881 | 32 / 291 |
| 1000 | domain | 547 / 1834 | 352 / 1025 | 261 / 547 | 319 / 816 | 20 / 223 |
| 1000 | hybrid | 594 / 1084 | 447 / 782 | 419 / 923 | 296 / 536 | 26 / 196 |
| 10000 | baseline | 365 / 947 | 606 / 1022 | 336 / 857 | 370 / 811 | — |
| 10000 | guide | 408 / 1034 | 463 / 774 | 576 / 1045 | 442 / 674 | 25 / 137 |
| 10000 | curated | 582 / 969 | 583 / 820 | 334 / 852 | 417 / 952 | 43 / 258 |
| 10000 | domain | 602 / 1347 | 740 / 1083 | 659 / 839 | 331 / 814 | 27 / 153 |
| 10000 | hybrid | 955 / 1569 | 773 / 1748 | 683 / 1607 | 453 / 718 | 31 / 66 |
| 100000 | baseline | 620 / 1070 | 501 / 1376 | 463 / 983 | 576 / 996 | — |
| 100000 | guide | 439 / 952 | 531 / 1067 | 371 / 575 | 344 / 525 | 16 / 187 |
| 100000 | curated | 487 / 1401 | 517 / 710 | 435 / 1040 | 343 / 999 | 28 / 313 |
| 100000 | domain | 387 / 874 | 331 / 696 | 297 / 874 | 405 / 619 | 34 / 294 |
| 100000 | hybrid | 279 / 839 | 348 / 746 | 269 / 797 | 236 / 552 | 21 / 81 |


### Warm pooled across both schedules

| Skills | Mode | Search | Recommend | Open | Read | Native |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | baseline | 308 / 753 | 322 / 832 | 287 / 799 | 251 / 757 | — |
| 100 | guide | 341 / 794 | 335 / 873 | 280 / 641 | 300 / 546 | 7 / 110 |
| 100 | curated | 501 / 779 | 507 / 826 | 364 / 742 | 323 / 1148 | 17 / 101 |
| 100 | domain | 300 / 861 | 300 / 795 | 239 / 610 | 239 / 740 | 6 / 62 |
| 100 | hybrid | 314 / 777 | 308 / 882 | 242 / 601 | 245 / 721 | 13 / 132 |
| 1000 | baseline | 246 / 610 | 243 / 950 | 207 / 431 | 202 / 757 | — |
| 1000 | guide | 255 / 579 | 257 / 694 | 207 / 454 | 205 / 533 | 6 / 194 |
| 1000 | curated | 267 / 637 | 261 / 699 | 216 / 736 | 201 / 799 | 9 / 225 |
| 1000 | domain | 303 / 809 | 315 / 801 | 239 / 434 | 243 / 713 | 6 / 126 |
| 1000 | hybrid | 310 / 974 | 305 / 673 | 249 / 725 | 251 / 451 | 12 / 139 |
| 10000 | baseline | 309 / 808 | 297 / 773 | 240 / 588 | 233 / 589 | — |
| 10000 | guide | 304 / 825 | 318 / 650 | 228 / 850 | 236 / 583 | 6 / 90 |
| 10000 | curated | 303 / 914 | 321 / 746 | 232 / 766 | 236 / 869 | 11 / 210 |
| 10000 | domain | 347 / 992 | 346 / 798 | 245 / 790 | 255 / 530 | 8 / 92 |
| 10000 | hybrid | 588 / 1189 | 509 / 1313 | 389 / 1098 | 313 / 594 | 25 / 64 |
| 100000 | baseline | 365 / 957 | 377 / 893 | 233 / 596 | 237 / 835 | — |
| 100000 | guide | 360 / 820 | 365 / 846 | 244 / 563 | 239 / 447 | 6 / 176 |
| 100000 | curated | 296 / 884 | 329 / 686 | 219 / 939 | 234 / 929 | 11 / 140 |
| 100000 | domain | 306 / 748 | 306 / 641 | 197 / 861 | 209 / 585 | 5 / 193 |
| 100000 | hybrid | 288 / 513 | 316 / 691 | 205 / 637 | 194 / 441 | 10 / 45 |

## Regression checks and repeats

The harness requires all expected hits and sections, no irrelevant match, fixed
catalog counts and discovery below 9,000 bytes for these selections. That leaves
approximately 44% headroom over the 6,250-byte baseline. Report a pooled p95
over twice the matching baseline plus 100 ms, startup over twice baseline plus
1,000 ms or RSS over 1.5 times baseline. These are coarse noise alerts derived
from local baseline dispersion. They are unsuitable as production service levels.
No baseline exists for native read latency.

None of the primary run alerts fired. The largest relative tool p95 increase
was open for 10k hybrid (588 to 1,098 ms), followed by open at 1k curated
(431 to 736 ms) and recommend at 10k hybrid (773 to 1,313 ms). At 100k, guide startup dropped from 50,171 ms to 8,899 ms
and the earlier reverse-order trial also observed 38,177 ms vs 4,526 ms.
This gain is consistent with removing eager read-only page listings.

Across the final reverse-order run, 10k hybrid open was 545 vs 390 ms and
recommend was 710 vs 856 ms. At 1k, domain recommend and open **exceeded**
the original alert thresholds (1,228 vs 525 ms and 1,235 vs 490 ms).
The slowdown was visible in the serial phase too. Domain open median was
309 vs 173 ms and recommend median was 405 vs 212 ms. Curated open at 1k
was slower in both orders. These modes include an extra resource request
between tasks. Domain publication is a static startup template and changes
neither virtual ranking nor the open implementation. JVM contention, ordering
and client scheduling are confounders. The measurements do not identify
a single cause.

With four rounds at 1k (81/81 correct per mode), domain p95 was 416 vs 524 ms
for recommend and 470 vs 426 ms for open. Curated open was 363 ms. Neither
alert repeated. Domain open still cost 44 ms more at p95 in this run.
The 100k startup reduction repeated in both orders. Do not rely on an individual
p95 improvement without a quieter host and more independent server runs.

### Final reverse-order run

Startup and pooled p95 in milliseconds

| Skills | Mode | Startup | Search | Recommend | Open | Read | Native |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | hybrid | 6190 | 917 | 595 | 413 | 435 | 116 |
| 100 | domain | 4514 | 624 | 819 | 377 | 696 | 84 |
| 100 | curated | 5050 | 684 | 792 | 845 | 671 | 89 |
| 100 | guide | 5731 | 790 | 860 | 876 | 638 | 131 |
| 100 | baseline | 5452 | 763 | 537 | 622 | 590 | — |
| 1000 | hybrid | 5384 | 808 | 804 | 686 | 807 | 47 |
| 1000 | domain | 5844 | 1315 | 1228 | 1235 | 1079 | 184 |
| 1000 | curated | 11525 | 766 | 858 | 792 | 784 | 114 |
| 1000 | guide | 4280 | 765 | 735 | 669 | 630 | 86 |
| 1000 | baseline | 5876 | 922 | 525 | 490 | 536 | — |
| 10000 | hybrid | 4541 | 616 | 710 | 545 | 436 | 91 |
| 10000 | domain | 4091 | 710 | 735 | 875 | 640 | 30 |
| 10000 | curated | 5514 | 809 | 510 | 450 | 647 | 62 |
| 10000 | guide | 4286 | 459 | 518 | 606 | 533 | 117 |
| 10000 | baseline | 7352 | 605 | 856 | 390 | 407 | — |
| 100000 | hybrid | 3864 | 840 | 876 | 576 | 627 | 119 |
| 100000 | domain | 5389 | 575 | 784 | 639 | 572 | 232 |
| 100000 | curated | 3835 | 571 | 531 | 454 | 447 | 140 |
| 100000 | guide | 3499 | 519 | 576 | 483 | 372 | 117 |
| 100000 | baseline | 27070 | 849 | 890 | 920 | 955 | — |

### Longer 1k run with 40 serial and 40 concurrent tasks per mode

Startup and pooled p95 in milliseconds

| Skills | Mode | Startup | Search | Recommend | Open | Read | Native |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | baseline | 2873 | 569 | 524 | 426 | 490 | — |
| 1000 | domain | 3199 | 447 | 416 | 470 | 339 | 78 |
| 1000 | curated | 3210 | 377 | 452 | 363 | 422 | 111 |

### Earlier diagnostic repeats before final source checks

Startup and pooled p95 in milliseconds

| Skills | Mode | Startup | Search | Recommend | Open | Read | Native |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | domain | 4687 | 515 | 449 | 560 | 651 | 159 |
| 1000 | guide | 4378 | 570 | 799 | 534 | 590 | 197 |
| 1000 | baseline | 5145 | 871 | 758 | 806 | 550 | — |
| 10000 | domain | 5954 | 602 | 498 | 452 | 339 | 129 |
| 10000 | guide | 3623 | 479 | 665 | 890 | 676 | 159 |
| 10000 | baseline | 7744 | 1125 | 615 | 794 | 615 | — |
| 100000 | hybrid | 4546 | 866 | 576 | 439 | 500 | 181 |
| 100000 | guide | 4526 | 1271 | 655 | 651 | 574 | 75 |
| 100000 | baseline | 38177 | 746 | 1008 | 896 | 1035 | — |

## Separate model selection test

The configured OAF_MODEL received one independent four-task JSON batch per
mode on a separate two-skill synthetic wiki. Baseline uses the updated server
with native publication disabled. The client calls recommend on all four tasks,
reads available guide text and supplies curated catalog metadata. The model
chooses an index or abstains. The client checks open and read only for chosen
entries. Two negatives deliberately share terms with relevant procedures.
Calls below count virtual tools. Time covers the one model request. Tokens come
from provider stats. There is no verified monetary rate. This small selection
test measures neither autonomous planning nor a model pass over the size matrix.

| Mode | Model | Correct positive | False activation | Tasks | Calls | Prompt | Completion | Total | ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | ergo:cloud | 2/2 | 0/2 | 4/4 | 8 | 702 | 165 | 867 | 2455 |
| guide | ergo:cloud | 2/2 | 0/2 | 4/4 | 8 | 968 | 178 | 1146 | 3771 |
| curated | ergo:cloud | 2/2 | 0/2 | 4/4 | 8 | 1102 | 125 | 1227 | 3809 |
| domain | ergo:cloud | 2/2 | 0/2 | 4/4 | 8 | 1123 | 118 | 1241 | 2143 |
| hybrid | ergo:cloud | 2/2 | 0/2 | 4/4 | 8 | 1257 | 190 | 1447 | 4381 |

No selection benefit was measurable here. Hybrid used 580 additional tokens
over the tools-only batch. Use the smallest catalog that fits the audience.

## Regression results

- STDIO and HTTP tests passed for both descriptors with modern and legacy
  requests, the guide switch, tool counts, manifests, resource integrity,
  references and budgets. Capability tests simulated absent OpenAF and oJob
  functions. Both descriptors also passed the real tools-only compatibility
  test on both transports using OpenAF 20260907 with oJob-common `306dde1`,
  and OpenAF 20261228 with pre-Skills oJob-common `9512337`. Pairing 20260907
  with the December job passed STDIO but failed HTTP startup in oJob-common
  strict OpenMetrics. The September pair provided a compatible comparison.
- Curated and domain checks covered duplicate names across mounts, invalid
  paths and metadata, missing resources, changes, deletion, restart, tool
  filtering, mount selection and pagination across 50 same-named packages. The wiki transport suite also passed its
  archive and static HTTP fixtures.
- Restricted HTTP checks observed **0 unauthorized successes in 10 attempts**
  across tools/call, skills/list, skills/get, resources/list and resources/read.
  Two simultaneous reads of a single grant yielded one successful read.
  Expired, replayed and foreign-server grants failed. Only the trusted guide
  appeared in native discovery. Separate ledgers were tested. Same-endpoint
  per-user authorization and cross-replica atomicity were not established.
- Lifecycle tests passed for draft, approval, rejection, stale preview, manual
  edits, regeneration, live withdrawal, V2 drift and real graph, federation and
  ontology inputs. A CLI decision was consumed by a separate STDIO server.
  WikiMan passed scripted and interactive checks. Chrome passed Studio approval
  in light desktop and dark narrow layouts (1280 and 390 CSS pixels).
- Focused lifecycle, graph, WikiMan, transfer, CLI, domain, publication,
  isolation and Chrome checks passed in a separate archive with unrelated
  working tree edits excluded. Native inventory entries and hashes match.
  A clean Git archive lacks 108 other inventory files (104 precompiled artifacts
  and four local files). The existing bundle check passed with the working
  directory inventory. A fresh oPack build was not tested.
- The skill runtime passed 28 cases. Management passed 35 checks, transfer
  passed 27, and all three web test modes, package and module path checks passed.
- The independent checks initially passed 65/69 and later passed 66/69.
  Both runs failed latency (repositoryOptions), parameterCoverage
  (wikirepositoryretrieve help) and startupPreparation (_setUsage).
  The initial visualModel failure did not recur. No assertions were relaxed.
- A 1,400 MiB heap trial was stopped after 921 passes as the JVM approached its limit. The paired runs use a 4 GiB cap.
- The initial aggregate attempt recorded 24 failures and stopped in the
  execution suite. Both the frozen baseline and updated checkout were rerun
  with OAF_EMBED_MODEL and OAF_MINI_A_WIKI_LEXICAL unset.
  Both completed with **1,066/1,066 passed, 9,177 assertions**, identical test
  names and results JSON, and exit status 0. This includes all 29 existing
  virtual skill tests. The updated run also logged a NullPointerException
  from Rhino EmbeddedSlotMap.removeSlot on an OpenAF shutdown hook after
  reporting success. This did not occur on the frozen run. Its cause is
  unresolved. Neither CI nor a deployment was exercised.

## Reproduction

Use an OpenAF build with Skills and matching oJob-common. Use a disposable
checkout with the same environment for both runs. The aggregate job binds
port 17878 and writes results in the working directory. Run it sequentially.
The browser test needs Playwright and installed Chrome. Set `SKILLS_CAPTURE` to
an existing private folder for screenshots.

```sh
export PYTHONDONTWRITEBYTECODE=1
work=$(mktemp -d)
export SKILLS_BASELINE="$work/base"
mkdir "$SKILLS_BASELINE"
git archive e938d45 | tar -xf - -C "$SKILLS_BASELINE"

# The independent checks are a separate runner.
export OAF_JARGS="-XX:ActiveProcessorCount=2 -XX:TieredStopAtLevel=1"
oaf -f tests/run.js -- --all

# Remove environment-specific retrieval settings for both aggregate runs.
(
  unset OAF_EMBED_MODEL OAF_MINI_A_WIKI_LEXICAL
  export OAF_JARGS="-XX:ActiveProcessorCount=4 -Xmx4g"
  (cd "$SKILLS_BASELINE" && ojob tests/autoTestAll.yaml)
  ojob tests/autoTestAll.yaml
)
(
  unset OAF_EMBED_MODEL OAF_MINI_A_WIKI_LEXICAL
  ojob tests/skillRuntime.yaml
  for test in nativeSkillsSupport nativeSkillsReview nativeSkillsEvidence wikiSkills wikiSkillsModes wikiSkillsManager wikiSkillTransfer
  do
    oaf -f "tests/$test.js" || exit 1
  done
  for test in nativeSkills nativeSkillsOptions nativeSkillsPublication nativeSkillsDomains nativeSkillsDirect nativeSkillsIsolation nativeSkillsApproval wikiMcpSkills modulePaths bundledSkillsPackage wikiSkillsStudio
  do
    python3 "tests/$test.py" || exit 1
  done
)

# Optional historical runtime checks require a sibling oJob-common git checkout.
mkdir "$work/older"
git -C ../oJob-common archive 9512337 oJobMCP.yaml oJobHTTPd.yaml | tar -xf - -C "$work/older"
WIKI_MCP_INCLUDES="$work/older" python3 tests/nativeSkillsCompatibility.py
# For OpenAF 20260907 export WIKI_MCP_OJOB pointing to that launcher
# and repeat with oJob-common 306dde1 in a fresh directory.

# Generating fixtures is expensive. Reuse this private directory for repeats.
python3 tests/nativeSkillsBenchmark.py "$work/corpora" index
export OAF_JARGS="-Xmx640m -XX:ActiveProcessorCount=2 -XX:TieredStopAtLevel=1"
python3 tests/nativeSkillsBenchmark.py "$work/corpora" > "$work/measurements.jsonl"
python3 tests/nativeSkillsBenchmark.py "$work/corpora" hybrid domain curated guide baseline
SKILLS_ROUNDS=4 SIZES=1000 python3 tests/nativeSkillsBenchmark.py "$work/corpora" baseline domain curated
SIZES=1000,10000 python3 tests/nativeSkillsBenchmark.py "$work/corpora" domain guide baseline
SIZES=100000 python3 tests/nativeSkillsBenchmark.py "$work/corpora" hybrid guide baseline

# Optional. Makes five model requests with synthetic data.
python3 tests/nativeSkillsModel.py
```

The benchmark writes latency summaries to hundredths of a
millisecond and threshold alerts on stderr. Run the initial index build with the
same lexical settings that will be used to serve it. Set `SIZES=100` for a smoke
test. A new work directory is required after changing the fixture generator.
