# Optional Wiki answers and ontology

See [Ontology Families](WIKI-FAMILIES.md) for experimental opt-in reuse across independent primary wikis.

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

The integration supports local wiki folders. Archive and remote roots are outside
the ontology scope. Mounted folders are read-only: see [Use mounted wikis](#use-mounted-wikis). Set `MINIA_DISCOVERY_PROFILE`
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
  refreshes the derived index on writable Wikis. Expand **Investigations** in
  **Discovery** to review pending decisions or run one confirmed online
  maintenance batch under the configured policy.
* In **Ontology → Wiki-wide → Ontology sources**, select wiki pages, up to eight
  Discovery runs, or both. **Preview sources** reports counts, conflicts, and
  unavailable runs. **Save sources** stores the selection in
  `.mini-a-wiki-state/ontology-sources.json` for Studio and the trusted wiki MCP.
  Until a selection is saved, the wiki uses its page ontology and any runs in
  `MINIA_WIKI_INTEGRATION`. The MCP server still needs both feature flags and
  access to the same public Discovery profile and store. For Studio-managed
  profiles, set `MINIA_DISCOVERY_DIR` on MCP to the same directory Studio uses.
  Linked runs are checked and merged on read, with their original citations.
  If neither a selection nor configured runs exist, the consolidated model,
  export and Dream review can include up to eight completed runs. Paused and
  cancelled runs do not take a slot. The ordinary query and answer paths use
  the configured selection and active imports.
  Query, answer, model and export responses report the effective scope in
  `ontologySources`. It includes whether pages were selected, runs read for
  this response, unavailable runs and imports with available evidence.
  Federated query and answer responses report that scope by wiki.
  **Update from pages** continues to maintain `ontology.json` independently.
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

### Retrieve passages by ontology name

Pass `ontologyLookup` to `wiki.answer`, the Studio ontology answer API or the
trusted wiki MCP `answer` tool. Enable both `wikiontology` and
`wikiunifiedretrieval` and reconcile the wiki first. The ordinary answer and
its citations are returned as usual. The lookup adds original source excerpts
under `ontologyLookup.citations`, with page, revision, line and character range.
Table rows include separate citations for column headers and requested owner
headings. Each range can be opened in its original page.

```json
{
  "question": "When does the client retry?",
  "ontologyLookup": {
    "name": "net.retry",
    "kind": "parameter",
    "owner": "client.call",
    "property": "default",
    "page": "Reference.md"
  }
}
```

Only `name` is required. It supports multiword commands and dotted names, with
case-insensitive matching.
`property` defaults to `definition` and also accepts `default`, `owner` or
`alias`. Use `kind`, `owner` or `page` to distinguish equal names and conflicting
defaults. For a mounts-only catalog with several enabled wikis, set `wiki` to
one mount. The lookup can report `scope_required` on large wikis. Supply an
exact page path to narrow its work. `stale` calls for reindexing and reconciliation.
`ambiguous`, `not_found`, `unavailable` and `limit` preserve the baseline answer.

The route reads the local projection and rechecks the passages against source
Markdown. It sends no model requests and contributes no typed claims.

In Studio, choose **Ask** on Pages and open **Find passages by ontology name**.
The results show original excerpts separately from the answer and its citations.

An agent receives an uncertainty summary when the initial typed question has no
cited resolution. If the session exposes the wiki utility, it can use
`operation: "answer"` with `query`, an explicit `wiki` selector and optional
`ontologyLookup`. The follow-up uses the same read permissions and feature
switches as a regular wiki answer.

In **Ontology → Consolidated model → Statement quality**, Studio separates
domain statements from document references, reports reviewed corrections and
counts documented statements whose predicates have supported question forms.
Studio also reports identities awaiting resolution, conflicting identities,
pages without domain classes or instances, extraction gaps, effective
Discovery sources and reasons candidate statements were omitted.
The model summary checks up to 32 direct questions derived from the current
snapshot and counts how many have a cited proof. This diagnostic uses no
provider or stored question history. It measures the current model scope.

### Use mounted wikis

With `wikimounts` and no `wikiroot`, answers and ontology queries read every
local mounted folder. The mounts use the `wikiontology` and `wikiunifiedretrieval`
values given at launch. Set either one on a mount to override it there.

```js
wm.answer("What does INV12 require?")                    // All mounts
wm.answer("What does INV12 require?", { wiki: "sales" }) // One mount
wm.ontology("query", { wiki: "sales", browse: "index" }) // Browse one mount
```

* Each wiki is asked separately and statements are never joined across them.
  Paths appear as `@sales/Guide.md`. Matching proofs count as one answer.
  Different proofs for the same question return `ambiguous`. Choose a `wiki`
  to see each one.
* A combined answer has a four-second budget and searches wikis named in the
  question first. `sources` lists each wiki as answered, `unavailable` or
  `omitted`. Check it before assuming complete coverage.
* Browse, detail, paging, model and export views need one `wiki`. Without it
  they return `wiki_required` and the available names.
* Refresh and curation still need `wikiroot` set to the wiki being changed.
* When `wikiroot` is set, answers and queries stay in that primary wiki unless
  the caller passes `wiki`.

The agent warns at startup when a requested switch has no usable wiki.

### Compare named wikis in an agent goal

With `wikiunifiedretrieval=true` and Retrieval V2, start a list with
`Compare repositories: Atlas setup command, Comet.io hello world. Cite paths.`
Use two to six comma-separated or semicolon-separated items on one line.
Each item starts with a source name followed by its topic. In a combined
wiki these names identify folders. With local mounts, `Comet.io` matches
`@comet-io`. Include every mount when naming the primary by elimination.
An unknown explicit `@mount` or duplicate name disables the comparison.

The agent receives up to three excerpts per source, with paths, line
numbers and a list of missing sources. The searches share a two-second
budget. The agent can follow up on missing evidence. These excerpts
do not establish relationships across ontologies. Ordinary goals and
direct `wiki.answer` calls retain their primary-wiki scope.

### Follow aliases and retrieve curated leads

Enable `wikiunifiedretrieval=true` and `wikiontology=true` and refresh the page
ontology. In Studio use **Pages → Ask → Ontology reasoning**. In WikiMan
choose **Inspect → Ask with citations**. The trusted answer MCP tool,
`wm.answer(question, { reasoning: "both" })` and WikiOps accept the same modes.

| `reasoning` | Effect when an exact question has no proof |
|---|---|
| `off` | Default. Use existing typed proof and passage search. |
| `documented` | Follow up to three unique documented aliases within one local page, then check the target relationship or type hierarchy. |
| `curated` | Use a manual relationship or alias path to locate a related passage. Keep the answer unknown. |
| `both` | Enable both paths. Preserve existing proofs, ambiguity and disputes. |

```sh
ojob utils/wikiOps.yaml operation=wiki.answer wikiroot="$wiki" wikiontology=true wikiunifiedretrieval=true \
  params='{"question":"What does Bill require?","reasoning":"both"}'
ojob utils/wikiOps.yaml operation=wiki.answer wikiroot="$wiki" wikiontology=true wikiunifiedretrieval=true \
  params='(question: "What does Bill require?", reasoning: both)'
```

For example, if the same page documents `Bill is an alias of INV12` and
`INV12 requires Payment`, the answer cites both statements. If an editor
instead adds the alias, the optional `guidance.steps` identifies the manual
step. The one-based `guidance.relatedPassage` points into `citations`. It
shows where to check the destination. A shared line mentioning both names
does not establish the manual claim. Reviewed advisor entries have the same
status as other manual entries. Pending suggestions never enter either path.

Curated lookup first checks existing excerpts. With a free citation slot it
can make one additional local retrieval of at most three passages within
250 ms and the existing answer deadline. It verifies the current source
and range and excludes retired lines. No manual leads are returned for
applicability-filtered requests. The five-citation and 16,000-byte response
limits still apply. See the [paired evaluation](WIKI-REASONING-EVALUATION.md).

## Curate relationships and aliases

With `wikiontology=true` on a writable local wiki, open **Ontology → Wiki-wide →
Edit mode** in Studio. Choose **Add relationship** or **Define alias** for an
independent entry. To connect an entry to an existing source, select a
relationship in **Evidence** and choose **Add related** or **Add alias**.
For example, enter `Bill` as the alias and `INV12` as its canonical name.
An anchored entry is visible only while its source relationship is available.
Use **Correct** to replace a relationship or **Reject** to suppress it.
Filter by **Suppressed** to find rejected relationships. **Restore** undoes a
rejection first, then lets you revert a correction to the original statement.

Each save records a time, self-reported author and reason in the relationship's
history. Treat notes as visible to wiki readers. Manual statements appear in the
explorer and graph. They cannot establish a cited answer. Correcting or rejecting
a statement withholds it from typed proofs. If a page says Launch requires
VHF, OutdatedChart and Pilot, rejecting OutdatedChart still lets Mini-A cite
VHF and Pilot. Source ambiguity, disputes and unresolved dependencies still
limit proofs.

With ontology enabled, answer excerpts omit recognized rejected or replaced
declarations on the edited page, including duplicates. Each remaining excerpt
cites a contiguous range in the original Markdown. Mini-A also checks current
grounded graph quotes when available. It cannot identify arbitrary paraphrases.
Ordinary search and the evidence inspector still show the original text.
Restoring the original statement makes it eligible again.
Updates, Dream, restart and deletion of the page projection preserve
`.mini-a-wiki-state/ontology-edits.json`. Back up this file alongside your wiki.
Edits never rewrite Markdown or a Discovery run.

WikiMan offers **Ontology → Edit relationships and aliases**. For automation,
read the current snapshot before saving. Replace `SNAPSHOT` with that value.

```sh
ojob utils/wikiOps.yaml operation=ontology.query wikiroot="$wiki" wikiontology=true params='{"browse":"index"}'
ojob utils/wikiOps.yaml operation=ontology.curate wikiroot="$wiki" wikiontology=true wikiaccess=rw confirm=true \
  params='{"snapshot":"SNAPSHOT","decision":"add","subject":"Bill","predicate":"aliasOf","object":"INV12","author":"Editor","note":"Billing glossary"}'
```

The equivalent SLON payload is
`(snapshot: SNAPSHOT, decision: add, subject: Bill, predicate: aliasOf, object: INV12, author: Editor, note: "Billing glossary")`.
Use the first index page's `predicates` list. Identifiers start with a letter
or digit and allow up to 64 ASCII letters, digits, underscores and hyphens.
For `add`, optionally supply an original edge's `claim` as `anchor`. Use the
edge's `claim` as `id` for `correct`, `reject` or `restore`. Omit subject,
predicate and object for the last two. On `revision_conflict`, reload and
review the current data. To inspect history, query with
`{"browse":"detail","id":"CLAIM"}`.

With ontology enabled, `mcps/mcp-wiki-ops.yaml` advertises `ontology_query`
and, for writable managers only, `ontology_curate`. Pass the same payload
inside `params` and set `confirm: true` alongside it only after approval.
The standard reader and restricted MCP servers have no curation tools.

### Compare and restore manual versions

In Studio open **Ontology → Edit mode → Version history**. Choose **Compare**
to see current and restored values, states and sources. Supply an author and
reason and confirm the rollback. WikiMan offers **Version history** in the
manual edit menu. The author is self-reported.

Each version represents a saved relationship or taxonomy change. A new
advisor batch is one version, so version numbers may skip. Older logs without
batch identifiers use individual event boundaries. Version 0 precedes all
manual relationships. A rollback appends a version. Compare with the
previous head to undo it. Suggestion dismissals, page contents, the source
selection and Discovery runs are independent. History is evaluated against
current permissions and evidence. Refresh the index and check source access
if affected claims are unavailable.

Use the same WikiOps options as above, with these parameter payloads in order.

| Operation | JSON | SLON |
|---|---|---|
| `ontology.query` | `{"browse":"versions","limit":10,"offset":0}` | `(browse: versions, limit: 10, offset: 0)` |
| `ontology.query` | `{"browse":"diff","version":0}` | `(browse: diff, version: 0)` |
| `ontology.curate` | `{"decision":"rollback","version":0,"snapshot":"SNAPSHOT","diffToken":"TOKEN","author":"Editor","note":"Undo import"}` | `(decision: rollback, version: 0, snapshot: SNAPSHOT, diffToken: TOKEN, author: Editor, note: "Undo import")` |

Review the changes and copy both `snapshot` and `diffToken` from the diff.
Use `wikiaccess=rw confirm=true` to apply. Stale previews fail. The first
rollback upgrades the edit log to format 2, which older readers cannot
replay. Upgrade all readers before using rollback. History shares the
existing bounded edit log and a full log rejects further changes.

### Create a taxonomy

In **Edit mode**, choose a kind under **Taxonomy** and select **Create**.
WikiMan has the same choices under **Edit relationships and aliases → Create
taxonomy entry**. Start with a class, add a subclass, then assign an instance.
Names are case sensitive. An entity and a class can share a name and remain
distinct. Declaring an existing name gives it a separate declaration history.
Correcting a declaration changes only that statement. It does not rename
references or merge entities.

Each example below is one `ontology.curate` addition. Keep the snapshot,
author and note fields from the earlier example and refresh the snapshot
after every save.

| Create | subject | predicate | object |
| --- | --- | --- | --- |
| Entity | Acme | declaredAs | entity |
| Class | Company | declaredAs | class |
| Subclass | Supplier | subClassOf | Company |
| Instance | Acme | type | Supplier |
| Predicate | supplies | declaredAs | predicate |
| Relationship | Acme | supplies | Widget |
| Subject class constraint | supplies | domainClass | Company |
| Object class constraint | supplies | rangeClass | Product |
| Maximum distinct targets per subject | supplies | maxCardinality | 1 |
| Inverse predicate | supplies | inverseOf | suppliedBy |
| Predicate characteristic | partOf | characteristic | transitive or symmetric |
| Classes that share nothing | Company | disjointWith | Product |

For example, the predicate declaration in JSON is
`{"snapshot":"SNAPSHOT","decision":"add","subject":"supplies","predicate":"declaredAs","object":"predicate","author":"Editor","note":"Purchasing vocabulary"}`.
In SLON use
`(snapshot: "SNAPSHOT", decision: add, subject: supplies, predicate: declaredAs, object: predicate, author: Editor, note: "Purchasing vocabulary")`.

Custom predicates are declared in the independent wiki source and become
available in the relationship menu. Built-in names are reserved. Change or
reject active uses before retiring a predicate. Hierarchy cycles are blocked.

Constraints are advisory and apply within one source and domain. Use **Add
constraint** on a relationship in Evidence to check its page or run. Checks
consider documented and manual statements, including inherited classes.
In this example, Acme qualifies as a Company through Supplier. Widget still
needs a Product type. Choose **Status → Constraint issues** to inspect the
affected statements. Adding `Widget type Product` clears the warning. A missing
class indicates insufficient type information. The original evidence stays
unchanged.

`inverseOf` and `characteristic` describe a predicate. They never add the inverse,
reversed or indirect relationship. Only reviewers can add them, and `disjointWith`.
An entry or subclass that falls under two classes marked `disjointWith` is flagged
as `disjoint_classes`. `ontology.export` writes these rules as OWL, so another tool
can reason with them.

The first index page lists `predicates` and `constraints`. Each affected edge
has a `violations` count. Detail returns `claim.violations` with related claim IDs
and reasons. Maximum cardinality accepts a decimal string from `"0"` through
`"999999999"` without leading zeros. Each predicate can have one active
constraint of each kind per source. Use **Correct** to change a limit.

### Review suggestions

Open **Ontology → Wiki-wide → Edit mode → Suggestions** in Studio. In WikiMan,
choose **Ontology → Edit relationships and aliases or review suggestions →
Review suggestions**. Each option shows the proposed change and its basis.
Inspect the contributing relationships and evidence before deciding.

| Finding | Proposed action |
| --- | --- |
| A subject or object lacks a class required by a constraint | Add a manual instance relationship in the same source. Confirm the type first. The rule alone does not establish membership. |
| A tentative relationship has evidence, including an existing grounded graph extraction | Adopt it as a manual assertion. The original observation stays tentative. |
| Opposing mappings, competing targets or excess targets | Review alternatives individually. Approving suppression excludes the selected relationship from typed proofs. It does not certify the other side. |

Mini-A derives suggestions on demand from the visible snapshot. It does not
call a model, start an investigation, modify a page or apply a fix during
review. For example, if Acme supplies Widget and the object class for
`supplies` is Product, the editor can propose `Widget type Product`. An
existing class inherited through a subclass already satisfies the check.

**Approve** records a manual decision with the proposal ID, reason and basis
in the relationship history. **Dismiss** hides only that proposal. Use
**Dismissed suggestions → Reopen suggestion** to return it to the queue.
Changes in the supporting statements or evidence can generate new proposals.
Decisions require a reviewer name and reason. Names are self-reported.
Use the normal rejection or restoration controls to undo an approved change.

For CLI review, use the returned suggestion `id` and `snapshot` after inspecting
the proposed action. The IDs in `basis` are claim IDs for detail queries.

```sh
ojob utils/wikiOps.yaml operation=ontology.query wikiroot="$wiki" wikiontology=true \
  params='{"browse":"suggestions","offset":0,"limit":20}'
ojob utils/wikiOps.yaml operation=ontology.curate wikiroot="$wiki" wikiontology=true wikiaccess=rw confirm=true \
  params='{"decision":"approve","snapshot":"SNAPSHOT","id":"SUGGESTION_ID","author":"Editor","note":"Checked the product catalog"}'
```

Equivalent SLON parameters are `(browse: suggestions, offset: 0, limit: 20)`
and `(decision: approve, snapshot: "SNAPSHOT", id: "SUGGESTION_ID", author: Editor, note: "Checked the product catalog")`.
Use `dismiss` for pending suggestions and `reopen` for items from
`{"browse":"dismissed"}`. The operations MCP tools use the same parameters.
Pass only the five review fields. The writer recomputes the proposal under
lock and refuses stale snapshots or substituted edits. Reload after every
decision. A partial response covers only currently accessible sources.

### Ask the model for an ontology draft

Use `ontology.advise` on a local primary wiki with a current V2 index.
Explicitly set `wikiontology=true wikiontologyadvisor=true` on the WikiOps
command. The advisor sends selected passage text, declarations in that selection
and your guidance to the main model configured through `OAF_MODEL` or
`model=`. Choose a provider authorized to receive that material. The operation
can incur model charges even though it never saves proposals, updates the
projection, edits pages or changes answers.

For example, to suggest vocabulary and relationships for two pages, use JSON

```sh
ojob utils/wikiOps.yaml operation=ontology.advise wikiroot="$wiki" \
  wikiontology=true wikiontologyadvisor=true \
  params='{"pages":["Guide.md","Ships.md"],"guidance":"Focus on maritime terminology","limit":8}'
```

The same request in SLON

```sh
ojob utils/wikiOps.yaml operation=ontology.advise wikiroot="$wiki" \
  wikiontology=true wikiontologyadvisor=true \
  params="(pages: ['Guide.md' | 'Ships.md'], guidance: Focus on maritime terminology, limit: 8)"
```

- `pages` takes 1–12 distinct, exact, indexed page paths. An unavailable
  selection fails before inference. Omit it to sample the first 12 eligible
  pages sorted by path. Linked Discovery runs and mounts are excluded.
- By default the advisor samples up to two passages per page, 1,200 UTF-16 units each,
  with at most 24 excerpts. `partial` flags truncated coverage. Narrow the
  page selection to focus the request. Guidance is limited to 500 characters.
- `limit` defaults to 12 proposals and accepts 1–24. Only dry runs are
  supported. Each isolated model request has a 60-second deadline and an
  output cap of 4,096 tokens or the provider's lower configured limit.
  The provider must report usage. Responses above 16,384 reported input
  tokens are rejected after inference. Results include input and output token
  counts and `costMicros` in millionths of a US dollar when pricing is known.

Each candidate has a `value` triple, rationale and exact quoted evidence with
page, revision, passage, line and character offsets. `declaredAs` proposes a
class, entity or predicate. Relationships can use built-in predicates and approved or proposed custom predicates.
The validator checks quoted names, duplicates, conflicting declarations,
opposing mappings and subclass cycles. A quote verifies that the names occur.
A reviewer still needs to judge whether the relationship follows from the text.

Inspect `rejected` for zero-based proposal indexes and reasons. If the sample
changes during inference, `advisor_stale` discards the response. Refresh the
index if needed and run again. The advisor snapshot identifies this draft only.
The standalone WikiOps command is a preview. Use Studio or WikiMan to
generate and review a draft interactively.

### Review advisor proposals

Set `OAF_MODEL` on the host. Enable the advisor explicitly at launch.
Studio administrators can use **Ontology → Edit mode → Suggest ontology**
on writable wikis.

```sh
ojob mini-a-wiki-studio.yaml wikiontology=true wikiontologyadvisor=true
```

For WikiMan, choose **Ontology → Suggest ontology**. Read-only mode allows
inspection. To save decisions launch with write access.

```sh
mini-a wikiman=true wikiroot="$wiki" wikiaccess=rw wikiontology=true wikiontologyadvisor=true
```

1. Enter indexed paths separated by commas or leave the selection blank to
   sample up to 12 pages. Add optional guidance and choose the proposal limit.
2. Confirm sending the sample to the main model. Review the usage, rationale
   and exact source quotes. The selected proposal can be edited before approval.
3. Enter a reviewer name and reason, then confirm **Approve** or **Dismiss**.
   Approval saves an independent manual entry with its proposal ID and evidence
   hashes in history. Dismissal leaves the source relationships unchanged.
   Neither action calls the model or establishes documentary proof.

Interactive review drafts are temporary. Studio keeps one active draft per wiki,
so another generation replaces it. WikiMan keeps the draft for the current
menu visit. Drafts expire after 15 minutes. A competing edit or changed
sample requires regeneration. Previously approved and dismissed proposals
are filtered on subsequent runs with the same evidence. Changed evidence
can cause a proposal to appear again. To add a dismissed entry directly,
use the manual editor.

### Consolidate a whole wiki

Choose **Whole wiki** in Studio or enter `*` at WikiMan’s page prompt.
This sends **all eligible indexed passages** from the local primary wiki
to the configured provider. It can cost more than a sample. The default
scope remains a single sampled request. To preview a full run from WikiOps
use either JSON or SLON.

```sh
ojob utils/wikiOps.yaml operation=ontology.advise wikiroot="$wiki" \
  wikiontology=true wikiontologyadvisor=true \
  params='{"scope":"wiki","maxCalls":8,"limit":20}'

ojob utils/wikiOps.yaml operation=ontology.advise wikiroot="$wiki" \
  wikiontology=true wikiontologyadvisor=true \
  params='(scope: wiki, maxCalls: 8, limit: 20)'
```

Whole-wiki mode excludes mounts, linked Discovery runs and pages outside
the active ontology scope. It cannot be combined with `pages`. Long passages
are split into consecutive excerpts of up to 1,200 UTF-16 units. Each call
processes up to 24 excerpts. For multiple batches, reserve one additional
call to compare up to 48 distinct candidates using verified quotes. The
advisor interleaves batches, merges identical triples and preserves distinct
citations. It gives proposed cross-page connections priority in the final
list and places their prerequisites first. Review any inferred links for
homonyms and misleading similarities.

`maxCalls` defaults to 8 and accepts 1–32. If the run cannot fit, it returns
`advisor_call_limit` before sending any text. Raise the limit or select
specific pages. The advisor rechecks evidence and access between calls.
Usage totals include consolidation. `merged` counts duplicate proposals,
and `omitted` counts candidates beyond the final `limit`.

### Preview and approve a batch

**Preview graph** in Studio shows the selected proposal alongside its
neighbours. Dashed links are proposals. Select a node to explore or a
proposed edge to inspect its evidence. WikiMan shows numbered, directed
relationships and their prerequisites.

Choose **Approve multiple entries**, then select proposals or enter their
numbers in WikiMan. Selecting a relationship includes any required class,
entity or predicate declarations in the draft. Check the full selection,
supply a reviewer and reason, then confirm. Batch approval uses the original
proposal values. Save individual amendments separately. If a prerequisite
was dismissed or renamed, regenerate the draft before approving dependents.

The server checks the current draft and validates every entry in dependency
order under one writer lock. It publishes the entire batch in one atomic
edit-log update. A missing dependency, duplicate ID, conflict or stale
snapshot leaves the log unchanged. Every approved entry is manual and has
its own history. Preview and approval make no additional model calls.

### Resume incremental ontology analysis

In Studio choose **Ontology → Edit mode → Suggest ontology → Incremental
update**. In WikiMan choose **Ontology → Update advisor cache**. Both
require the same explicit advisor opt-in as a temporary draft and a writable
local primary wiki. The first update can send all eligible indexed pages
to the main model across multiple runs. Subsequent updates send uncached
page batches and any changed cross-page consolidation evidence.

Run either of these equivalent JSON and SLON commands again to resume.

```sh
ojob utils/wikiOps.yaml operation=ontology.incremental wikiroot="$wiki" \
  wikiaccess=rw confirm=true wikiontology=true wikiontologyadvisor=true \
  params='{"maxCalls":4,"maxTokens":32768,"maxSeconds":120}'

ojob utils/wikiOps.yaml operation=ontology.incremental wikiroot="$wiki" \
  wikiaccess=rw confirm=true wikiontology=true wikiontologyadvisor=true \
  params='(maxCalls: 4, maxTokens: 32768, maxSeconds: 120)'
```

| Per-run budget | Default | Range | Dream argument |
| --- | ---: | ---: | --- |
| `maxCalls` including consolidation | 4 | 1–32 | `wikiontologyadvisorcalls` |
| `maxTokens` for input plus output | 32,768 | 1–655,360 | `wikiontologyadvisorbudget` |
| `maxSeconds` for model work | 120 | 1–1,800 | `wikiontologyadvisorseconds` |

The advisor reserves room for the prompt and a bounded completion before
each request and checks provider-reported usage afterwards. Provider
charges can still apply on failed or over-budget responses. Each request
also has a 60-second timeout. Index validation and local processing can
extend elapsed time. The current whole-wiki inventory supports up to 744
excerpts. Incremental mode uses one page per batch, splitting long pages
after 24 excerpts. Review shows up to 24 proposals at a time.

Check `cacheHits`, `modelCalls`, `remaining` and `stopReason`. When the
budget runs out, completed batches remain available. Rerun to process
outstanding batches and then consolidate. If no request fits, raise the
token budget. Unchanged batches consume no model tokens.

**Review cached proposals** in Studio or WikiMan opens a fresh 15-minute
review draft. The following CLI command inspects candidates without
calling the model or writing to the cache.

```sh
ojob utils/wikiOps.yaml operation=ontology.pending wikiroot="$wiki" \
  wikiontology=true wikiontologyadvisor=true
```

Use the same model configuration as the update. Cache identity covers
the wiki, provider configuration, page identity and revision, selected
text and prompt. Evidence is rebuilt from current authorized passages.
Changed or unavailable pages cannot supply stale citations. The local
`.mini-a-wiki-state/ontology-advisor.json` file holds candidate identifiers,
rationales, offsets and hashes. Treat it as sensitive wiki data. It is
bounded to 8 MiB. A completed update prunes obsolete cache entries.
Only explicit review can add manual ontology entries.

### Opt in to advisor updates during Dream

The advisor is off by default. To run it after successful writable Dream
maintenance and a complete ontology refresh, supply both advisor switches
alongside the ontology switches. This example preserves source pages.

```sh
ojob utils/wikiOps.yaml operation=dream.apply wikiroot="$wiki" \
  wikiaccess=rw confirm=true dreamwikipolicy=preserve dreamwikillm=true \
  wikiontology=true wikiontologydream=true wikiontologyadvisor=true \
  wikiontologyadvisordream=true wikiontologyadvisorcalls=4 \
  wikiontologyadvisorbudget=32768 wikiontologyadvisorseconds=120
```

Plans, dry runs, read-only targets and `dreamwikillm=false` skip the
advisor. Dream reports usage, pending work and any advisor error separately
from maintenance. It never approves a candidate. Review the cached
proposals afterwards with the same model configuration.

### Evaluate curation

Run `python3 -B tests/wikiCurationBenchmark.py` from the checkout root for a
local paired comparison. The [curation evaluation](WIKI-CURATION-EVALUATION.md)
reports proof precision and recall, abstentions, obsolete text in fallback
excerpts, latency and estimated context tokens across 16 configurations.

The [advisor evaluation](WIKI-ADVISOR-EVALUATION.md) compares automatic
extraction and manual suppression with pending and reviewed LLM suggestions.
It includes offline regression checks and an opt-in local model benchmark.

### Verify the wiki-wide ontology

The [held-out passage benchmark](WIKI-ONTOLOGY-RETRIEVAL-BENCHMARK.md)
compares lexical, graph-assisted, unified and ontology-assisted retrieval.

Run these checks from the checkout root with the default lexical settings.
They use disposable wikis. The final test needs Python's RDFLib and a local
loopback listener for its Discovery fixture.

```sh
python3 -B tests/wikiEntityResolution.py
python3 -B tests/wikiOntologyAgent.py
python3 -B tests/wikiOntologyNative.py
oaf -f tests/wikiOntologyVisibility.js
oaf -f tests/wikiOntologyCoverage.js
oaf -f tests/wikiOntologyStorage.js
oaf -f tests/wikiOntologyPassages.js
oaf -f tests/wikiOntologyModel.js
oaf -f tests/wikiOntologyQuality.js
oaf -f tests/wikiOntologyDream.js
oaf -f tests/wikiOntologyAdvisorResume.js
python3 -B tests/wikiOntologyModelRuns.py
```

## What becomes evidence

The local extractor recognizes complete identifier statements using the existing
Discovery manual grammar. Examples include `Order requires Payment`,
`Order maps to Orders`, `Order does not map to Orders`, `Check precedes Submit`
and `Check on failure Retry`. Identifiers are case-sensitive. The grammar uses
literal `is a` for membership. Prose outside that grammar stays searchable.
Headers, fenced examples, indented code, generated Discovery snapshots and
administrative index, log and AGENTS pages do not supply declarations. Pages
with hidden HTML or code containers are conservatively skipped. The same
visibility check applies to structural facts, current-wiki Discovery, advising
and answer excerpts. Existing page and structural caches need a refresh after
the extractor upgrade. Refresh any older Discovery run that cites a hidden page.

### Matching entities across pages

Wiki-wide browsing groups exact, case-sensitive entity names across indexed
pages. For example, `App requires Postgres` and `Postgres is a Database` on
different pages share one Postgres node. Automatic matching requires one
explicit type shared by every page that uses the name as a subject. Pages
that only refer to the entity can join that definition. Missing sources,
disputes, opposite mappings and conflicting types prevent automatic matching.
Classes, aliases, independent manual entries and external Discovery sources keep
their own identities. A native Discovery observation backed by a verified passage
in the current wiki uses that page's identity even when only the run is selected.
Reacquiring a statement from the same revision and span preserves one citation.
Inspect `claim.discovery` in the wiki-wide detail response for the run, source,
original claim and evidence IDs. Run history and import records retain those IDs.
A page rejection or correction follows that assertion through linked and imported
copies. Equal statements on other pages can be reviewed independently. A merged
endpoint carries its original `localId` and `source` alongside the shared `id`.

Select an entity in **Ontology → Wiki-wide → Evidence** to see matching pages.
In **Edit mode**, use **Merge entities**, **Keep separate** or **Use automatic
matching**. WikiMan offers **Resolve entities** in the manual edit menu.
Each decision covers the exact set of pages shown and can be reversed in
version history. Review again when the set changes. No rebuild is needed.

For automation, query `ontology.query` with `{"browse":"identities"}` or
`(browse: identities)`. Use the group ID and snapshot in `ontology.curate`.
Choose `merge`, `separate` or `auto`.

```json
{"decision":"separate","id":"GROUP","snapshot":"SNAPSHOT","author":"Editor","note":"Different services"}
```

```slon
(decision: separate, id: GROUP, snapshot: SNAPSHOT, author: Editor, note: "Different services")
```

Identical direct statements can corroborate an answer across pages when the
subject and any entity target match automatically. A shared spelling or a
manual merge cannot establish a proof. Aliases, directed mappings,
source-specific evidence, cycles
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

## Merge a Discovery snapshot

[Studio’s merge workflow](WIKI-STUDIO.md#merge-discovery-objects) is also
available through WikiOps. Use a public Discovery profile and a writable wiki
with ontology enabled. Read operations accept these parameters.

| Operation | Parameters |
| --- | --- |
| `ontology.mergeCandidates` | `runId`, optional `asOf` completion timestamp |
| `ontology.mergePreview` | Same source, returned `snapshot`, and `all:true` or `selected` claim IDs and/or `entities` endpoint IDs |
| `ontology.mergeHistory` | Empty object |

Preview also accepts `tentative:true`, `disputed` (claim IDs explicitly
accepted as disputed) and `mappings` (pairs of `from` and `to` entity IDs).
Use the original preview parameters plus the returned `token` for
`ontology.mergeApply` when `ready` is true. For `ontology.mergeUndo` pass the
batch `id` and the current history `revision`. Both mutations require
`confirm=true`. Refresh and review again after a revision conflict.

The atomic audit log in `.mini-a-wiki-state/ontology-merges.json` is limited
to 8 MiB. It retains public assertions, evidence identifiers and provenance,
including undone batches. Back it up alongside manual edits. Restarting or
deleting the page projection leaves the log intact.

## Investigate under policy

Use the [maintenance contract](WIKI-DISCOVERY.md#session-observations-and-offline-dream)
with a public, planner-free profile, `publish=false`, `control=true`,
a linked maintenance run and an explicitly budgeted `onlineDream` mode.
An enabled queue includes candidates, conflicts, stale findings and eligible
reviewed gaps. Capturing exact approved public topic identifiers from ordinary
sessions additionally requires `MINIA_DISCOVERY_CAPTURE=true`, writable access
and the existing capture allowlist and offline review. Free-form questions
are never sent to an investigation endpoint.

In Studio, open **Discovery → Investigations**. In review mode, approve an
item, then choose **Run online maintenance** and confirm. Studio refreshes the
queue after the batch. Browser-forwarded MCP credentials are outside the
maintenance grant.

From WikiOps, read `ontology.gaps`. Submit the returned item ID and queue revision
with `decision` set to `approved`, `deferred` or `dismissed` using `ontology.review`.
A changed revision requires a fresh review. For a separately authorized job use

```sh
ojob utils/wikiOps.yaml operation=ontology.investigate wikiroot="$wiki" wikiaccess=rw confirm=true
```

For a particular Discovery finding, use [Review findings](WIKI-DISCOVERY.md#review-findings-after-a-run)
in Studio or WikiMan. For automation, read `ontology.gaps` with `runId`, approve
in review mode, then **read the queue again**. Pass the original `runId`, the
item's `id` and the fresh queue `revision` together to `ontology.investigate`
with confirmation. An outdated revision, unrelated run or ineligible item
cannot dispatch another item. Omitting both identifiers retains the general
maintenance behavior. No reviewer notes or identities become tool arguments.

The targeted form prioritizes the selected evidence's authorized source
templates within the maintenance inventory. If none are available, it reports
`target_unavailable` and preserves the queue decision. Inventory checks can
still contact approved sources. The `followUp` receipt names the maintenance
run and distinguishes its resulting evidence state from an unobserved claim,
a refused batch or an uncertain outcome. A targeted batch limits reads to the
original templates and documentary checks for the same source and predicate.
Normal coverage checks still account for unexamined work.

One invocation reserves one eligible item, releases the Wiki writer and runs
a bounded Discovery maintenance batch. Its topic prioritizes approved templates.
It cannot supply new arguments or guarantee that the source answers the question.
Current linked evidence is available on the next read. An investigated item
can remain unresolved. Check Discovery status before handling an uncertain
reservation. No daemon is installed. Publish Markdown only through the existing
reviewed Discovery workflow.

## Disable or recover

For an existing, readable local projection, open [Studio → Wiki-wide Ontology](WIKI-STUDIO.md#ontology)
and expand **Restart or delete**. Both **Restart ontology** and **Delete ontology** permanently discard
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
