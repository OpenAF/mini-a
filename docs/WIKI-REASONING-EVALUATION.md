# Cited ontology reasoning

Run `python3 -B tests/wikiReasoningBenchmark.py` from the repository root.
It writes [per-question judgments and timing](../tests/results/wiki-ontology/reasoning.json).
No model, hosted wiki or persistent user index is involved.

## Paired results

The fixture uses billing for development and inventory and support for
holdout. Each has ten questions, including three that require following
documented aliases, three manual alias lookups, two direct proofs and two
negative controls. These synthetic domains share question templates. They
test specific behavior and cannot estimate broad transfer.

| Holdout mode | Complete answers | Related passage found | Labeled leads | Median ms | Mean response bytes |
|---|---:|---:|---:|---:|---:|
| Off | 12/20 | 4/6 | 0/6 | 6.77 | 2,305 |
| Documented aliases | 18/20 | 4/6 | 0/6 | 3.66 | 2,612 |
| Curated leads | 12/20 | 6/6 | 6/6 | 6.78 | 2,649 |
| Both | 18/20 | 6/6 | 6/6 | 4.64 | 2,956 |

The six wins and zero losses for documented aliases give a descriptive
paired sign-test p of 0.03125. The questions are correlated within domains.
The two remaining misses are manual mapping lookups. Both abstained with
the relevant excerpt but reported partial search coverage. The complete
answer metric counts these as misses. Development moved from 6/10 to 9/10.

The scorer checks exact proof lines, answer references, page revisions and
UTF-16 citation ranges against the original Markdown, including excerpts
for unknown answers. It checks manual leads separately for the expected
source and passage. The first run captures all answers. Three warm repeats
rotate the four modes and must reproduce the same response hashes. Timing
includes answer computation and excludes indexing and manual setup.
Direct proofs can skip fallback search, so latency depends on the workload.

## Decisions

- **KEEP** documented alias reasoning as an option. It recovered six proofs
  with independently checkable source lines.
- **KEEP** curated leads as a separate option for finding relevant passages.
  They recovered two missing passages without changing answer judgments.
- **REMOVE** automatic promotion of curated facts from consideration.
  A matching passage may mention both endpoints while denying the relationship.
  Keep the default off pending independent real-world evaluation.
