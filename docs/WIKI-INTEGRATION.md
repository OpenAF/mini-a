# Optional Wiki answers and ontology

Use this on a local primary Wiki with a published [V2 passage index](WIKI-RETRIEVAL-V2.md).
Markdown remains authoritative. Wiki pages, [Graph V2](WIKI-GRAPH-V2.md) and
[Discovery](WIKI-DISCOVERY.md) retain their IDs and independent lifecycles.
The new reader is experimental. See the [phrase study](WIKI-ANSWER-PHRASES.md),
[vocabulary study](WIKI-ANSWER-VOCABULARY.md),
[paraphrase study](WIKI-ANSWER-PARAPHRASES.md),
[cross-page results](WIKI-ANSWER-CROSS-PAGE.md)
and [integration checks](WIKI-INTEGRATION-REPORT.md)
before enabling automatic agent context. Ordinary search and the restricted MCP keep their existing contracts.

## Try it locally

Run from the checkout in a fresh shell. This creates a disposable Wiki, without an
application connection or model. The JSON and SLON calls exercise different questions.

```sh
unset MINIA_DISCOVERY_PROFILE OAF_MODEL OAF_DECIDE_MODEL OAF_LC_MODEL OAF_EMBED_MODEL
wiki=$(mktemp -d)
wiki=$(cd "$wiki" && pwd -P)
printf '# Invoicing\n\nInvoice is a subtype of Record\nRecord is a subtype of Document\nINV12 is a Invoice\nBill is an alias of INV12\nINV12 requires Payment\nDraft maps to Ledger\nDraft does not map to Ledger\n' > "$wiki/Guide.md"
export MINIA_WIKI_INTEGRATION="{\"root\":\"$wiki\",\"wikiontology\":true,\"wikiunifiedretrieval\":true,\"wikidiscoverygaps\":\"review\"}"
ojob utils/wikiOps.yaml operation=wiki.reindex wikiroot="$wiki" wikiaccess=rw confirm=true
ojob utils/wikiOps.yaml operation=ontology.reconcile wikiroot="$wiki" wikiaccess=rw confirm=true
ojob utils/wikiOps.yaml operation=wiki.answer wikiroot="$wiki" params='{"question":"Is Bill a Document?"}'
ojob utils/wikiOps.yaml operation=wiki.answer wikiroot="$wiki" params='(question: "What does INV12 require?")'
ojob utils/wikiOps.yaml operation=ontology.gaps wikiroot="$wiki"
```

The first answer cites Bill → INV12 → Invoice → Record → Document. The second cites
the payment prerequisite. Asking what Draft maps to returns a dispute with evidence
on both sides. A reverse lookup does not prove a reverse mapping.

## Configuration

Each switch defaults to off. Supply individual arguments to WikiOps, the console
or a manager, or give the operator process one JSON `MINIA_WIKI_INTEGRATION`
value as above. The profile only applies to its exact canonical absolute root.
Explicit switches take precedence. Wiki Studio also accepts these switches on
its command line (`ojob mini-a-wiki-studio.yaml wikiontology=true ...`). There
they apply to every registered wiki and its workers, rank after explicit
arguments and before the root-bound profile. Run links come only from the host profile.
Keep it outside Wiki content. A bad JSON profile disables the integration.

| Setting | What it enables |
| --- | --- |
| `wikiontology=true` | Read the current typed view and allow an explicit writable refresh. |
| `wikiontologyingest=true` | With ontology enabled, update changed pages after successful ingest or journal recovery. |
| `wikiontologydream=true` | With ontology enabled, update after successful writable Wiki Dream maintenance, including preserve mode. Preview and dry runs skip this pass. |
| `wikiunifiedretrieval=true` | Enable cited answers, including ordinary agent context with `usewiki=true`. Works with just passage search. |
| `usewikigraph=true` | Reuse the existing graph on relevant questions and consult evidence for grounded candidates. Graph has its own lifecycle. |
| `wikidiscoverygaps=review` | With ontology enabled, show current conflicts and gaps. Require an explicit decision before a tick can use a pending item. |
| `wikidiscoverygaps=auto` | Also allow a separately authorized tick to pick a pending item. Deferred and dismissed items stay out. |
| `runs` | Optional host JSON array of up to eight Discovery run IDs from this same Wiki and current public profile. No implicit default run. |

For a managed Wiki replace the sample JSON with a root-specific value such as

```json
{
  "root": "/data/wiki",
  "wikiontology": true,
  "wikiontologyingest": true,
  "wikiontologydream": true,
  "wikiunifiedretrieval": true,
  "wikidiscoverygaps": "review",
  "runs": ["watch"]
}
```

The integration supports local primary filesystems only. Mounted, archive, remote
and catalog roots are outside the ontology scope. Set `MINIA_DISCOVERY_PROFILE`
to a reviewed profile file separately if linking runs. Permissions, scope,
freshness, corrections and source revisions are checked on read. Only link
sources approved for the full audience of this Wiki, its trusted MCP and any
enabled agent provider. Keep owner-only data in its original isolated service.
Apply filesystem permissions to the Wiki, state, logs and backups. There is no
per-reader ACL inside Markdown. An applicability filter omits external runs.

## Ask, browse and refresh

* In [Wiki Studio](WIKI-STUDIO.md), start the server with the root-bound JSON in
  its environment. As an administrator open Pages, choose **Ask** and select
  **Inspect evidence**. In Ontology choose **Wiki-wide** or **Discovery run**.
  The latter retains historical snapshots and corrections. **Update from pages**
  refreshes the derived index on writable Wikis. Discovery → Investigations
  shows pending decisions. Studio never starts the online tick.
* In the console use `/wiki answer Is Bill a Document?` or `/wiki ontology INV12`.
  WikiMan exposes Inspect and Ontology operations. Existing agent sessions with
  both Wiki and unified retrieval enabled can use the first-step untrusted
  evidence packet. The normal agent can phrase an answer. Its configured model,
  tool permissions and approval checks still apply.
* The trusted `mcps/mcp-wiki.yaml` advertises an additional read-only
  `answer` tool when enabled. Use its advertised name with any configured prefix.
  Its input is `{"question":"Is Bill a Document?"}`. The restricted server
  provides no additional tools. No control operations are added to either server.
* JavaScript callers use `wm.answer(question)` or `wm.ontology("query", { subject: "INV12" })`.
  WikiOps uses the identical payloads via `wiki.answer`, `ontology.query`,
  `ontology.status`, `ontology.gaps`, `ontology.reconcile`, `ontology.review`,
  `ontology.investigate`, `ontology.restart` and `ontology.delete`. The last five
  require writable access and confirmation.
  Filter query edges by subject, object, predicate, domain or source. Use offset
  and limit up to 500 edges per page, then `{browse:"detail", id:edge.claim}`.
  Restart paging if the snapshot changes.

A supported answer includes typed claims and citations with page, line, revision
and passage range or a run, source and observation ID. `disputed`, `ambiguous`
and `unknown` withhold a conclusion. `excerpts` provides relevant text, which
may be unrelated to the requested fact. Check `partial` before assuming coverage.
Typed routes cover exact identifier questions about mapping, prerequisites,
failure, order, workflows and type membership. Other questions use bounded
passage retrieval with optional graph expansion. For natural-language questions,
the reader gives passage text more weight than repeated titles and headings.
It starts with at most 16 lexical hits, leaving room within the 32-candidate
ceiling for graph and structural evidence. On English indexes the reader
can look for option definitions and long tables. For individual questions it
can use one weak citation slot for a different source covering more of the
question. A short introduction can bring in its adjacent code or list as
separate evidence, with up to two extra lookups inside the existing limits.
When asking about a particular subject, include its name as written
in the page title. For single English questions the secondary search
can favor named subjects with matching prose. Without configured
synonyms it can also add up to two related documentation terms.
For recurring question phrases such as “another writer beats me to
the save,” it can favor vocabulary such as “concurrent modification.”
A phrase match in one of the two strongest supplementary passages
can contribute a fifth citation. The fresh benchmark found no
transfer gain from these phrase rules.
These hints affect passage selection only. They never establish
ontology aliases or change access rules.

For a two-part question
it normally uses up to ten lexical hits and five local searches. Each
part gets both ordinary scoring and a second pass without the length
penalty. Tighter query budgets skip that second pass for both parts.
For two independent questions, separate them with a
question mark and a space so the reader can search both in their original
wording. Each citation still identifies a single passage. Finding two
passages does not establish a relationship between them.
Explicit Lucene expressions retain
the previous selection path. No model or application calls
occur during the answer operation. The reader targets two seconds, five
citations and a 16,000-byte response. Time checks are cooperative.

## What becomes evidence

The local extractor recognizes complete identifier statements using the existing
Discovery manual grammar. Examples include `Order requires Payment`,
`Order maps to Orders`, `Order does not map to Orders`, `Check precedes Submit`
and `Check on failure Retry`. Identifiers are case-sensitive. The grammar uses
literal `is a` for membership. Prose outside that grammar stays searchable.
Headers, fenced examples, indented code, generated Discovery snapshots and
administrative index, log and AGENTS pages do not supply declarations. Pages
with hidden HTML or code containers are conservatively skipped.

The page identity scopes each local name. Two pages with the same spelling
remain distinct. Aliases, directed mappings, source-specific evidence, cycles
and counterevidence use Discovery rules. The reader checks the declaration
against its current passage before using it. It does not infer a production
table read from a shared label or an executed workflow from documentation.

The projection does no model work. Existing [graph maintenance options](WIKI-GRAPH-V2.md)
control hybrid embedding reconciliation, semantic extraction, Decision support
and provider budgets independently of this reader. A current model relationship
with unique, matching text and recognized endpoints can supply a candidate.
Neither vector similarity nor a model vote proves an assertion. The integration
adds no extraction provider or automatic background rebuild.

Each refresh handles up to 100 changed pages. Repeat while `pending` is positive.
Limits include 1,048,576 characters and 256 declarations per page, 4,096 claims
and a bounded state file. Skipped pages need simpler inputs. The local view
is stored atomically under `.mini-a-wiki-state/ontology.json` with version 1.
The view stores local rows and opaque queue decisions. Linked observations stay
in Discovery. No supported refresh writes Markdown or assigns Graph V2 IDs.

## Investigate under policy

Use the [maintenance contract](WIKI-DISCOVERY.md#session-observations-and-offline-dream)
with a public, planner-free profile, `publish=false`, `control=true`,
a linked maintenance run and an explicitly budgeted `onlineDream` mode.
An enabled queue includes candidates, conflicts, stale findings and eligible
reviewed gaps. Capturing exact approved public topic identifiers from ordinary
sessions additionally requires `MINIA_DISCOVERY_CAPTURE=true`, writable access
and the existing capture allowlist and offline review. Free-form questions
are never sent to an investigation endpoint.

Read `ontology.gaps`. Submit the returned item ID and queue revision with
`decision` set to `approved`, `deferred` or `dismissed` using `ontology.review`.
A changed revision requires a fresh review. For a separately authorized job use

```sh
ojob utils/wikiOps.yaml operation=ontology.investigate wikiroot="$wiki" wikiaccess=rw confirm=true
```

One invocation reserves one eligible item, releases the Wiki writer and runs
a bounded Discovery maintenance batch. Its topic prioritizes approved templates.
It cannot supply new arguments or guarantee that the source answers the question.
Current linked evidence is available on the next read. An investigated item
can remain unresolved. Check Discovery status before handling an uncertain
reservation. No daemon is installed. Publish Markdown only through the existing
reviewed Discovery workflow.

## Disable or recover

For an existing, readable local projection, [Studio → Wiki-wide Ontology](WIKI-STUDIO.md#ontology)
offers **Restart ontology** and **Delete ontology**. Both permanently discard
investigation decisions. Restart extracts from current indexed pages in the
usual bounded pass. Delete leaves the projection absent until a later update.
WikiOps callers must pass the `local.revision` returned by `ontology.status`
as `params.revision`. Outstanding investigation reservations block both operations.
The actions preserve Markdown, search and graph data, and linked Discovery runs.

Stop external ticks, unset the two integration and capture environment switches,
disable explicit options and restart long-lived clients. Existing Markdown,
search, graph and Discovery files need no downgrade. The optional state can
remain in place. If damaged or from a newer version, stop writers, quarantine
the file outside the Wiki with its original access restrictions, inspect
outstanding reservations and rebuild with `ontology.reconcile` in review mode.
A rebuild from scratch loses queue decisions. Keep the original for recovery.
