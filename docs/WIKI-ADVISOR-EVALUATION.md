# Wiki ontology advisor evaluation

## Reproduce the comparison

Run from the checkout root with OpenAF and Python 3.9 or later.

```sh
python3 -B tests/wikiAdvisorBenchmark.py
python3 -B tests/wikiAdvisorBenchmark.py --local
```

The first command writes the [scripted regression report](../tests/results/wiki-ontology/advisor-scripted.json).
The second requires Ollama and an installed `gemma4:e2b` model. It starts a disposable
loopback server with cloud access disabled, uses an 8192-token context and requests
temperature 0, seed 42 and thinking off. It writes the
[local inference report](../tests/results/wiki-ontology/advisor-local.json).
Neither command uses an existing wiki or ambient model configuration.
A failed or partial advisor operation aborts the run before report publication.

## What the comparison measures

The [fixture](../tests/fixtures/wiki-retrieval-v2/advisor.json) separates observatory
development cases from orchard holdout cases. Each page contains two current
machine-readable facts, one retired assertion, three prose facts and one explicit
negative control. The retirement is an external editorial decision. The model
receives the production advisor prompt and eligible passages. The scoring key,
questions and simulated reviewer decisions stay outside the prompt.

Each split uses two disposable wikis. One uses automatic extraction alone.
In the other a reviewer suppresses the retired assertion before generation.
Suppression changes the available text, so each wiki gets its own model call.
For each wiki we compare the same questions before generation, with the draft
pending and after confirmed batch acceptance. Review uses a frozen allowlist
of independent proposals. This simulates a reviewer with correct decisions.
It cannot estimate human accuracy or effort. Pending and reviewed share one
generation and its cost.

- **Ontology quality** uses exact, case-sensitive unique triples. Graph scores
  use all five current facts. Raw and validated suggestions target facts missing
  from that graph before generation. Precision counts unmatched triples against
  the score. Empty precision and unknown USD cost are null.
- **Hallucination checks** count the explicit contradiction among distinct
  comparable triples. Other unmatched triples are ungraded for truth. Malformed
  triples, rejected quotes, missing endpoints and duplicates are separate
  diagnostics. Valid citation boundaries alone cannot establish entailment.
- **Retrieval** requires the expected status and exact documentary proof lines
  or a clean abstention. Prose-only facts have no typed documentary proof.
  The scorer rechecks page revisions and UTF-16 ranges for both advisor quotes
  and answer citations, including fallback excerpts. Question bits follow
  fixture order. Paired wins and losses use the exact two-sided sign test.
- **Resources** include reported input and output tokens, elapsed advisor time
  including any cold start, and edit log bytes. The local model has no configured
  price. The scripted run has no inference or token measurements.

The scripted provider submits three useful additions, a false relationship
with a genuine quote, a duplicate and an invented quote. In both splits the
validator drops the duplicate and fabricated quote. The false suggestion reaches
review alongside three good suggestions, giving a contradiction rate of 1/4.
Review excludes it. The combined graph reaches 5/5 current facts. These are
regression checks with deliberately constructed model output.

## Local Gemma results

The recorded run used `gemma4:e2b` (installed model ID `7fbdbf8f5e45`).
The orchard holdout produced the following results. F1 measures the published
graph. The pending rows also show the number of suggestions shown for review.

| Condition | Suggestions shown | Accepted | Graph F1 | Correct answers |
|---|---:|---:|---:|---:|
| Automatic | 0 | 0 | 0.500 | 7/9 |
| Automatic + pending | 4 | 0 | 0.500 | 7/9 |
| Automatic + reviewed | 4 | 2 | 0.800 | 7/9 |
| Manual suppression | 0 | 0 | 0.571 | 9/9 |
| Manual + pending | 3 | 0 | 0.571 | 9/9 |
| Manual + reviewed | 3 | 2 | 0.889 | 9/9 |

Both holdout drafts recovered two of three missing triples. The model reversed
the requested alias direction in both. The automatic condition also proposed
`Sorting condition Gloves`. Neither draft asserted the explicit false requirement
for Gloves. Across all four drafts, 7/12 validated suggestions matched the key,
0/12 matched an explicit contradiction and five were ungraded for truth.
This narrow test cannot establish a general hallucination rate.

| Split | Prior intervention | Input tokens | Output tokens | Advisor seconds | Correct before and after review |
|---|---|---:|---:|---:|---:|
| Development | Automatic | 370 | 1378 | 26.89 | 5/7 |
| Development | Manual | 365 | 1138 | 20.47 | 7/7 |
| Holdout | Automatic | 374 | 1332 | 22.60 | 7/9 |
| Holdout | Manual | 368 | 1242 | 18.67 | 9/9 |

The four reported calls used 1,477 input and 5,090 output tokens. Reruns can
vary. These measurements exclude development retries. The two holdout wins
from suppression concern the same retired dependency, with zero losses
(descriptive paired p = 0.5). Questions sharing a page are correlated.
Review contributed zero wins and zero losses in either split. A manually
accepted relationship remains outside the documentary proof path.

## Decisions

- **KEEP** automatic extraction and explicit manual suppression. Verify retired
  assertions independently before suppressing them.
- **KEEP** the advisor as an opt-in drafting aid with explicit review. Check
  direction and meaning even when every quoted span is valid.
- **REMOVE** automatic acceptance and retrieval promotion from consideration
  for this rollout. The reviewed graph gained coverage, but these results give
  no evidence of improved documentary answers. A broader independent corpus
  and real reviewer measurements are needed before changing defaults.
