# Embedding model uses

`OAF_EMBED_MODEL` configures an embedding provider, for example
`OAF_EMBED_MODEL='(type: ollama, model: embeddinggemma-2)'`. It is separate
from the main, low-cost (`OAF_LC_MODEL`) and decision (`OAF_DECIDE_MODEL`)
models. It requires an OpenAF runtime that supports
`$gpt(chatConfig, embeddingConfig)` and `getEmbeddingsWithStats()`. On older
runtimes every use below reports `unsupported-runtime` and keeps its lexical or
structural behaviour.

Setting the variable never turns a feature on by itself. Each use applies only
inside a feature that is already enabled, and an unavailable or failing
embedding provider always falls back to the non-embedding path.

## Shared infrastructure

- **`MiniAEmbeddings`** (`js/memory/mini-a-embeddings.js`, also exported as
  `MiniAWikiEmbeddings` by `js/wiki/mini-a-wiki-embeddings.js`) stores
  normalized vectors in a compressed H2 MVStore channel. Vectors are keyed by
  `sha256(model config + dimensions + text)`. The input text and credentials
  are not stored. Identical concurrent misses are generated once, cache handles
  are shared within a process, and failures are never cached. `peek()` reads the
  cache without calling the provider. Dimension mismatches are rejected.
- **`MiniASemanticRetrieve`** (same file) fuses a lexical ranking with cosine
  similarity using reciprocal-rank fusion (`1/(61+rank)`), keeping literal
  substring matches first. Each search embeds the query and at most 8 missing
  documents, warming lexical candidates first. A cold search therefore covers
  only part of the corpus, and later searches index the rest. Three consecutive
  provider failures start a 60-second cooldown per model configuration. A cache
  file locked by another search returns `embedding-cache-busy` and falls back.
- **Metrics**: `MiniAEmbeddings.metrics()` keeps process-wide calls, hits,
  failures, duration and token usage, which are included in the agent
  statistics (`js/core/mini-a.js`).

## Where Mini-A uses the embedding model

| Use | Code | Enabled when | Opt-out / budget | Cache file | Effect |
|-----|------|--------------|------------------|------------|--------|
| Conversation history search | `MiniAHistoryVM.prototype.search` → `_semanticCandidates` (`js/memory/mini-a-history-vm.js`) | `historyvm=true` with durable conversation storage | `historyembeddings=off`. `embeddingmaxcalls` (default 9) limits provider calls per search. A search with `mode=exact` keeps the lexical results | `<history store>/embeddings.db` | Hybrid ranking of eligible history objects in the active branch. Summaries are indexed before 2,000-character content chunks |
| Virtualized context search | `MiniAHistoryVM.prototype.contextSearch` → `_semanticCandidates` | Context virtualization (`historyvm` context sources) | Same as above | Same as above | Hybrid ranking of virtualized context objects |
| Automatic skill discovery in a run | `js/skills/mini-a-skill-runtime.js` | `useskills=true` and/or `useskillswiki=true`, no explicit skill mention in the goal, and `skillsautosearch` not `false` | `skillsembeddings=off`. `embeddingmaxcalls` | `~/.mini-a/cache/skill-embeddings.db` | Adds the top semantic skill and wiki candidates (at least 5, or `skillsautolimit`) to the candidate list. Model selection (see [Decisions](DECISIONS.md)) and permission checks still apply |
| Wiki skill search | `__miniASkillSearch` (`js/skills/mini-a-skills.js`) | A non-empty skill search query | `skillsembeddings=off`. `embeddingmaxcalls` | `~/.mini-a/cache/skill-embeddings.db` | Reorders the skill search results by hybrid relevance |
| Wiki graph hybrid reconciliation | `MiniAGraphReconciler` `hybrid()` (`js/wiki/mini-a-graph-reconcile.js`) | Graph reconcile with `reconcile: "hybrid"` (`wikigraphreconcile=hybrid`) | `embeddingMaxCalls` / `wikigraphembeddingmaxcalls` (default 8 cache misses per invocation, at most 1000). `embeddingMaxComparisons` / `wikigraphembeddingmaxcomparisons` (default 10000) | `<graph dir>/reconcile-embeddings.db` | Orders the bounded candidate pages by cosine similarity before grounding and LLM validation. Missing vectors never block grounding |
| Wiki graph embedding refresh | `MiniAGraphReconciler.prototype.refreshEmbeddings`, through the wiki `graph` action `embeddings` and the `graph.embeddings` operation (`utils/wikiOps.yaml`, Studio, wikiman) | Explicit operation on a writable wiki | `embeddingMaxCalls`, `reconcileMaxPages`, `reconcileMaxMinutes`. `preview` makes no calls | `<graph dir>/reconcile-embeddings.db` | Warms the reconcile vector cache independently of builds |

Graph reconciliation can also use an embedding configuration supplied
programmatically (`reconcileEmbeddingModel`, `reconcileEmbeddingRequest`,
`reconcileEmbeddingDimensions` in the graph config) instead of
`OAF_EMBED_MODEL`. Graph embedding inputs combine the title, the description and
up to four passages around technical identifiers, up to 4096 characters. See
[Wiki graph V2](WIKI-GRAPH-V2.md#embeddings-without-llm-validation).

Wiki Studio lists the embedding model in its model status. It requires
`OAF_EMBED_MODEL` before it runs `graph.embeddings` or a `hybrid` reconcile
(`js/studio/wiki-studio-common.js`). Graph upgrade previews estimate the
embedding calls without making them.

## Not used

Normal wiki ingestion and wiki search (`wiki` retrieval) do not use embeddings.
A held-out comparison did not pass the quality gate. See
[Wiki retrieval V2](WIKI-RETRIEVAL-V2.md) and
[Wiki retrieval candidates](WIKI-RETRIEVAL-CANDIDATES.md) for the evaluation and
the optional live comparison script `tests/wikiEmbeddingsQuality.js`.

## Related

- [Embeddings for history and skill discovery](../USAGE.md#embeddings-for-history-and-skill-discovery)
- [Decision API uses](DECISIONS.md#where-mini-a-uses-the-decision-api)
