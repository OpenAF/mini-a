# Wiki Discovery preview

See [Wiki integration](WIKI-INTEGRATION.md) for linking approved runs to the
primary Wiki, answering questions and reviewing gaps in Studio.

Discovery can investigate the current wiki and named MCP connections, propose
an ontology and show the evidence for each relationship. Autonomous exploration
is opt-in. Existing profiles keep their original collection rules, including
reviewed templates, local documents and Markdown snapshots.

For the original runtime comparison, isolated replay and known baseline
failures, see the [phase 0 baseline](WIKI-DISCOVERY-BASELINE.md).

## Autonomous exploration

1. Open **Discovery → Configure** in Studio, **Discovery → Manage profile** in
   WikiMan, or `/wiki discovery configure` in the local console. See
   [startup and storage](#configure-discovery-interactively) below.
2. Select public wiki pages or folders, staged files and MCP connections. Remove
   **Current wiki** for an external-only investigation. In Studio choose
   **Existing MCP connection → Inspect tools**. In WikiMan use **Sources →
   Add source → Existing MCP connection**. Inspect the description and input
   schema and select individual reads. Repeat for other servers.
3. Authorize sharing with the displayed model, review the limits and save.
   For a wiki-only run use **Autonomous exploration** in Studio or the general
   profile settings in WikiMan. Leave sharing disabled and select **Discover
   topics and Graph V2 concepts** for local extraction without model calls.
4. Preview sources and start a run. Studio supplies a fresh ID for **New run**
   and prepares the first draft automatically. Leave the goal blank for broad
   discovery or ask a question such as “Which habitats occur in both catalogs
   and our field notes?” Review coverage, gaps, tentative matches and citations
   in **Findings** and **Ontology**. A completed run can have incomplete coverage.

### Host setup and trust

Use an indexed filesystem wiki with write access and a private managed directory.
For a profile shared across processes, supply the same named `mcp=` definitions
with explicit Discovery grants to every process that uses the profile.
The application reuses Mini-A's MCP client, credentials, transport, tool
filters and cleanup. The browser cannot supply a connection command, URL or
credentials. For read-only exploration, verify the account is read-only.
For all tools, independently verify public release, bounded work and zero charge. A tool
annotation alone cannot grant access. Mini-A cannot attest the server's actual
side effects. Use dedicated accounts and server-side limits.

#### Configure a connection in Studio

Studio also accepts a connection without an ID or a Discovery grant, for example
`mcp='[(type: remote, url: "http://localhost:9999/mcp")]'`. Studio generates
an ID when the supplied ID is missing or invalid. Without a launch grant, each
wiki starts with `reads: []` and all four safeguards set to `false`.

1. In **Discovery → Configure → Add source**, choose **MCP ·** followed by
   the connection name and click **Add**. This opens the same picker as
   **Autonomous exploration → Existing MCP connection**. You can inspect
   schemas before setting up a model. **Template catalog** entries come from
   `MINIA_DISCOVERY_CONNECTIONS` and use the separate template workflow.
   Remove any unavailable catalog ID before saving a launch connection.
2. Open **Discovery defaults → Review tools** to list schemas without calling
   tools. Select the reviewed reads and check only the safeguards you verified.
3. **Save defaults** applies immediately to this wiki. Studio stores the choices
   privately under `studiohome`, bound to the wiki root and connection definition.
   Changing the connection definition requires a new review. **Reset defaults**
   clears all permissions and safeguards. Explicit `discovery` maps in `mcp=` remain
   host-controlled.
4. Use **Inspect tools** to select reads for the profile. Choose a model, authorize
   sharing and **Save and activate**. After changing defaults, select tools again
   and save the profile. Profile rollback does not roll back Studio defaults.

#### Authorize automatic writes in Studio

Write access starts disabled. Under **Discovery defaults → Review tools**,
select **Allow automatic writes** for each intended tool. This clears the
read-only account declaration. Keep the public release, server limits and
zero-charge checks enabled. **Save defaults** asks you to confirm the tool
names. Under **Inspect tools**, choose the entries marked **automatic write**,
authorize sharing and **Save and activate**. Preview lists the write permissions
without calling the tools.

A model can now generate arguments and change or delete data **without a
per-call prompt**. Restrict the account and server permissions to the intended
operations. For example, `do-dml-statement` on `mcp-db` requires `rw=true`
on that server and a database account with the necessary permissions. SQL
tools can accept arbitrary statements within those permissions. For schema
inspection alone, prefer the DB server's scoped `metadataonly=true` mode.

Use a specific goal for a write. Blank goals and background maintenance skip
every tool marked **automatic write**, even if it can also read. Preview shows
these exclusions. If no eligible pages or read tools remain, starting without
a goal returns `goal_required` without creating a run. Enter a goal and preview
again, or keep a verified read tool in read mode for broad discovery.

Each selected write tool gets one attempt per run generation, with one exception
for tools that need generated arguments to read data. Discovery can call such a
tool repeatedly with distinct inputs when the approved schema includes
`readOnlyHint: true`, with no conflicting destructive or idempotence hints.
The same connection, tool grant, schema and budget checks apply to every call.
Including “read-only” in the goal excludes other write tools. Server hints
cannot enforce read-only access. Use restricted credentials on the server.

##### Cover every listed item

One query tool can answer many different questions, so a single successful read
does not mean that a source was explored. When such a tool returns a list that
the goal asks for, Discovery records each name as unread. An item counts as read
when a later call names it in its arguments or returns content about it. The
model is asked to read the unread items in batches, and a request to finish
early is refused up to twice in a row. Half of the calls and tokens stay free to
review the evidence.

A list is recognized from a field that names each record once and shares a word
with the goal or its search plan, such as `table_name` for “list all tables”.
The model can also name the field. Name the schema, folder or other container in
the goal when you know it. Up to 2,048 items per list are tracked.

The run shows, for example, “40 of 293 listed items read”, with some of the
unread names. If items remain, the run is marked incomplete with
`unread_items`. A run has at most 64 calls and 300 seconds, so split a large
list over several runs with narrower goals. Coverage shows what was read. It
does not show that every relationship was found.

A new run or refresh can repeat a change. Check the external system after
an uncertain result before starting again. To revoke access, uncheck the tool
and save defaults, or use **Reset defaults**, then update the profile.

#### Configure a connection at launch

For example, the following JSON and SLON show the same launch definition.
Substitute an existing server and the names of its reviewed read operations.
Connection IDs must be unique, start with a letter or digit and use at most
64 letters, digits, underscores or hyphens. Optional `roots` restrict the grant
to canonical wiki paths. Keep secrets in the existing credential configuration.

```sh
mcp='[{"id":"reef","type":"remote","url":"http://127.0.0.1:8123/mcp","discovery":{"reads":["collections","inspect"],"readOnly":true,"publicRelease":true,"enforcedLimits":true,"zeroCost":true,"roots":["/data/wikis/main"]}}]'
# Equivalent SLON
mcp='[(id: reef, type: remote, url: "http://127.0.0.1:8123/mcp", discovery: (reads: ["collections"|"inspect"], readOnly: true, publicRelease: true, enforcedLimits: true, zeroCost: true, roots: ["/data/wikis/main"]))]'
```

### Decide what a goal looks for

A goal alone only ranks the evidence. A **search plan** also says which types of
things and which directed relations to extract. It works for any subject, for
example `service dependsOn service` or `person reportsTo person`.

| `focus` | Effect |
|---|---|
| omitted | No plan. Runs started through the API behave as before. |
| `"auto"` | The first model call turns the goal into a plan. It receives only the goal. It needs a budget of at least three calls. |
| an object | Uses your `entities`, `relations` and `cues`. No planning call. |
| `"none"` | No plan, also on a refresh of a run that had one. |

Studio and `wikiman=true` ask when you enter a goal and offer `auto` first. In
Studio, **Plan now** shows the plan so that you can edit it before the run. The
CLI uses `discoveryfocus`:

```bash
ojob utils/wikiDiscover.yaml wikiroot=/data/wiki wikiaccess=rw \
  discoverygoal="Trace service dependencies" \
  discoveryfocus="service dependsOn service, service ownedBy team"
```

With a plan, a run:

- Reads passages with the cue words first, counting titles and headings.
- Lets the model read lists and tables, and sends the page title and nearest
  heading with each excerpt. A name found there is cited at that line.
- Passes the names and links found so far to the next batch, so later findings
  use the same spelling. Only names already visible in that batch are sent.
- Rejects other relations from ordinary wiki pages and MCP records as
  `off_focus`. Classification (`type`, `subClassOf`) and other names
  (`aliasOf`) are always accepted. RFC and OpenAPI pages keep their own readers.
- Reads the remaining records of a listed MCP collection by itself, up to 32
  and at most half of the calls left.
- Gives a full name of two or more words one entry per run and type, across
  pages. Two different things with the same name and type are joined, so check
  common names.
- Hides page topics in the run's ontology. **Show page topics** or
  `topics: true` in the query brings them back.

The status reports links found per relation as `focusCoverage`. These count
candidates and do not measure what was missed. If planning fails, the run
continues without a plan and reports `focusError`.

#### Paths, checks and refreshes

After the first review, a run with a plan explores separate paths. Each path is
one model call with its own short task and excerpts, and no tools:

1. **Classes** reads for kinds, broader kinds and other names.
2. **Scout** compares the plan with an outline of the wiki and can add up to
   three relations that the goal needs.
3. **Explore** follows gaps that Mini-A finds without a model. Examples are a
   planned relation without links, a name without its relation, and a page that
   gave no planned link. There are at most two rounds of six paths.
4. **Check** shows findings next to the text that they cite. A doubted finding
   gets a second look across all excerpts that hold both names, and needs a
   literal quote to stay. A link stated the other way is turned around and
   checked again.

Findings that fail the check are listed under `study.setAside` with a reason.
Accepted findings are still candidates, never documented facts. Set
`concurrency` from 2 to 4 to run paths side by side with the same workers that
read sources. Every path counts as a call.

Plan for 8 to 25 calls for a small wiki, and more with MCP records. If the calls
end first, the run reports `study.callLimit`. `study.cut` counts answers that did
not fit `outputTokens`, even after splitting the work. Use 2048 or more for
thorough runs. Models that reason before answering can need 4096 to 8192.

Names and classes that the wiki, an import or a manual entry already holds are
offered to the model when an excerpt uses them, so new findings join them.
`fit` counts the known and new names, and lists the new classes.

A refresh adds to the run. A finding stays while its page or record is unchanged,
even if the model does not repeat it. Editing a page removes only what cited that
page. A finished run stays in the ontology when you later change limits or add a
source. It is hidden if a source it used is removed, narrowed or changed. Resume
and other operator actions still need the original policy.

To measure this with your model on five small synthetic wikis, run
`python3 tests/wikiDiscoveryDomains.py`. It sends these pages to the model. Use
`--role`, `--calls`, `--output` and `--width` to compare settings.
`tests/wikiDiscoveryPaths.py` checks the behavior without a provider.

### Assess the need for a starting ontology

`discovery.assess` compares the goal with what the wiki already states. It reads
up to 400 approved pages for up to 10 seconds, and calls no model or MCP tool.
Studio offers it as **Assess starting point**. A run with a plan stores the same
result as `readiness` before its first model call.

```bash
ojob utils/wikiDiscover.yaml wikiroot=/data/wiki discoveryoperation=assess \
  discoverygoal="Trace service dependencies" discoveryfocus="service dependsOn service"
```

| Part | Weight | Known when |
|---|---|---|
| `relations` | 40 | At least three links state the relation under the same name. Needs a plan. |
| `names` | 40 | A proper name found on two or more pages is an entry. Needs three such names. |
| `connections` | 20 | An entry is linked to another entry. |

The score is the weighted share that is missing, from 0 to 100. From 60 a
starting ontology is `recommended`, from 30 `helpful`, below that `not_needed`.
The weights and limits are a rule of thumb, so read the parts with the score.
`unexplained` lists recurring names without an entry.

The score never blocks a run. When a starting ontology is recommended, either
let the run build one from the wiki, or import a reviewed one first (see
[WIKI.md](WIKI.md)). With `wikiontology=true` the assessment also counts existing
entries and imports. Names from that ontology only rank passages and are not
sent to the model.

The run saves its findings after every batch, so its own ontology grows while it
works. Finished runs join the wiki's ontology as candidates, either
automatically or when listed in `wikiontologyruns`. A new name can enter this
way because the plan states its type.

### Select a model and set limits

`utils/wikiDiscover.yaml`, `utils/wikiDiscovery.yaml` and `utils/wikiOps.yaml`
load the libraries in `OAF_MINI_A_LIBS` before running, as Studio and
`mini-a wikiman=true` do. Set `libs=` to use a different list. Loading messages
go to stderr. The worker, maintenance and MCP jobs do not load these libraries.
Libraries do not extend the supported model providers listed below.

Start Studio or WikiMan with the same `OAF_MODEL` and optional `OAF_LC_MODEL`
that you use for Mini-A. Existing JSON, SLON and model bucket aliases work.
You can use a remote or paid provider. No separate Discovery gateway is required.

```sh
export MINIA_DISCOVERY_DIR=/data/operator/discovery
ojob mini-a-wiki-studio.yaml studioallowroots='["/data/wikis"]' mcp="$mcp"
```

Open **Exploration model** in Studio or **General → Use autonomous exploration**
in WikiMan. The low-cost role appears first if available. Choose the recipient
and explicitly authorize sharing. Selecting another model requires fresh
consent. Discovery never switches model roles or retries through a different
provider after a failure. The optional `MINIA_DISCOVERY_WIKI_MODEL` loopback
gateway remains available for existing profiles and legacy prose extraction.

The model can receive the goal, selected excerpts and page paths, authorized
tool descriptions, schemas, results and hypotheses. Only share public data
that the selected provider may process. Connection credentials stay with the
host. The private checkpoint retains excerpts and pending arguments. A changed
role, endpoint, configuration or price requires renewed consent. Private
sources, automatic Markdown publication and mixing legacy templates with this
mode remain disabled. The `zeroCost` field on a Discovery MCP grant applies to
the **tool**, independently of model pricing.

The native client uses OpenAF's metered prompts and sends provider-specific
output limits. Supported paths include OpenAI-compatible endpoints, Ollama,
Gemini, Anthropic, text models on Bedrock and GitHub Copilot. Other provider types
are listed as `unsupported_model`. `invalid_model` means that the definition has no
usable model name or endpoint.

For Bedrock set `options.model`. The region defaults to `us-east-1`, as in the
AWS oPack. Discovery sends the output limit in the field used by the model
family. Application inference profile ARNs hide the family and also need
`options.api` set to `converse`. Without token usage a call stops with
`model_usage_required`. This affects Llama and Titan in the AWS oPack's default mode,
so set `options.api` to `converse` for them too.

For `ghcopilot` set `options.model`. Copilot has **no request output limit**.
Discovery can only refuse an oversized reply after it is generated, so prices
are ignored and a USD cap cannot be set. Each call runs a separate Copilot
process in an empty directory without its tools or skills. Copilot adds its own
instructions, which count as input. If calls stop with `model_usage_exceeded`,
raise the input token limit per call. Network policies are checked against
`https://api.githubcopilot.com`, or `options.cliUrl` when set. A missing,
inconsistent or excessive usage report stops further dispatch. Use host
network policies to restrict permitted destinations.

Set **Run token limit** and, when pricing is available, **Run cost limit in USD**
in Studio or **Execution** in WikiMan. Each model call reserves its full input
and output allowance before sending data, even if a response later fails.
Native defaults are 8,192 input and 1,024 output tokens per call. The run is
bounded by the profile's call count, time and optional lower token ceiling.
For example, a limit of 32,768 tokens allows only three calls of 9,216 tokens,
whatever the call count. Studio shows the resulting number of model calls.
A stricter provider output limit still applies. Estimates use reported usage.

To enforce a dollar limit, supply the operator's rates in USD per million
tokens using a `pricing` object on the host's model definition, or the Mini-A
Eval `pricing=` map keyed by `type/model`. For example, these **illustrative**
rates can be passed as a launch argument in JSON or SLON.

```sh
pricing='{"openai/example":{"input_per_million":2,"output_per_million":4}}'
# Equivalent SLON
pricing='("openai/example": (input_per_million: 2, output_per_million: 4))'
```

Pass `pricing="$pricing"` to each process using the profile. A USD cap
without valid prices is rejected. Without prices, cost is unknown and the
call, token and time limits still apply. Reservations use the supplied rates,
rounded up per call to the nearest microdollar. They cannot guarantee an
external invoice or account for fees outside those rates. Use provider-side
spend limits for billing enforcement.

In read-only exploration the model selects a read, browses saved results or
finishes with proposed claims. For a multi-excerpt MCP result, Discovery sends
the stored range, truncation flag and next unread excerpt ID. The model can
page by ID or search the current result for literal text. A repeated successful
read with unseen excerpts advances to the next saved page without calling the
MCP again. Failed calls and mutations do not qualify. Only excerpts visible in
the current model turn can support a new model claim.

For a single source offering independent parameterless reads, the model can
return `{"reads":[1,0]}` using the tool IDs offered in that turn. A plan selects
up to four distinct reads and reserves a step for interpretation. A fresh
read-only inventory asks for a plan without competing single-call examples.
A complete map of offered tool names to booleans is also accepted when all
names are unique and unambiguous. Only checked tools enter the plan. Each call
still consumes its own step and requires an unchanged grant and live schema.
A failed read cancels the rest of the plan. Writes and argument-bearing tools
use the single-call path.

A reviewed read can declare `annotations["mini-a/predicate"]` with an identifier
such as `references`. Discovery checks the pinned tool digest and accepts compact
JSON of the form `{"rows":[{"subject":"Child","object":"Parent"}]}` for local
candidate extraction. Each pair must fit in one saved excerpt. The annotation
grants no access. The scoped database MCP advertises table types, column
membership, table references and column references this way. Review the
new tool digests before using a profile pinned to older descriptors.

Wiki reconciliation also looks for short affirmative English definitions and
direct relations in prose. For example, “A Finch is a songbird that eats seeds.”
suggests `Finch type songbird`. The suggestion retains its page revision,
passage, line and exact offsets. Run `ontology.reconcile` until pending work
reaches zero to refresh older projections. The first reconciliation after the
upgrade rescans pages with older prose projections. Short multiword names,
simple Markdown link labels and emphasis can supply a subject or object.
The parser preserves offsets in the original text and ignores link targets.
Multiword terms receive page-scoped identifiers. Identical spellings across
pages require resolution before treating them as one entity. The existing declaration
grammar still controls documented statements. Prose suggestions and MCP
pairs remain candidates and require review. The parser is conservative around
markup, examples, hidden text and multiword names.

Explicit ontology index and identity browsing use a five-second cooperative
deadline to revalidate the inventory. Answers and individual claim details
retain their two-second deadline. Check the partial flag even when browsing
succeeds.

These pages live in the run checkpoint and remain available on resume. The
model cannot specify a filesystem path. Browsing uses the existing model-call,
token and time budgets. The source response limit still applies before storage.
Discovery retains up to 16 content blocks and 128 excerpts per accepted reply,
subject to the 2,048-excerpt run limit. **Partial coverage** indicates omitted
content. A smaller number of examined excerpts means some saved pages have
yet to be shown to the model.

When acquisition finishes with unread excerpts or no model relationships,
Discovery reviews the saved evidence in a separate consolidation phase. The
host selects up to 12 excerpts per batch within the model input limit. The
model cannot request tools in this phase. Each turn consumes the existing
call, time, token and cost budgets. The model must explain an empty result.
Without that explanation, Studio marks an empty review **Incomplete**.

Fresh wiki-only runs with no tools or configured embedding model can
start directly in consolidation. When there are more than 32 excerpts,
Discovery ranks saved passages by goal terms and explicit statements.
Managed OpenAPI pages also qualify with smaller samples. Discovery joins
an operation ID to its path, request schema or response code within the same page
revision and operation pointer. It skips duplicate operation IDs. A model
can review a proposed link only when the serialized evidence for both
ends is present in the excerpt. Fresh runs distribute eligible operations
among the other excerpts so adjacent operations compete less often for a
single selection. On pages with parsed OpenAPI paths,
Discovery also rejects free-form links from fragments that lack a verified
operation. A JSON key next to a value does not establish a type relation.

For numbered RFC pages (`rfcNNNN.md`), Discovery looks for complete
affirmative statements about named protocols, grammar rules and explicit
ABNF references to other specifications. It preserves qualifiers such as
“over TLS” in the subject and version numbers in the object. Candidate IDs
are local to the visible batch. Before assigning IDs on a fresh RFC-only
run, Discovery spreads eligible statements across batches of up to 12
excerpts. This gives a model that selects only one statement per call
more opportunities to review distinct facts. Reopening retains the saved
order. When there is no candidate, the model can
report a gap or quote a direct relation. The host checks both endpoints
and the verb in order in the same complete sentence. Conditional statements,
negative requirements and incomplete clauses do not establish positive
relations. Sampling can split a valid statement, so missing relations
should be reviewed against the original text.

For a batch with eligible statements, the host offers at most one candidate
per excerpt. The model selects supported candidates by excerpt ID and
confidence. The host checks both labels, direction and predicate against
that passage and keeps the original graph identities for OpenAPI endpoints.
Other batches retain free-form extraction. Reviewed claims still need the
usual evidence and approval checks.

Consolidation requests one fact per 128 configured output tokens, rounded
down and bounded to 1–16 facts per turn. For nested accounts the prompt
also limits the request to the larger of six and the number of visible
account fields. This is a sizing estimate. Long labels, model reasoning
and output truncation can reduce coverage. The validator screens at most
16 proposals per reply.

Dense batches get up to four pages before yielding to unread excerpts.
Discovery queues another round if the batch still needs work and the last
round added at least 16 claims or has identifiable missing children. Queued
batches rotate in order. A batch stops after 16 pages at most, so at most
256 proposals are screened. Run budgets can end the review earlier. Every
page has its own reservation. Repeated pages reuse saved excerpts without
MCP reads. The prompt includes the newest accepted triples that fit.

A full reply or an explicit request for more results can trigger another
page. Even when the model reports completion, Discovery checks for an
output ceiling and gaps in visible JSON lists. A named parent with explicit
required or optional inputs can expose missing children. For other lists,
two distinct children linked by the same predicate establish a pattern
worth checking. A follow-up receives at most 16 missing pairs and suggested
excerpt numbers. These hints cannot add a claim. Every proposed label must
still pass the original citation checks. An empty first response can get
one targeted retry when the evidence shows a gap.

For explicit per-record label or type goals, a repeated
`ID: name — description` list can focus each page on up to 16 uncovered
identifiers. The host checks a proposed name against the whole name field
and a type phrase against that record's own description. This does not
establish a formal class assertion. Other shapes use ordinary extraction.

English prose can trigger one targeted review per window. Discovery looks
for uncovered phrases after relationship verbs and for missing members of
simple lists. It sends at most eight fragments as untrusted hints. After
an empty answer at the output ceiling it asks for one fact and records
partial coverage. A review that cites an event fragment for both endpoints
can move the subject citation to the preceding contiguous excerpt only
when the subject occurs there uniquely among visible excerpts and the
object appears in the hint. Such candidates remain hypotheses with
`subjectRelocated` set and both citations retained. The counters
`proseReviews` and `relocatedSubjects` track these reviews and repairs.
A missed cue or an incorrect pronoun resolution remains possible.

In `exploration.consolidation`, `cursor` tracks first-pass progress.
`page` is the pending page number, `deferred` counts waiting windows and
`revisit` identifies the window currently being revisited. A cursor at
`total` can still have pending work. After a budget stop, extend a reduced
call limit with **Resume** when available, or use **Reprocess saved evidence**
with the current revision. Both preserve pending and deferred work.
`earlyStops` counts suspected early completions, including recovered ones.
Check `partial` for unresolved batches and `lastStop` for the latest reason
(`no_progress`, `context_limit`, `output_limit` or `page_limit`). These
signals cannot establish complete coverage of prose or unrecognized records.

#### When a run reaches the context limit

Studio shows a warning with next steps on the run overview, and the job in
**Activity** carries the same notice. Status results include it as `contextLimit`
with `kind`, `message` and `steps`, so the console shows the same guide.

| `kind` | What happened | First thing to try |
|---|---|---|
| `request` | The next request did not fit the input limit per call. Nothing was sent. | Raise the input limit |
| `model` | The model refused the request as longer than its own window. | Use a model with a larger window, or lower the input limit |
| `usage` | The model counted more input than the limit. The reply was discarded. | Raise the input limit above the reported count |
| `partial` | The run finished, but some dense excerpts are incomplete. | Raise the input limit |

Set **Input tokens per call** next to the exploration model in Studio, or under
**Execution** in WikiMan. It accepts 2,048 to 32,768 and defaults to 8,192. Each
call reserves the full amount against the run token and cost limits. Selecting
fewer pages or tools and shortening the goal also helps. A new limit or model
changes the profile, so use **New run**. Roll the profile back to read the
earlier run again. Rate limits and quota errors are not reported as context limits.

Consolidation asks for named claims with `from`, `subject`, `predicate`, `to`,
`object` and `confidence`. The original six-item arrays still work. Both
references must identify visible excerpts, using integers or their canonical
decimal strings. The subject and object must occur literally in the cited
excerpts. For example, “instance of” maps to `type` and “subclass of” maps to
`subClassOf`. This lets the ontology view distinguish classes and instances.
A cross-source alias remains a `possibleMatch` candidate. Discovery rejects
model-proposed `possibleMatch` links between two MCP excerpts from the same
source.

For MCP records, the examples in the consolidation prompt adapt to the
visible evidence. Nested accounts can include a short index of complete names
and their excerpt numbers. Parameter lists with explicit flags can yield
`hasRequiredParameter` and `hasOptionalParameter` candidates. Mixed sources
with URLs can yield `hasResource` associations with separate citations for
the entity and the resource. These examples do not define a taxonomy.
The host drops optional guidance if it would displace evidence. Validation
checks adjacent slices of the same block for partial words. A label spanning
two slices still needs a complete literal occurrence in one cited excerpt.

In a directed MCP review, a batch can include one previously seen excerpt
from another source when the first new excerpt shares a goal term with it.
This comparison uses the same input and batch limits and does not advance
the cursor past unread evidence. A shared term alone cannot establish identity.

To retain a reviewed candidate in the wiki ontology, explicitly include
tentative relationships in the merge preview. A merged candidate stays
tentative. Its detail view resolves the original Discovery observation and
its second citation (`witness`) from the authorized run. Keep that run
available. Documented graph exports exclude unverified candidates.

**Run overview** reports proposed, accepted and rejected claims, with reasons
such as duplicate evidence, a missing literal label or a reference outside the
visible batch. Accepted model relationships are candidates. A valid citation
establishes that the labels occur in the evidence. Review the relationship
itself before relying on it. **History** retains the counts by generation.

Use **Reprocess saved evidence** on a completed, settled run to review the
saved excerpts with the same approved model, including runs saved before this
feature. This confirmed action starts a new generation and budget. It preserves
prior findings, corrections and original observation times, so old evidence
can still be stale. It continues unfinished consolidation from the saved
cursor or reviews the full set again after a completed pass. The original
profile and wiki evidence must still be valid. It makes no MCP requests.
For automation, pass `{"runId":"example","reprocess":true,"revision":"..."}`
to `discovery.refresh` using the revision from `discovery.status`. The only
optional parameter in this mode is a reduced `calls` ceiling.

Check `exploration.sampleCoverage` before each refresh. `remaining` counts
saved excerpts that the model has yet to examine. `complete` means the model
has seen the entire nonempty sample. `pendingReview` includes deferred
extraction work even when every excerpt has been seen. If it is false
after consolidation, reprocessing starts another pass. `refreshesLeft`
counts unused history slots for ordinary runs. Always check
`exploration.canReprocess` and the current revision. Stop on failure, a
request for approval, an unchanged cursor without pending extraction, or
the operator's budget ceiling.

For example, 160 excerpts need at least 14 calls at 12 excerpts per
batch. With three calls per generation, allow at least five generations
including the initial run. The configured input limit may reduce batch
size. Choose it before starting the run because a changed profile invalidates
the checkpoint. A successful pass can still have `exploration.truncated=true`
when input was omitted during sampling. Compare the source and sample
counts separately.

The model can select objects discovered in earlier calls without
a predefined inventory. Arguments must match the pinned schema and a bounded
selector subset. By default, string selectors must come from the schema,
quoted JSON values or line-leading record IDs such as `ABC12: Label` seen on
the same connection. To let a blank run start a public text search, a host
can opt in per tool and top-level field in the MCP connection's `discovery` grant.

```json
{"readOnly":true,"reads":["search"],"generatedQueries":{"search":["query"]},"publicRelease":true,"enforcedLimits":true,"zeroCost":true}
```

Only grant this to reviewed plain-text search tools. Generated terms can
disclose goal or evidence text to the search service. The supported fields
are `query` and `keyword`. New terms start with an ASCII letter or digit and
allow spaces, periods and hyphens up to 90 characters, excluding `..`.
After invalid arguments, Discovery can show a simpler retry with just the
approved search fields if they cover all required arguments. The original
schema and authorization checks still apply to the model's next request.
Read schemas may declare scalar defaults (never inserted) and nullable
`anyOf` pairs. Omit optional fields instead of sending null. Executable queries,
executors, generic dispatchers and unsupported schemas are ineligible. A server exposing
only arbitrary SQL needs a separate safe metadata read. Denials stop the step.
Catalog inspection opens clients and lists tools even before run approval.
The investigative call budget covers model and tool calls. The token ceiling
reserves maximum input plus output before each model call. Use `requireApproval`
to review the permitted scope before dispatch.

### Indexed prose and RFC scans

Use `wiki.semantic: true` and `wiki.proseWindow: 128` for a local pass
over indexed prose. The window accepts 1 through 256 postings. Use it
without a planner, exploration or model assistance. Leave both window
options unset for ordinary sampling. Prose scans retain existing links,
topics and declaration candidates. A limited English grammar also reads
definitions, passive agents, coordinated verbs and lists. A short
definition can resolve an immediately following “It” across two intact
postings on the same page. Inspect both `passage` and `witness.passage`
and check the exact `statementSpan` against the page revision. A
`statementSpan.qualifier` preserves explicit time or exclusive focus.
The grammar also recognizes literal markup, relative clauses, guarantees,
definitions of values and enumerated activities. A numbered table needs
both a named column and a corroborating identifier and label. Strong
explicit prohibitions have separate directed predicates such as
`forbids` and `forbidsStorageBy`. Read the full sentence for the affected
object. A prohibition never implies a positive action.

An action constrained by a named operation or a prerequisite can yield
a scoped relationship. For example, “A guard MUST NOT stop processing
on a channel before checking the key” produces a
`mustCheckBeforeStopping` candidate on the channel. This applies when
stopping. It does not impose a separate duty to check every key. Read
`statementSpan.qualifier` together with the predicate and source.

Adjacent sentences can supply the context for a reference, a numeric
width or a worked conversion. The two sentences must be in the same
posting and paragraph. The parser checks the repeated topic, matching
resource and exponent, or matching input and output kinds respectively.
Both sentences stay in the citation. An example mapping retains its
“For example” qualifier and does not establish a universal conversion.
A counted list of direct subclasses must be complete and distinct.
Storage location (`storedIn`) and a passive agent (`stores`) have
different directions.

For a named comparison followed by an explicit exception, inspect the
whole two-sentence citation. The actor and affected items must agree.
A conditional list item can use a heading in the immediately preceding
verified posting. Its primary `passage` identifies the item and its
`witness.passage` identifies the introduction. A stale digest, excluded
span, changed topic or missing reference prevents this inference.

Some local candidates name the role or activity described by the
sentence. For example, “more than one open ticket” and a subsequent
ordering requirement on “open tickets” can yield “multiple open
tickets”. For these candidates `statementSpan.subjectAnchor` is the
literal phrase and `statementSpan.derivation` identifies the grammar
rule. These include `moreThanOne`, `operationRole`, `listActivity`,
`betweenBoundaries`, `restrictiveModifier` and `purpose`. The original
offsets and hash cover the complete supporting text. The model verifier
still requires literal evidence for both endpoints. These candidates
retain the ordinary review and approval process.

A disjunction such as “reject or delete” stays one obligation. The
next sentence must confirm both actions and the affected items.
A restricted passive statement keeps the prerequisite on the agent
in `statementSpan.qualifier`. A named activity can resolve “for that
purpose” in the same sentence. Read the predicate together with its
qualifier. In particular, `can`, `could` and `MAY` remain distinct.
Version directives and introductory column descriptions can qualify
literal parameter or field names across adjacent verified postings.
These also store the introduction as a witness.

Plural subjects can share a predicate with its singular and passive
forms. For example, “Parsers decode frames” and “Frames are decoded
by Parsers” both give the triple `(Parsers, decodes, frames)`. Two passive actions
can share an explicit agent. An adjacent plural subclass definition
can resolve “They” when the verb agrees, including across verified
posting boundaries. A modifier such as “automatically” stays in the
statement qualifier.

Event-dependent actions keep their own predicates. For example,
“When a sensor detects a fault, the monitor sends a warning” gives
`monitor sendsWhen warning` with `When a sensor detects a fault`
as the qualifier. Consumers must read the condition before presenting
the claim.

The local scanner also retains purpose, execution mode and source.
For example, “A receiver extracts metadata from the packet header”
gives `(receiver, extracts, metadata)` qualified by
`from the packet header`. “A requester is sent a response by the
processor” gives `(processor, sends, response)` with the full statement
as its qualifier so the recipient remains explicit. Distinctions such as
`processedAs`, `representedAs` and `partOf` survive extraction.

When a legacy candidate cites a prefix of the same statement, discovery
keeps its original passage and ID. It attaches the full qualified span
once the scanner verifies the same source, revision, posting, start and
directed relationship. Index scans predating extractor revision 8 rebuild
once on incremental refresh. Saved model inventories retain their order.

In the local prose scan a posting containing a standalone HTML comment
stays excluded from full coverage and model input. Separately delimited
visible paragraphs can contribute exact local citations. References
cannot cross that comment.

#### Structured record coverage

The same local `proseWindow` option scans fields in complete JSON record
envelopes produced by ingestion, including converted CSV files. Keep
statement extraction enabled. IDs are page-local and checked for
uniqueness across the whole page. The first available identifier is
`id`, `code` or `uid`. Supported nonempty string fields are `name`, `code`,
`iso_country`, `countryCode` and `type`, excluding the identity field.
Other columns and joins across files are outside this metric. Review the
JSON pointer in `passage.context` with the exact serialized value.

`fieldCoverage` reports eligible, cited, excluded and limited counts.
Invalid envelopes, ambiguous identities, values crossing posting boundaries
and overflow can leave field coverage incomplete even when traversal
finishes. Reduce the window size if the 4,096 candidate limit per window
is reached. Start a fresh scan after changing the profile or correcting
the input. Ordinary sampling retains the 96-field ceiling. OpenAPI
extraction keeps its separate 192-candidate ceiling. Large runs can
exceed the existing ontology projection bounds. Use the paginated
discovery query for inspection.


For an indexed wiki source, set `wiki.semantic: true`, `wiki.modelAssistance: "off"`
and `wiki.rfcWindow: 128` on the approved profile. Select only numbered RFC
pages such as `rfc9110.md`. The optional window accepts integers from 1
through 256. Leave it unset to keep ordinary wiki sampling. This mode does
not accept a planner. A local scan needs no model configuration.

Start discovery as usual. While the run is paused with reason `wiki_batch`,
resume the same run with `discovery.resume`. Each page is read in windows
of at most the specified number of complete indexed passages. A short last
window can be followed by the first window on the next page in one request.
The saved offset advances only after successful processing. Resume checks
the authorized source inventory, page revisions and ordered passage IDs.
A changed index requires a fresh scan. An incremental refresh can
reuse a complete, fresh, single-source scan for the same scope, ordered
index, extractor revision and goal. Older checkpoints remain readable
and require a fresh pass for that optimization. A repeated start returns the existing receipt. Approvals,
cancellations and failures still require their normal handling.

Inspect `passageCoverage` for the total, examined and excluded passage
counts, completed windows and the number seen by a model. Each scan round
records the half-open passage range and SHA-256 digest of the ordered JSON
array of passage IDs. A complete scan describes the selected index. Text
outside indexed passages, excluded sources and unrecognized facts are
outside this guarantee.

The deterministic pass checks full passage hashes and collects candidate
relations from grammar imports, explicit status definitions and protocol
statements. With separately authorized exploration, the model receives
passages with candidate statements, method definitions and a control
passage every 64 positions per page. It receives no suggested triples.
A model claim needs exact visible endpoints, the correct direction and
a matching statement. Source coverage and model coverage are separate.
Use `exploration.sampleCoverage` and revision-bound reprocessing for the
remaining model calls. Token, time, retention and history limits still
apply. A reviewer must still verify inferred candidates.

To send **all** eligible RFC passages to a configured recipient, set
`modelPassages` explicitly inside the sole wiki source. For example,
use this wiki block with a separately confirmed `exploration` grant.

```json
{
  "scope": "all",
  "semantic": true,
  "modelAssistance": "off",
  "rfcWindow": 128,
  "modelPassages": "all"
}
```

This expands the text disclosed to that recipient. Review scope and
pricing before saving. Existing profiles keep selection by default.
Full review retains up to 4,096 passages. The host packs at most 32
complete passages into the input allowance and checks the serialized
request. Malformed or unavailable responses can trigger two smaller
attempts at the same cursor (8 then 2). An overflowing initial batch
keeps validated claims and retries at a smaller size. Each dispatch
requires a new reservation. Oversized evidence remains incomplete.

Before assigning numeric references in a fresh full scan, the scheduler
spreads passages containing short declarative sentences across the
inventory and alternates larger and smaller postings. This avoids
concentrating lists and conditional prose in a few requests. It uses
the text alone. Every posting retains its exact bytes and citation,
including identical passages at different offsets. Reopening or
retrying keeps the checkpoint's order. A numeric reference is local
to that run. Use the passage ID and revision to compare different runs.

Full RFC inventories larger than 64 postings can receive individual
review for a high-ranked posting at the start of each group of 32.
A short direct clause qualifies. A terminal citation or acronym can
also follow the clause. Ranking treats this suffix separately while
the evidence and quotation check include it. Other postings are packed normally
up to the next such boundary. The scoring pass does not use model
feedback or graph candidates. The request still contains the original
passage in full. Individual requests use the same authorization, token
reservation, retry rules and deadlines. This can increase calls and
reduce passage coverage under a small budget. Check pending postings
and explicitly reprocess when appropriate.

For selected RFC-only evidence with no tools, the first model call
reviews evidence directly even when embeddings are configured. Selected
mode still asks for up to three explicit triples. Full mode asks the
recipient to choose one complete declarative sentence and its verb,
for example `{"claims":[[42,"Alpha uses Beta.","uses",0.9]]}`.
An individual passage normally gets an exact transcription request
with an 80-token target. For numbered or bulleted openings, ordinary
batches and retries, the prompt starts with the empty response format
and tells the model to skip lists and ambiguous cases. The entire
posting still goes to the authorized recipient. A complete empty
answer counts toward passage coverage only. The configured output
ceiling and reservation still apply, including any provider reasoning
tokens. The host checks the visible numeric ID and confidence, locates that exact
sentence with whitespace normalized, then verifies argument boundaries,
direction, predicate and scope. The citation uses the original text
and offsets. An invented sentence cannot borrow support from another
sentence in the posting. A leading preposition cannot supply a direct
object. A composition claim must include the complete complement,
allowing a terminal reference. A verb such as “relies” can match
“relies on” only when the quote contains the complete phrase. Generic
subjects such as “the field value” cannot establish a relationship
across a whole page. Existing tuple formats remain readable.
Additional verbs such as `permits` and `affects` require a complete
verbatim quote with a named subject and a direct complement. A tuple
of labels alone cannot introduce one of these predicates.

During a single full-scan model reservation the coordinator rereads
the checkpoint on each authorization and at settlement. It can reuse
the parsed data when the entire file text is identical and maintenance
is disabled. Changes such as an operator cancellation take effect on
the next read. The usual ownership, freshness and scope checks still
run. Candidate-only rounds can skip computing a graph for the provisional
documented-claim counts. Completion and queries assess evidence as usual.

If the native Ollama adapter reports an explicit quota or rate limit
without token counters, `provider_limited` stops the generation. The
reservation stays charged, the posting stays pending, and the error
body stays out of the checkpoint. Reprocess after capacity returns.
A metered model answer cannot signal a provider limit this way.

For retryable failures, the next request uses a smaller batch. A
successful response restores normal packing for the next cursor.
One output ceiling no longer caps every subsequent batch at twelve
passages. On a confirmed reprocess
after an output ceiling, the last retry isolates one posting. If it still exceeds the output
ceiling and other postings remain, the coordinator can defer that
posting and revisit it after the first pass. The posting stays unseen
until a complete response arrives. Inspect
`exploration.consolidation.deferredPostings` and the distinct coverage
counters. The cursor alone can advance past deferred work. Transport
failures, missing usage and uncertain requests cannot trigger deferral.

On `model_rate_limit`, wait until `retryAt` (epoch milliseconds) and
resume the run. Pauses consume the generation deadline. After a budget
stop, inspect `exploration.sampleCoverage.pendingReview`. If
`canReprocess` permits it, confirm `discovery.refresh` with
`reprocess: true`, the run ID and current revision for a **new budget**.
This continues an unfinished cursor against the pinned evidence.
After process loss, wait for the lease to expire and resume to record
the uncertain model call. Its reservation stays charged. Only a
confirmed new generation can retry interrupted inference. Changed
evidence requires a new scan. History and retention limits still apply.

Read the counters separately.

- `passageCoverage.complete` describes deterministic index traversal.
- `modelExamined` counts distinct postings sent in parsed batches.
  `modelComplete` also requires a complete index pass, no truncation
  and no unresolved partial batches. A valid empty answer can still miss facts.
- `candidatePassages` counts postings supplying non-topic candidates.
  It cannot measure semantic recall. Compare facts with independent labels.
- `exploration.claims` is per generation. It separates rejected duplicates,
  deterministic confirmations, additional evidence and provisionally novel
  page-local relations. Review novelty against equivalent phrasings and scope.

See the [qualified prose and LC yield evaluation](../tests/wiki-semantic/ROUND7.md),
[LC latency and prose evaluation](../tests/wiki-semantic/ROUND6.md),
[individual review and yield evaluation](../tests/wiki-semantic/ROUND5.md),
[scope and batching evaluation](../tests/wiki-semantic/ROUND4.md),
[context and efficiency evaluation](../tests/wiki-semantic/ROUND3.md),
[follow-up evaluation](../tests/wiki-semantic/ROUND2.md) and
[original five-corpus evaluation](../tests/wiki-semantic/REPORT.md).

A full RFC scan also identifies scoped rules with explicit subjects. The
predicates `scopedMust`, `scopedMustNot`, `scopedShould`, `scopedShouldNot`
and `scopedMay` preserve the stated force. `scopedCan` denotes a
capability. A `Choose` suffix keeps alternatives together. Descriptive
relationships such as `scopedUses` and `scopedReliesOn` retain the
qualifying clause without assigning normative force. The object
identifies a rule, and its short label is a lookup hint. Read the
**whole cited statement** before reviewing a candidate. For example,
two requirements for a client to send data under different conditions
have distinct objects even if both labels say `send`.

The observation, claim and ontology edge include `rule` metadata. Slice
the authorized page revision at `[charStart, charEnd)` and verify the
slice against `textHash` (SHA-1). The offsets use JavaScript string
indices. `modalStart` locates a modal and `verbStart` locates a
descriptive verb within that revision. The
`conditional` and `exception` flags identify detected cues, with
`conditionStart` and `exceptionStart` when present. A missing cue does
not prove a rule unconditional. The scanner preserves an adjacent
explicit caveat when it fits in the passage and skips clipped caveats.
It cannot resolve arbitrary pronouns, cross-passage lists or complex
nesting. These rules remain inferred candidates. They do not authorize
a model to assert new predicates or bypass review. Start a fresh scan
to extract rules from previously indexed documents.

For a disposable public RFC 9110–9114 fixture, run
`python tests/wikiRfcMetrics.py WIKI CHECKPOINT` to check the window
digests and measure unique status names and grammar imports against the
source text. When evaluating
a reprocessed checkpoint, pass the saved JSON result of the original
scan as `--scan-receipt FILE` for digest verification. The evaluator
also scores complete normative statements in 12 seeded passages, separately checks
three additional passages per RFC, and
reports a separate seeded 20-passage exact recall check. It credits
equivalent status-class labels in older runs. The optional `--trace`
checks isolated local test requests against the exact saved text and
breaks down malformed labels, missing endpoints and cross-excerpt pairs.
A literal pair still needs the host statement check. Never
record credentials or private inputs to run the test. The evaluator does
not call a model or use its proposals as the reference set.


### Automation and evidence

```sh
discovery=(ojob utils/wikiDiscover.yaml wikiroot=/data/wikis/main wikiaccess=rw mcp="$mcp")
"${discovery[@]}" discoveryoperation=catalog
"${discovery[@]}" discoveryoperation=catalog discoveryparams='{"connection":"reef"}'
"${discovery[@]}" discoveryoperation=profile discoveryparams='{"action":"get"}'
"${discovery[@]}" discoveryoperation=preview runid=fieldnotes
"${discovery[@]}" discoveryoperation=start runid=fieldnotes confirm=true discoverygoal="Compare habitats across sources"
"${discovery[@]}" discoveryoperation=refresh runid=fieldnotes confirm=true discoveryparams='{"incremental":true}'
"${discovery[@]}" discoveryoperation=query runid=fieldnotes discoveryparams='{"view":"ontology","document":"doc:Life/Reefs.md"}'
```

Preview and start use a saved profile. For automation, take the generated
profile and revision from `get`. Select the desired entry in `catalog.models`
by `role` (`lc`, `main` or `gateway`). Review its label, destination and rates.
Set `calls` to 12, `publish` to false and `exploration` to
`{"recipient":"<selected recipient>","tokens":48000}`. For priced models
add `"maxCostUsd":0.12` to impose a run ceiling. Native per-call limits
`inputTokens` (up to 32768, default 8192) and `outputTokens` (up to 8192,
default 1024) are optional. The profile stores a
fingerprint of the selected configuration and never accepts a model URL.
Set `wiki.semantic` to true and `wiki.modelAssistance` to `"off"` on each wiki
source. Append sources of the following form using only approved catalog
entries. The digest binds the reviewed tool to its host definition.

```yaml
- id: reef
  domain: external
  inventory: true
  mcp:
    - name: collections
      digest: "<reviewed digest>"
    - name: inspect
      digest: "<reviewed digest>"
```

Pass `{"action":"validate","profile":…}` then
`{"action":"save","profile":…,"revision":"…"}` as `discoveryparams` to
`discoveryoperation=profile`, adding `confirm=true` to save. The same operations
are available via `MiniADiscoveryProfile.manage(cfg, request)` and the Studio
admin Discovery profile endpoint. YAML and JSON files also work with
`wikidiscoveryprofile=`. Use `MiniAWikiOps` for `discovery.start`,
`discovery.resume`, `discovery.refresh` and `discovery.query`.

Headings, emphasized terms, repeated names and current Graph V2 evidence
produce local candidates. Folder paths and cached embedding similarities
provide context only. No embedding service is called. Model claims cite
literal labels from visible excerpts. This verifies the endpoints, leaving
the relationship itself tentative. Confidence is a heuristic or model estimate.
A possible match preserves both scoped identities. Query the ontology with
`node` set to an endpoint URN for incoming and outgoing edges, or `document`
set to a Graph V2 document ID. [Link runs to the wiki](WIKI-INTEGRATION.md)
to see tentative leads separately from verified answers.

Resume a paused run with the same scope. Incremental refresh checks indexed
page revisions, freshness and the live tool catalog. Servers may supply a
stable `_meta["mini-a/revision"]` on both tool definitions and results, changing
it whenever underlying evidence changes. Only fresh matching reads can be
reused. Without that contract, budget for new reads. Previous call outcomes,
gaps and changed capabilities guide the next investigation. Offline Dream
consolidates locally. [Online Dream](#maintain-a-discovery-run) requires
separate scheduling authority and limits.

### Reproduce the paired check

Run `python3 -B tests/wikiDiscoveryModels.py` for native main and low-cost
roles, endpoint changes, credential isolation and budget rejection. Use
`python3 -B tests/wikiDiscoveryAutonomous.py --native` for the combined MCP
scenario with OpenAF, or omit `--native` for the legacy gateway. The fixture
uses real stdio and HTTP clients with a scripted model and synthetic vectors.
On three selected pages about music and marine biology, the baseline found one
documented link. Local extraction added seven candidates. Combined exploration
added four more across six predicates in total. The four expected subclass and
possible-match triples survived, an invented term was discarded, and the two
retrieval probes distinguished a relevant tentative lead from an unrelated
question. This measures the pipeline against scripted decisions. It cannot
establish model accuracy on unseen wikis.

One local run yielded these timings. Start and resume include separate
inventories. Unchanged refresh still lists tools. The gateway reports token
counts and the cost ceiling is zero for this fixture.

| Mode | Wall time | Investigative calls | Reported tokens | Candidates |
| --- | ---: | ---: | ---: | ---: |
| Wiki baseline | 227 ms | 0 | 0 | 0 |
| Local topics | 137 ms | 0 | 0 | 7 |
| Scripted exploration including resume | 4,177 ms | 7 | 1,720 | 11 |
| Unchanged incremental refresh | 653 ms | 0 | 0 | Existing snapshot |
| One changed HTTP source | 1,156 ms | 3 | 860 | 11 |

For unscripted trials, `--local-gemma-12b` and `--local-gemma` use the local
Ollama instance on port 11434 with already installed `gemma4:12b-mlx` and
`gemma4:e2b` respectively. The test adapter sends only synthetic data and
requests JSON with thinking disabled. The 12B run took 56.7 seconds, inspected
8/8 excerpts and used 3,404 input and 218 output tokens. It chose both servers,
discovered an object ID and used it for inspection. Five proposals yielded
four distinct label triples. The model found one of two expected subclass
relationships and missed the music subclass. The smaller model made all three
reads but its provider aborted synthesis on a token repetition limit.

Local extraction adds inexpensive coverage. Model exploration adds independent
reads and relationships at substantial latency, so it remains optional.
Incremental reuse avoided three tool reads on unchanged data and two on the
single-source change. These small fixtures do not measure production accuracy,
calibrated confidence, provider billing or typical response times.

## Configure Discovery interactively

Use a local filesystem wiki with write access and a current Retrieval V2 index.
Choose a private absolute directory outside the wiki and all Studio allowroots.
Studio and Wiki Manager can share it.

```sh
ojob mini-a-wiki-studio.yaml studioallowroots='["/data/wikis"]' \
  wikidiscoverydir=/data/operator/discovery

mini-a wikiman=true wikiroot=/data/wikis/main wikiaccess=rw \
  wikidiscoverydir=/data/operator/discovery
```

You can set `MINIA_DISCOVERY_DIR` instead. A matching explicit
`wikidiscoveryprofile=` or `MINIA_DISCOVERY_PROFILE` takes precedence for its
own wiki and stays operator-managed. Other roots use independent profiles.
The managed directory holds a JSON profile, a previous revision, a metadata
audit and a private store per canonical root, named using the root's SHA-256.
Moving the root changes its identity. Child processes receive the directory
through their environment. The directory is configured only at startup.

1. In Studio open **Discovery → Configure** or **Settings → Discovery & ontology**.
   In Wiki Manager open **Discovery → Manage profile**. Check the root and store.
   Studio administrators manage public profiles. Use local Wiki Manager for
   owner or shared profiles under the existing private-file rules.
2. Keep **Current wiki** for an offline investigation. Select all pages, folders
   such as `Billing`, or individual paths such as `Billing/Invoices.md`.
   Exclusions accept both folders and files. Studio also offers **Browse paths**.
   Hidden state, administrative pages, generated Discovery reports and excluded
   pages are omitted. Use a reviewed document for selected lines pinned to a
   SHA-256, or register a Studio import and review it for the run.
   Legacy template sources use approved IDs from `MINIA_DISCOVERY_CONNECTIONS`.
   With catalog enforcement, use IDs for external sources alongside Current wiki.
3. Set call, time, concurrency and freshness limits. Enable approval to pause
   before collection. Review the full profile in Advanced for planner,
   publication and maintenance settings. Publication and prose assistance start off.
   YAML and JSON imports must match this root and store. Apply edited text before
   saving. Browser file controls transfer files to or from your browser.
4. Validate and review the comparison, then confirm **Save and activate**.
   Each operation reads the latest policy. A concurrent edit requires a reload.
   Finish or cancel running investigations before saving. In Studio, use
   **Advanced options → Rollback** to restore the previous policy. A changed policy cannot open or
   resume the earlier checkpoint (`scope_changed`). Restore its policy or start with
   a new run ID. The wiki ontology still shows a finished public run if every
   source it used is granted as before.
5. In **Sources** or **Discovery preview**, select source IDs and preview page
   counts, exclusions, extraction methods and workload. If `wiki_reindex_required`
   appears, use Studio Maintenance or Wiki Manager **Indexes & storage → Reindex**.
   Repeat the preview after adding, moving or deleting files outside Mini-A.
6. In Studio, choose **New run** for a fresh ID or use the first draft.
   Enter an optional focus. Words matching page paths rank
   those pages first. Resume paused work with the same ID. Local extraction
   saves a checkpoint after up to 32 rounds and pauses after 1,000 rounds per
   pass or when the time limit is reached with local work pending. In Studio,
   open **Advanced options** when starting, resuming, or refreshing a run.
   **Local rounds per pass** accepts 1–5,000 and **Local rounds per checkpoint**
   accepts 1–64. The corresponding request parameters are `wikiBatchRounds`
   and `wikiCheckpointRounds`. These settings apply to the current request
   and can be changed when resuming an existing run. A changed selection or
   indexed revision requires a fresh investigation.
   Start, resume and refresh run as background jobs in Studio. The Discovery
   page shows a card with progress bars and **Pause run**, **Cancel run** and
   **View details**. The bars cover excerpts reviewed, passages examined, reads
   completed and the call budget used, when those totals are known. You can
   leave the page. Results open when the run finishes if you are still waiting
   on it, and **Activity** keeps the outcome and log. Job records hold the run
   ID and counts, never the goal or evidence. With `mcpheaders` they omit the
   run ID too. Restarting Studio stops the job but keeps the last checkpoint.
   API clients opt in with `background: true` next to `params` and `confirm`.
   Without it the request still waits for the result.
7. Open **Findings** or **Discovery query**. Leave the question empty to list
   claims. Inspect disputed alternatives, gaps and evidence. Studio can show
   the cited line or open the page. Wiki Manager lists page, revision, line
   and passage IDs. Reindex and refresh with incremental reuse to keep unchanged
   observations and drop superseded ones. Approval requires a full refresh.

The native source needs no MCP server or model. This equivalent source selects
a single sub-wiki and excludes its draft folder.

```yaml
sources:
  - id: current-wiki
    domain: wiki
    inventory: true
    wiki:
      scope: folders
      include: [Billing]
      exclude: [Billing/Drafts]
      links: true
      statements: true
      modelAssistance: "off"
```

Use `scope: all` for the whole wiki or `scope: pages` with an array of page
paths. Explicit lines such as `Invoice requires Record`, `Bill is an alias of
Invoice`, `Invoice is a subtype of Document` and `Issue precedes Pay` use the
Wiki Ontology grammar. Links produce references. A model inference remains
a candidate even when its supporting line is present.

### Semantic search with configured models

The public wiki reader can use either configured OpenAF model directly, including
cloud deployments. No page is sent by default. Load the desired environment
first, then list the recipient fingerprints.

```sh
ojob utils/wikiDiscover.yaml wikiroot=./knowledge wikiaccess=rw discoveryoperation=catalog
```

Choose the recipient for `main` (OAF_MODEL) or `lc` (OAF_LC_MODEL).
Check its provider and deployment before releasing any text. Changing the model,
credentials, endpoint or pricing requires a new selection. Keep the profile
and its store outside the wiki. Use one public wiki source with inventory
enabled, publishing disabled and explicit call and time limits. Use this
example inside that source.

```yaml
wiki:
  scope: pages
  include: [repos/example/readme.md, repos/example/main-go.md]
  semantic: true
  modelAssistance: "on"
  modelRecipient: "replace-with-the-reviewed-recipient-fingerprint"
  searchHints: true
```

```sh
export MINIA_DISCOVERY_PROFILE=/absolute/path/to/operator/profile.json
ojob utils/wikiDiscover.yaml wikiroot=./knowledge wikiaccess=rw discoveryoperation=preview runid=project1
ojob utils/wikiDiscover.yaml wikiroot=./knowledge wikiaccess=rw discoveryoperation=start runid=project1 confirm=true
```

Preview lists the role and token ceiling. Each eligible page costs at most one
request with an 8,192-token input reservation and an output limit of 1,536.
Pricing is unknown unless configured. Use only material authorized for that
recipient. A bounded, numbered prefix may include code, configuration and
comments in code. Frontmatter is omitted. With search hints enabled, eligible
pages with standalone Markdown comments can contribute visible lines with
those comments removed. No model is substituted after failure.

Mini-A checks that the two literal terms occur within at most three consecutive
lines in one indexed passage. A match establishes provenance. The relationship
and its interpretation still require review. Optional short search phrases help
recall paraphrases and never serve as source quotations.

To use the saved run with the same profile and primary filesystem wiki, pass
`discoveryRun` to the JavaScript retrieval API.

```javascript
var result = wiki.retrieve(question, {
  wiki: "primary", discoveryRun: "project1", chunks: 5,
  maxQueries: 16, maxCandidates: 32, maxMillis: 5000
})
```

Retrieval does not send questions to a provider. It reserves at most a quarter
of the candidate pool (up to eight slots) for matching current passage IDs.
Normal permissions, page constraints and evidence checks still apply. Inspect
`stages` for `discovery` or `discovery-unavailable`. Refresh the index and run
after edits. Explicit Lucene syntax bypasses hints. When optional expansion
exceeds Lucene's clause limit, natural questions retry once without expansion
if budget remains. The source route records `clause-limit-fallback`.

### Repository passage search and independent review

Reindex an existing repository wiki once with `wiki.reindex()` under write access.
Subsequent incremental index updates replace the search fields for changed pages
and retire removed passages with their original records. The projection splits
identifiers, indexes source paths and headings, carries enclosing declarations
across passage boundaries and labels common technical topics locally. Declaration
detection uses patterns and brace depth. It can miss multiline signatures,
nested languages and unusual formatting. Search labels are never evidence.

Use `wiki.retrieve(question)` on a primary V2 wiki whose live passages
all carry the repository projection. Mini-A checks each published generation
automatically. Mixed, mounted and partially upgraded indexes keep their
ordinary defaults, as do requests with saved Discovery hints. Use
`wikirepositorysearch=true` to opt in explicitly or
`wikirepositorysearch=false` to force ordinary retrieval. Per-request
library settings override manager defaults, including explicit false.
Mention one repository name to scope a question to that repository. Multiple
names leave the search open. This option targets repository wikis. It takes
precedence over saved-run hints when projection fields are present.
Explicit Lucene queries and older indexes retain the standard search route.

#### Use repository retrieval from mini-a.yaml

Ingest with `ingestrepository=true` and use a published V2 wiki. To fetch
cited evidence without starting an agent or contacting a model, run this
from the checkout. The example uses a Bash or zsh array so the same settings
can be reused for each step.

```sh
repo=(ojob mini-a.yaml usewiki=true wikiroot=./knowledge wikiretrievalv2=true
  'goal=In ntwire, where are the server configuration options?')

"${repo[@]}" wikirepositoryretrieve=local
```

The repository switches also apply as defaults to normal agent wiki
`retrieve` calls and to passage lookup in `wikiunifiedretrieval=true`
answers. Omit `wikirepositoryretrieve` to run a regular agent goal.
Ordinary wiki search, explicit Lucene syntax and ontology claims retain
their existing behavior. Agent sessions do not automatically run the
separate planning and ranking calls described below.

| CLI switch | Library option | Default |
|---|---|---|
| `wikirepositorysearch` | `repositorySearch` | Automatic for primary repository-only passage indexes. |
| `wikirepositorystructured` | `repositoryStructured` | On when repository fields are available. |
| `wikirepositorylexical` | `repositoryLexical` | On with repository search. Adds phrase, source and definition scoring. |
| `wikirepositoryselection` | `repositorySelection` | On with lexical scoring. Probe leading pages for supporting passages. |
| `wikirepositorycoverage` | `repositoryCoverage` | Find distinct source pages and preserve complementary evidence during reranking. Defaults to false. |
| `wikirepositoryadaptive` | `repositoryAdaptive` | `auto` (default), `true` for the adaptive profile or `false` for fixed ranking. |
| `wikirepositoryblocks` | `repositoryBlocks` | Off. Scores nearby lines. |
| `wikirepositoryneighbors` | `repositoryNeighbors` | Off. Includes adjacent passages. |

The one-shot command reads the primary wiki in read-only mode. It uses
32 candidates, 16 queries and a five-second local limit per search. Set
`usewikigraph=true` to request graph expansion with an existing graph.
`wikirepositoryretrieve=local` returns up to five passages within 12,000 bytes
and 3,000 estimated tokens. `wikirepositoryretrieve=pool` normally returns
up to 14 passages within 64,000 bytes and 16,000 estimated tokens.
Both operations work without credentials.

##### Automatic repository reranking

Omit `wikirepositoryadaptive` or set it to `auto` (also `automatic`) to
choose locally. With repository selection active, Mini-A checks whether
the first passage covers less than 65% of focus terms or another top-three
passage matches at least as many. For these ambiguous results it checks
positions 15–18 for a distinct passage matching at least two relevant terms
on a new page or in a combination absent from the earlier hits on that page.
When both checks pass the pool can expand to 18 within the same budgets.
Look for `repository-expanded` in `stages`. Auto uses adaptive ranking only
when more than 14 passages are actually returned. Other previews retain
the standard focus and ranking behavior.

Set `wikirepositoryadaptive=true` to use adaptive ranking even on a short
pool and widen on ambiguity alone. Set it to `false` to keep the 14-passage
ceiling and standard ranking. Disabling repository selection or explicitly
requesting neighbors prevents widening. Use the same setting for pool,
rank and local replay. In auto mode replay follows the approved vote's
`adaptive` marker. The default local heuristic requires no model.
Always review a new preview before authorizing a changed payload.

For library calls, the one-shot manager method `repositoryRetrieve` has the
same default. To request automatic widening with lower-level `retrieve`,
pass `repositoryAdaptive: "auto"`, `chunks: 18` and `maxInspected: 18`.
Set `adaptive` on a rank grant only after reviewing the actual expanded
pool. Pass `repositoryAdaptive: "auto"` again when replaying the vote.

##### Repository page and passage coverage

Set `wikirepositorycoverage=true` to search up to three additional pages by source path,
heading and API symbols. It searches the published passage index, keeps
the project filter, and uses the existing candidate and query budgets.
It requires repository lexical scoring and passage selection. Hierarchy
and explicit neighbor searches use their own candidate allocations.

When an approved reranking vote uses this profile, retrieval protects the
leading three semantic picks and can use a spare slot for a different
clause of a compound question. Evidence must pass the same generation,
revision and access checks as other passages. Set `wikirepositorycoverage=false`
to use the previous selection profile. Existing one-shot votes without
a coverage marker replay under that earlier profile.

##### Decision-assisted repository ranking

For `wikirepositoryretrieve=rank`, set `usedecide=true` to enable the full
profile with `modeldec` or `OAF_DECIDE_MODEL`. An explicit
`wikirepositorydecision` selects a profile without needing `usedecide=true`.
An explicit `usedecide=false` disables all decision calls.

| Profile | Behavior |
| --- | --- |
| `off` | Local automatic width and normal ranking. Default unless `usedecide=true`. |
| `flags` | On ambiguous evidence, choose a fixed or wider candidate pool and its corresponding ranking profile. |
| `arbitrate` | Also compare disagreeing lexical and semantic leaders. Only promote the lexical leader if it matches more terms. |
| `hierarchy` | Also assess sufficiency and optionally probe up to four additional passages within leading pages before reranking. A full pool is preserved. A probe must retain all original passages in order. |

Explicit `wikirepositoryadaptive=true` or `false` bypasses width and
sufficiency decisions. Search, lexical scoring, selection, blocks, focus and
neighbor overrides are preserved. The extra search has its own 32-candidate,
16-query, five-second budget. The reranker still sees at most 18 passages.
Local retrieval, pool, plan and vote replay do not consult the decision model.

**Preview can incur decision calls.** The decision provider receives passage
counts, term coverage and ranking positions, never the question, paths or
passage text. Allow at most two routing calls per preview and three calls
per approved rank including arbitration, each bounded to three seconds.
Missing configuration, errors or confidence below 0.65 retain the local
choice for that step. Inspect `decisions` for choices, fallbacks, timings and available usage counts.
Approval rechecks the payload. If routing changes the payload, review the
new digest. Replay the returned vote with the same options to reproduce
the selected hierarchy and arbitration without network inference.

##### Optional one-shot model planning and ranking

Use only with public questions and excerpts. Choose
`wikirepositorymodel=main` for `OAF_MODEL` or `wikirepositorymodel=lc` for
`OAF_LC_MODEL`. The operator must explicitly set `wikiaccess=rw` for model
assistance. The command still opens the wiki read-only. Each approved
operation can incur one provider request. Without `wikirepositoryrelease`
the command returns a preview and digest without invoking the planning or ranking model. Decision assistance is separate as described above.

```sh
provider=(wikiaccess=rw wikirepositorymodel=main)
"${repo[@]}" "${provider[@]}" wikirepositoryretrieve=plan
```

Inspect the question, recipient and model. To approve the preview, repeat
the command with its returned `release` digest. Use the resulting
`rows[0]` object as a compact JSON argument for the next step.

```sh
"${repo[@]}" "${provider[@]}" wikirepositoryretrieve=plan \
  wikirepositoryrelease="$PLAN_DIGEST"

rank=(wikirepositoryretrieve=rank
  "wikirepositoryplan=$PLAN_ROW_JSON")
"${repo[@]}" "${provider[@]}" "${rank[@]}"
```

Planning is optional. Omit `wikirepositoryplan` to rank a local pool.
Review **all** paths and text slices before releasing the rank preview.
The CLI previews question-focused windows by default. Set
`wikirepositoryfocus=false` to preview and rank prefixes. The preview can contain private text, so protect
terminal logs. A changed question, model recipient, focus setting or
candidate payload requires a new digest. Do not automate consent by piping
unreviewed digests into the next call.

```sh
"${repo[@]}" "${provider[@]}" "${rank[@]}" \
  wikirepositoryrelease="$RANK_DIGEST"
```

The approved rank response includes usage in `meter`, the ranking in
`rows[0]` and the final evidence in `result`. To replay the vote locally,
pass that row as `wikirepositoryranking` with the same question, options
and plan. Check `stages` for `repository-rerank`. Stale or unsupported
votes cannot supply new evidence.

```sh
"${repo[@]}" wikirepositoryretrieve=local \
  "wikirepositoryplan=$PLAN_ROW_JSON" "wikirepositoryranking=$RANK_ROW_JSON"
```

#### Enable repository scoring

In JavaScript, use the case-sensitive options below on
`MiniAWikiManager.retrieve`. The corresponding CLI options are listed
[above](#use-repository-retrieval-from-mini-ayaml). Block scoring and neighboring passages
remain opt-in.

| Where | Option | Default and purpose |
|---|---|---|
| Ingest job | `ingestrepository=true` | Off. Keep code, source language and repository provenance. |
| Wiki manager | `wikiretrievalv2: true` | Normally on. Requires a V2 serving index with repository fields. |
| Both retrieval calls | `repositorySearch: true` | Automatic for primary repository-only indexes. Use repository fields. A configured repository name filters results; a folder name only favors its pages. |
| Both retrieval calls | `repositoryStructured: true` | Automatic with repository search and indexed options. Set false for a control. |
| Both retrieval calls | `repositoryLexical: true` | On with repository search. Use extra literal scoring for names, definitions and phrases. |
| Both retrieval calls | `repositorySelection: true` | Automatic with lexical scoring and sufficient budget. Explicit neighbors take precedence. |
| Both retrieval calls | `repositoryBlocks: true` | Off. Score nearby lines and use them when clipping. |
| Both retrieval calls | `repositoryNeighbors: true` | Off. Reserve bounded adjacent passage lookups on the primary wiki. |
| Both retrieval calls | `repositoryPlan` | Optional question-bound plan from a separate model call. |
| Rank grant | `focus: true` | Off. Allow an approved excerpt to move beyond the prefix. |
| Final retrieval call | `repositoryRanking` | Optional vote from the approved rank call. |

A local search with all repository scoring options needs no model credentials.
Save the following as `search.js` in the checkout, adjust the root and question,
and run `oaf -f search.js` against an existing indexed wiki.

```javascript
load("js/wiki/mini-a-wiki.js")
var wiki = new MiniAWikiManager({
  root: "./knowledge", backend: "fs", access: "ro", wikiretrievalv2: true
})
var question = "Which setting controls startup timeouts in my-project?"
var options = {
  wiki: "primary", repositorySearch: true, repositoryStructured: true,
  repositoryLexical: true, repositoryBlocks: true, repositoryNeighbors: true,
  maxCandidates: 32, maxQueries: 16, maxMillis: 5000
}
try {
  var result = wiki.retrieve(question, Object.assign({}, options, {
    chunks: 5, maxInspected: 5, maxBytes: 12000, tokens: 3000
  }))
  print(stringify(result, __, ""))
} finally {
  wiki.close()
}
```

Check `sources[0].routes` for `repository-passages`, `repository-lexical`,
`repository-structure` and `repository-blocks`. A route records an enabled
search path. The stages list shows whether neighbors or block promotions
actually ran. If the repository route is missing, verify V2 availability,
ingestion metadata and the index generation. Rebuild an older index once
with write access. Lexical scoring itself uses existing repository fields.

With repository lexical scoring enabled, the primary wiki can spend one
additional query and reserve four candidate slots for text within the pages
of the first 16 lexical hits. This requires at least 24 available candidate
slots and a spare query after planning. It excludes the first ten hits from
the second search, scores phrases in the passage body and checks for
examples following short introductions. A request for documentation examples
restricts the extra search to documentation. The first ten ordered results
retain their positions during this promotion. Explicit block scoring and
authorized model reranking can then change the order.

Look for `repository-selection` in `sources[].routes` and `selectionRank`
in evidence score components. Set `wikirepositoryselection=false` or
`repositorySelection: false` on both passes to restore the previous behavior.
Explicit `repositoryNeighbors: true` uses the adjacent lookup instead.
The extra search stays local. Review the current preview before authorizing
a ranking call because the selected excerpts can change.

With `repositoryLexical: true`, the strongest matching phrase per field
adds weight to source paths and headings, code and enclosing symbols.
Scoring also favors an exact filename, a distinctive filename stem and
calls or declarations matching a qualified member. Bare code headings
lose priority. For a question about a project's acronym, the project name
can match body text as well as scope the search. Parenthesized expansions
get priority, but multiple pages may define the same acronym. Inspect
`evidence[].scoreComponents.repositorySource` for a nonzero source adjustment.
The option is independent of `repositoryBlocks` and `repositoryStructured`.
Set `repositoryLexical: false` to retain the original scoring.

#### Add an optional model plan

To optionally plan public questions with a configured model, load the Discovery
library with `loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))` after
loading the wiki library. The main and low-cost profiles come from
`OAF_MODEL` and `OAF_LC_MODEL`. Select an approved recipient from
`MiniADiscoveryExploration.goalModels(cfg)`. Use the recipient for the
intended role, `main` or `lc`. Never set the release flag for private material.
This is a trusted operator API. Do not bind grants to untrusted request fields.
For the two-pass workflow, replace the contents of the local example's
`try` block with the plan, collection and approved ranking steps below.
Keep the manager open through final retrieval. Supply `approvedRecipient`
and `approvedEvidence` from your trusted approval workflow.

```javascript
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var cfg = { access: "rw" }
var grant = { operation: "plan", recipient: approvedRecipient, publicRelease: true }
var batch = MiniADiscovery.repositoryAssist(cfg, grant, [question])
options.repositoryPlan = batch.rows[0]
```

Only the planning call sends questions to the selected provider. Each call
accepts one to ten items and can incur charges. Check `batch.meter` and
apply operator spending limits before continuing. A plan is bound to the
question hash. It cannot change the project filter or add candidates.
The local `repository-intent` pass reorders the `repository-passages` pool
with a preference for its first two lexical hits. Source adjustments can
still promote definitions or demote bare headings, subject to permissions,
freshness, deduplication and output limits. Omit the plan for local fallback.

For a separate review, set `operation` to `"review"`, `author` to the
original recipient and `recipient` to a different configured role and model.
Pass records with `subject`, `predicate`, `object`, `quote` and `passage`.
The operator must verify the live page revision and exact quote at the supplied
UTF-16 offsets before releasing the text. The helper checks the supplied
span length, hash and endpoints. It sends the triple and quote to the reviewer.
Inspect `reviewerSupported`, `supported`, `reason` and `receipt` on each row.
The receipt is a digest for comparison. It does not authenticate the reviewer
or authorize publication. Review never writes to the graph or ontology.

#### Structured option indexing

Rebuild existing repository indexes once with `wiki.reindex()` under write
access. After that, ordinary incremental index maintenance replaces changed
passages and retires deleted ones. The added fields are local Lucene postings.
They require no model calls. Unchanged pages in a partially upgraded index do
not acquire new fields until rebuilt. Older indexes retain plain repository
search. Use `repositorySearch: true` and inspect `result.sources[].routes` for
`repository-structure` to check availability. Set `repositoryStructured: false`
to compare the same index without structured scoring. Both modes look up
structural context on demand. Explicit Lucene searches
continue to use the normal syntax route.

The index preserves flag case (for example `-B` versus `-b`), folds configuration
names to lower case, and indexes dotted names and their final component.
It recognizes shell case arms and environment substitutions, flag registration,
environment reads, configuration properties and Markdown table keys. The
retriever can boost exact flags, an option appearing with a default or guard,
and the combination of an enclosing declaration and option. Only literal
question text selects these keys. Generated search plans cannot supply field
queries. Results still cite the original passage.

The stored `repoRules` field contains candidate names and half-open UTF-16
ranges for the original line within the page. A fallback or condition marker
describes a cue on that line, not a guarantee of effective runtime behavior.
Values stay in the original source, preserving the surrounding conditions.
The enclosing declaration is approximate. Multiline expressions, aliases,
nested configuration, dynamic defaults and unusual CLI parsers can be missed.
To bound index work, extraction skips lines longer than 4,096 UTF-16 units,
limits keys to 96 units and considers up to 12 names per line and 64 records
per passage. None of these hints changes graph or ontology assertions.

#### Retrieve nearby lines as a block

For a single repository wiki, set `repositoryBlocks: true` together with
`repositorySearch: true` on both the collection and final retrieval calls.
This opt-in pass runs locally against existing repository postings. It needs
no additional reindex, page reads or model requests. Leave the option off
to use the previous ranking.

The search can boost a matching passage for related cleanup, backup,
storage, navigation, parsing and error-handling terms. These hints come from
the question. A hint alone cannot satisfy the original search or change
the repository filter. Explicit Lucene syntax skips this route.

After optional neighbor lookup, the retriever checks up to 32 authorized
candidates. It examines the first 16,384 UTF-16 units per passage in groups
of up to eight lines, normally within 700 units. A single longer line can
form a group on its own. Blank lines and common heading, function, fence
and branch markers reset the group. These are heuristics, so a group can
miss a multiline operation or contain unrelated statements.

The first two locally ranked hits stay ahead of the block promotions. Up to three
other passages can move forward when question terms or actions appear
together. An authorized model vote can subsequently change the order.
When an output budget forces clipping, the best block provides a local
anchor. The returned offsets and revision still refer to the original page.
This option leaves the separate model excerpt grant unchanged.

Check `sources[].routes` for `repository-blocks` and `stages` for the
same name when additional candidates qualified for block selection.

#### Rank authorized excerpts and inspect equivalent sources

A question-only plan cannot distinguish a passage that mentions an API from
one that answers the question. Use an optional second pass to rank short
excerpts from real results. This mode is for the primary repository wiki.
It makes one additional provider call per question and performs two local
searches. Neither search initiates network inference. Budget each call
separately and check the returned meters.

Start with a wider local pool. The neighbor option reserves up to four of the
candidate slots for preceding and following passages on the same live pages
as the two leading hits. Use at least 16 candidate slots and leave spare
queries. Neighbors enter after eight leading candidates, so use a wider pool
than the final answer. Each gets its own citation, not a merged quotation.

```javascript
// Reuse the local options above, with or without a question plan.
var pool = wiki.retrieve(question, Object.assign({}, options, {
  chunks: 14, maxInspected: 14, maxBytes: 64000, tokens: 16000
}))
```

Only after an operator confirms the destination and checks the public release
of the question, paths and excerpts, supply the approved subset. The example
uses `approvedEvidence` from `pool.evidence`. Do not automatically approve all
retrieved material. This API trusts its caller to check authorization and
freshness immediately before disclosure. Use a single repository when
comparing alternate sources. A read grant alone does not permit release.

```javascript
var item = { question: question, candidates: approvedEvidence }
// Set focus only after reviewing and approving the focused slices.
var approval = { operation: "rank", recipient: approvedRecipient, publicRelease: true, focus: true }
var response = MiniADiscovery.repositoryAssist(cfg, approval, [item])
var ranking = response.rows[0]
var overlap = MiniADiscovery.repositoryEquivalents(item, ranking)
var answer = wiki.retrieve(question, Object.assign({}, options, {
  repositoryRanking: ranking,
  chunks: 5, maxInspected: 5, maxBytes: 12000, tokens: 3000
}))
print(stringify(answer, __, ""))
```

Rank accepts one question and up to 14 candidates by default. To use the
experimental profile in the library, set `repositoryAdaptive: true` on both
retrieval calls, `chunks: 18` and `maxInspected: 18` on pool retrieval, and
`adaptive: true` and `focus: true` on the authorized rank grant. The
adaptive grant accepts up to 18 candidates. The library sends numbered
paths and prefix excerpts unless focus is enabled. Excerpts are capped at
700 UTF-16 units each. Above 14 candidates the cap becomes 9,800 divided by
the number of candidates, rounded down. The request remains subject to the
15,600-byte message limit. Reduce the list if it exceeds the limit. Use the
original local search when no candidates are approved or inference fails.
An empty order, stale vote or missing selection leaves the local order intact.
By default, the first three votes lead, followed by two lexical anchors.
With adaptive ranking the first two model choices lead, then a corroborating
passage when available, followed by the original lexical leaders. Overlapping
choices occupy a single slot. The `repository-corroboration` stage indicates
a literal fragment or a question-specific shared line on distinct pages of
the same project and snapshot. Check the returned citations, since output
limits and permission checks can still exclude a match.
Normal permission, revision, deduplication and output limits still apply.
Inspect `stages` for `repository-neighbors` and `repository-rerank`.

For long passages, a trusted caller can set `focus: true` on the rank grant.
This selects a contiguous window of up to 700 UTF-16 units using literal
question terms and extra weight for flags and identifiers. Adaptive focus
also considers control flow, assignments and escape sequences. The window can
include text beyond the prefix. Preview the actual slice with
`MiniADiscovery.repositoryRankExcerpt(row.content, question, true, approvedEvidence.length, grant.adaptive)` and
authorize its release to the selected recipient before ranking. The message
limit and citation boundaries stay the same.

Overlap indices are zero-based in the approved list. A `shared-answer` requires
a model-proposed verbatim fragment on both pages. A `shared-line` is a local
hint from a repeated line containing a question term. Check the context of
both citations before treating them as interchangeable. Neither designation
changes stored knowledge, replaces a citation, or counts as an exact hit on a
different page. Refresh the pool and ranking after indexing changes.

### Loopback gateway for identifier extraction

For the original identifier-only mode, omit `modelRecipient` and `searchHints`.
Configure a trusted loopback gateway that enforces the declared token limits
and zero cost before starting Studio or Wiki Manager.

```sh
export MINIA_DISCOVERY_WIKI_MODEL='{"url":"http://127.0.0.1:8124/v1/chat/completions","model":"local","inputTokens":2048,"outputTokens":128,"terms":[],"enforcedLimits":true,"zeroCost":true}'
```

Then explicitly switch model assistance on for a public Current wiki source.
A bounded prefix of each selected page may be sent, at most once per page,
within the shared call ceiling and run deadline. Preview does not send prose.
Only candidate identifiers present on the same cited line are accepted.
This is separate from the optional planner.

## Try a disposable example

From a checkout with OpenAF, oJob-common and Python 3, run

```sh
python3 -B tests/wikiDiscoveryEval.py examples/wiki-discovery.json
```

The example binds an ephemeral loopback port and uses temporary wikis.
The invoice mapping cites the manual. Reversing the direction or adding
a competing mapping returns `unknown`. Edit the example's scenarios to
test different source rows and questions. Each case accepts a fixture
policy of `documented`, `candidate` or `denied`. The last case must make
zero investigative calls. The candidate must remain unpublished. These
fixture policies cannot configure a live connection. Expected values stay in the
Python scorer. Only the inputs go to the replay. This is a deterministic
fixture with no live credentials or provider charges.

## Configure an isolated pilot

The gateway, fixed arguments and template examples below describe the
existing reviewed collection mode. For native MCP selection and dynamic
arguments use [autonomous exploration](#autonomous-exploration).

For the public profile only use permanently public identifiers with no retention or deletion
obligation. Everyone with file access can see snapshots, including after
revocation, expiry, refresh or correction. Ordinary search, backups and
Dream can copy a published page. Leave publication off when this is
unsuitable. Keep the profile and state in dedicated operator-only directories
outside the wiki and outside Studio allowroots. Use existing directories,
canonical absolute paths, and an administrator-controlled gateway. Do not
put credentials in the profile, arguments, goals, identifiers or results.

### Create a starter profile

Generate a profile with no sources. Its policy check passes and nothing external
is contacted, so it is a safe way to turn on the Discovery workspace before you
add reviewed gateways:

```sh
# Print a sample (YAML by default, format=json for JSON)
ojob utils/wikiDiscoveryProfile.yaml wikiroot=/data/wikis/main
# Write it (format follows the extension; existing files are never overwritten)
ojob utils/wikiDiscoveryProfile.yaml wikiroot=/data/wikis/main \
  store=/data/operator/discovery out=/data/operator/discovery-profile.yaml
```

The file is written `rw-------`. A missing store is created `rwx------` when its
parent exists. Without `store=` both go under `~/.openaf-mini-a/discovery/<wiki>/`.
The generator refuses paths inside the wiki. Keep both outside Studio allowroots too.
`mini-a wikiman=true` offers the same flow under **🧭 Discovery setup** when no
profile is configured. Studio **Settings → Discovery & ontology** shows why the
tab is off and lets you preview, copy or download a sample. The sample workflow only downloads a file.

### Point a process at the profile

Name the profile on the operator's command line with
`wikidiscoveryprofile=/abs/profile.yaml`, or set `MINIA_DISCOVERY_PROFILE`.
If both are set they must name the same file; otherwise startup fails with
`profile_conflict`. The argument is read only at startup by
`ojob mini-a-wiki-studio.yaml`, the `mini-a` console (including `wikiman=true`
and `wikidiscover=true`), `utils/wikiOps.yaml`, `utils/wikiDiscover.yaml`,
`utils/wikiDiscoveryMaintenance.yaml` and `utils/wikiDiscoveryWorker.yaml`.
`/set`, modes, web requests and worker APIs cannot change it. Child processes
(Studio workers and wikiman utility jobs) receive it as `MINIA_DISCOVERY_PROFILE`.

Profiles and `MINIA_DISCOVERY_CONNECTIONS` catalogs can be JSON (`.json`) or YAML
(`.yaml`/`.yml`). YAML is parsed with the YAML 1.2 core schema, so unquoted `no`
or `on` stay strings. Quote identifiers anyway. Anchors and aliases are refused
(`yaml_alias_denied`). Every other check (1 MiB limit, key allowlist, root match,
store and permission checks) is identical for both formats.

### Profile reference

The full JSON form looks like this.
The gateway and paths are illustrative. No endpoint is enabled by default.

```json
{
  "version": 1,
  "root": "/data/wiki",
  "store": "/data/operator/discovery",
  "audience": "public",
  "control": true,
  "defaultAccess": "rw",
  "publish": false,
  "calls": 4,
  "seconds": 30,
  "freshSeconds": 86400,
  "sources": [{
    "id": "docs",
    "domain": "billing",
    "url": "http://127.0.0.1:8123/mcp",
    "inventory": true,
    "readOnly": true,
    "enforcedLimits": true,
    "publicRelease": true,
    "perMinute": 4,
    "deny": ["approve"],
    "allow": [{
      "name": "lookup",
      "effect": "read",
      "kind": "metadata",
      "support": "documented",
      "lineage": "manual",
      "predicate": "mapsTo",
      "args": {"size": 1},
      "schema": {
        "type": "object",
        "properties": {"size": {"enum": [1]}},
        "required": ["size"],
        "additionalProperties": false
      }
    }]
  }]
}
```

The administrator must verify the gateway enforces the read-only subset,
field projection, authentication, fixed arguments, time, workload and output
limits **at the source**. Booleans record that review and cannot establish
server behaviour. Never enable a general query, command or mutation endpoint.
Use HTTP on literal 127.0.0.1 with an explicit port and one or more
path segments made of ASCII letters, digits, hyphens or underscores.
Redirects, query strings, user info and arbitrary headers are refused.
The default protocol is 2025-03-26. A connection can pin `protocol` to
`2024-11-05`, `2025-03-26`, `2025-06-18`, `2025-11-25` or `2026-07-28`.
The last uses server/discover and per-request metadata and routing headers.
Other versions use initialize. No downgrade retries occur. Inventory uses
paginated tools/list. Only JSON or a bounded, terminating event stream
with one JSON-RPC response is accepted. Session IDs issued at initialization
are confined to that inventory and its calls. The endpoint must expire
sessions. Discovery does not issue DELETE. Each
approved inputSchema must match the configured schema including property order.
Only exact administrator arguments are sent. The response must have
`structuredContent.rows` such as `[{"subject":"invoice","object":"x19"}]`.
Use `fields` with subject and object keys to rename those source columns.
Identifiers have 1–64 ASCII letters, digits, underscores or hyphens, starting
with an alphanumeric. Source names, domain and lineage are local identifiers.
Use the same lineage for copies of a document. Mark metadata documented only
when each returned pair is an explicit statement of the named predicate.
This does not prove execution. The profile is trusted for that distinction.

A masked template requires `kind=masked` and `maskedAtSource=true` on its
source. It accepts up to three already masked pairs. An aggregate requires
`kind=aggregate`, source minimumGroup at least five and a numeric count
at or above it on every row. Both remain candidates. A prohibited raw row
must never be sent by the server, even in a text block.

Limits include 16 sources, 32 inventory pages per source, 4096 tools overall,
64 KiB per response, 100 pairs per call and one active investigative batch
per wiki and store. Calls default to four per run, at most 64. Inventory
requests have separate limits. The deadline defaults to 30 seconds, at most
300. Local connection and read timeouts are at most three seconds each.
Wall time can exceed the deadline during I/O and cleanup. No client-side
guarantee can terminate a remote workload. Failed calls consume reservations.
There is no automatic replay of a source call. Keep one stable store per wiki.

### Investigate staged files before import

Use **Import → Source library → Explore with Discovery** or **Discovery →
Configure → Add source → Staged source**. **Prepare new source** opens the
same Studio acquisition form inside the editor. A sealed upload, extracted
ZIP, directory snapshot, Git revision, web page, caption track, S3 or Browse snapshot, or
captured MCP result can supply evidence. Discovery reads the staged bytes
locally. Repeating an investigation does not call the original tool or fetch
the origin again.

1. Choose a registration and revision. Enter exact relative files or folder
   prefixes and optional exclusions and extensions. An empty include list
   selects the eligible inventory. **Preview evidence** lists files in path
   order and reports exclusions and deferrals. Uncheck any files to omit.
2. Check the release and recipient permissions. For an ad-hoc upload,
   **Keep this ad-hoc source** retains it in the source library after import.
   **Prepare selected files** extracts text and stores a private snapshot
   under the sealed revision. It can run independently of a wiki import.
3. Validate and save the public profile with automatic publication disabled.
   Remove **Current wiki** for a staged-only run. For mixed investigations,
   select a semantic current wiki and authorized MCP tools and approve the
   exploration model. The same source is available in **WikiMan →
   Discovery setup → Sources**. For a session-bound MCP profile, prepare the selection in the same
   authenticated session. A different scope cannot reuse the snapshot.
4. Preview sources and start a run with a blank or directed goal. Review
   **Findings** and **Ontology**. Staged claims begin as candidates.
   Deterministic reads identify headings and explicit statements. Autonomous
   exploration can browse saved excerpts, search for literal text across files
   and compare passages with other authorized evidence.
5. Import separately when ready. A successful Studio write associates the
   source path with the resulting page and job. The graph offers that link
   while the page bytes still match. The citation continues to identify the
   original staged passage.

Each selection allows up to 50 files, 32 MiB of input and 4 MiB of extracted UTF-8 text.
The per-file limit defaults to 8 MiB. **Advanced options** can raise it to
32 MiB for Office files. Above 8 MiB the structured reader is mandatory.
Preparation is sequential. Reduce the selection if extraction exceeds the
limit. Include AsciiDoc dependencies explicitly. Only selected files can
supply includes. Office, PDF and RTF use Tika. Supported structured formats
use the installed oafp. A failed conversion stops preparation.

Vision defaults to zero calls. Set a ceiling of 1–8 and approve the displayed
recipient to describe images during preparation. This separate preparation
budget applies before run-level model limits. Successful image descriptions
are cached by revision, input digest, model settings and prompt. Recheck
the displayed recipient after changing the model configuration.

The initial read takes up to 32 contiguous excerpts of at most 800 characters per file.
Autonomous exploration can search the complete prepared text, including text
beyond this window. Each model decision can request one local read, up to 32
per investigation generation, within the existing call, token, time and cost
limits. The checkpoint holds up to 2,048 samples across all sources,
reserving 32 slots for targeted reads.
A search hit supplies one passage for a subsequent decision. Coverage can
remain partial even after targeted searches.

| Model request under `readresult` | Result |
|---|---|
| `{"op":"listFiles","start":0}` | Up to eight file IDs, paths and lengths |
| `{"op":"outline","file":0,"start":0}` | Up to eight heading offsets in the extracted text |
| `{"op":"listParts","file":0,"start":0}` | Up to eight Office part numbers, labels and offsets |
| `{"op":"readPassage","file":0,"start":30000}` | Up to 800 characters at the given offset |
| `{"op":"readAround","file":0,"start":30000}` | A window beginning up to 320 characters earlier |
| `{"op":"searchFiles","pattern":"order status"}` | First literal hit, optionally restricted by file ID and start |

IDs come from the selected inventory. Offsets are zero-based UTF-16 positions,
or list indexes for file and part lists. Only prepared text is searchable.

Select **Read Office documents by sheet, slide or section** to see part labels in
Preview. In Studio and WikiMan, enter comma-separated one-based ordinals
for each document or leave its field blank to read all parts. In API requests
use `"structuredOffice":true` and optionally `"officeParts":{"budget.xlsx":[1,3]}`.
Omit a file from the map for all parts. Empty arrays are rejected.
The parser requires Tika with `extractParts`. Citations keep the supplied part
labels, ordinals, text bounds and hashes. The outline is a heading index and
can include example headings.

Deterministic reads accept up to 16 headings and 100 statements per file.
They skip frontmatter, fenced examples and indented code. The run flags
partial coverage when it reaches these limits and omits evidence, including
when a later refresh reuses a partially read file. Review the file rounds
and the existing run-wide sample, call and token limits. Citations contain
the source ID, revision, relative path, original and extracted hashes, line
range, character bounds and passage hash. Converted documents use extracted
text coordinates. New caption snapshots retain timing when provided. MCP
snapshots identify the captured tool and projection. An image description
cites the generated text. No original PDF page, cell or timestamp is inferred
from flattened text.

**Review latest revision** compares the new selection with the pinned one.
Choose **Keep previous selections authorized** to preserve access to the
earlier evidence and allow incremental refresh. Save the profile, then refresh
the completed run with `incremental=true`. Unchanged files may reuse the prior
citation. The previous grant must reproduce the complete old policy, including
the model and MCP permissions. Other policy changes require a new run.
Up to eight preceding selections can be retained. Leaving retention unchecked
when preparing the same selection drops older grants from the new profile.
Validation and rollback check both the snapshot and the selected files.
Removing the registration,
losing a sealed revision or changing its bytes can invalidate historical reads.
Deleting a registration also removes its retained upload snapshots.

#### Prepare a selection from the CLI

List the registrations for the trusted Studio home and wiki ID using JSON
or SLON. Use canonical server paths.

```sh
ojob utils/wikiDiscoveryProfile.yaml wikiroot=/data/wikis/main \
  staged='{"home":"/data/studio","wikiId":"main"}'
ojob utils/wikiDiscoveryProfile.yaml wikiroot=/data/wikis/main \
  staged='(home: "/data/studio", wikiId: "main")'
```

Copy the returned source ID, revision and inventory checksum into the
selection. Preview it first and add `confirm=true` to prepare it.

```sh
ojob utils/wikiDiscoveryProfile.yaml wikiroot=/data/wikis/main \
  staged='{"home":"/data/studio","wikiId":"main","sourceId":"guide","revision":"<uuid>","inventory":"<sha256>","include":["docs"],"formats":["md","txt"],"maxFiles":10}'
ojob utils/wikiDiscoveryProfile.yaml wikiroot=/data/wikis/main \
  staged='(home: "/data/studio", wikiId: "main", sourceId: "guide", revision: "<uuid>", inventory: "<sha256>", include: ["docs"], formats: ["md" | "txt"], maxFiles: 10)' confirm=true
```

Add the returned `stagedSource` object to a source with `id`, `domain`,
`inventory: true` and `publicRelease: true`. Keep the profile outside the wiki.
Use `keep: true` for an ad-hoc registration. For vision, include `visionCalls`
and copy the preview's `vision.recipient` to `recipient` after review.
For a comparison, pass the previous `stagedSource` as `previous` and set
`retainPrevious: true` to continue authorizing it. Studio administrators
can use the same `selection` object with the managed profile actions
`stagePreview` and `stagePrepare`. Studio supplies the home and wiki binding.

Run `python3 -B tests/wikiDiscoveryStaged.py` with OpenAF and loopback
access for the disposable source, scripted model and revision checks.
With Playwright and local Chrome, run
`DISCOVERY_STAGED_TEST=1 python3 -B tests/wikiDiscoveryStudio.py`
to verify the picker, pre-import evidence and link removal after a page edit.


#### Standalone and scheduled Discovery

Use the local job for a private investigation without starting Studio.
The job uses the shared wiki audience with owner-only evidence, no publishing
and no model calls. The goal ranks local evidence. It prints findings to
standard output, so protect redirected output as well as the state directory.

```sh
ojob utils/wikiDiscovery.yaml wikiroot=/data/wiki source=./docs maxfiles=20 goal="Trace billing"
ojob utils/wikiDiscovery.yaml wikiroot=/data/wiki type=repository source=/data/repo ref=v1
ojob utils/wikiDiscovery.yaml wikiroot=/data/wiki source=./report.xlsx 'selection={"officeParts":{"report.xlsx":[1]}}'
```

#### File coverage and continuation

A completed job may have scanned only part of a file. Check `result.coverage.complete`
and the `fullyExplored`, `truncated` and `failed` file lists. Coverage describes the
bounded deterministic scan of extracted text. It makes no claim about semantic
recall, unselected files or model review.

For unchanged private inputs, repeat the standalone command with
`continuecoverage=true`. Keep the source, selection, goal, wiki and state
directory unchanged. Each invocation advances truncated files by one window
unless you set `coveragewindows` to an integer from 1 to 12. For example,
after the initial scan of the same input, run

```sh
ojob utils/wikiDiscovery.yaml wikiroot=/data/wiki source=./docs maxfiles=20 goal="Trace billing" continuecoverage=true coveragewindows=12
```

Check `coverage.complete` after each run. Each new window covers up to
25,600 UTF-16 units. Each continuation stops at 100 explicit statements,
16 headings per window (96 per file per invocation), or the existing deadline.
The operator can compare each round's `startOffset`, `nextOffset` and
`extractedLength`. The reader reconstructs fence state from earlier lines
without building arrays of all prior lines or sending more evidence to models.
The history ceiling remains eight refreshes, so large or very dense inputs
can still need partitioning. Changed files start from the beginning. These
options grant no model, publication, scheduling or approval rights.

#### IETF plain-text RFCs

For an IETF plain-text file named `rfc<number>.txt` with a matching masthead
and abstract, the deterministic reader recognizes titles, updates, obsoletions
and numbered normative and informative references with matching RFC and DOI
numbers. It also recognizes HTTP method, status class, cache directive, transfer
coding and frame definition headings, and selected direct protocol statements.
The reader limits this extraction to 192 candidate relationships per document
and prefixes up to 1,048,576 UTF-16 units. These are reviewable suggestions.
A bibliographic reference alone never establishes protocol use.

Use raw ingestion, V2 indexing and ontology reconciliation for the page view.
Reconcile an existing indexed wiki to rebuild its older projection. Standalone
Discovery uses sealed input text and its own review history. A new private
state directory allows a fresh comparison without changing completed runs.
Run `oaf -f tests/wikiRfcDiscovery.js` and `python3 tests/wikiDiscoveryCoverage.py`
for the RFC, reopening and large-cursor regression cases.

The default workspace is under `~/.openaf-mini-a/investigations`. Set `state`
to a dedicated empty private directory outside the source and wiki. Use a
process with no other Discovery directory or profile configured. A repeat
invocation with the same options refreshes changed inputs. For WikiMan,
choose owner or shared audience and disable publication before preparing a
private source. A private grant requires local owner authority.

For scheduled acquisition, save a JSON policy owned by your account with
mode 0600 or 0400. Use an existing scheduler to invoke
`ojob utils/wikiDiscovery.yaml schedule=/private/policy.json` periodically.
Each invocation makes at most one pass. The interval is measured from the
last attempt. An early invocation returns `not_due`.

```json
{
  "wikiroot": "/data/wiki",
  "state": "/private/billing-discovery",
  "type": "local",
  "source": "/data/incoming",
  "selection": {"include":["billing"],"formats":["md","txt"],"maxFiles":20},
  "intervalSeconds": 3600,
  "maxGrowthBytes": 262144,
  "goal": "Trace billing"
}
```

The policy authorizes changed and new files matching both lists. Growth is
measured in selected input bytes since the last completed run. Deferred files,
empty selections and excess growth stop activation. Acquisition can stage
additional source files subject to Studio limits. The grant covers only the
selection. Keep the workspace private. Unchanged runs still validate the saved
snapshot. After eight retained refreshes, the next change stops before replacing
the registered source. Use a new workspace for further changes or a new policy.

Supported types are `local` (file or folder), `repository` (local Git or
[configured HTTPS](WIKI-STUDIO.md#git-repository-revisions)), `web`, `youtube`
(with `lang`), `s3` (bucket URI) and `s3browse` (endpoint URL). For S3 supply
`remote` with optional endpoint and region. For Browse supply browser URL,
mount and prefix in `remote`. Credentials come from `MINIA_INGEST_ACCESS_KEY`,
`MINIA_INGEST_SECRET` or `MINIA_INGEST_AUTHORIZATION`. Scheduled runs never
invoke MCP tools or vision. Run `python3 -B tests/wikiDiscoverySources.py`
for disposable local Git, loopback Browse, Office and schedule checks.

### Review a Studio import

Studio can use an existing imported Markdown page as evidence without
contacting the original provider again. Use a writable local wiki, an admin
session and the public profile above with `control` enabled. For a local-only
pilot, replace the example gateway entry in `sources` with this entry.

```json
{
  "id": "manual",
  "domain": "billing",
  "inventory": true,
  "publicRelease": true,
  "studioImport": {
    "home": "/data/operator/studio",
    "wikiId": "fixture",
    "sourceId": "guide"
  }
}
```

Use the canonical absolute `studiohome` outside the wiki, the registered wiki
ID and the retained source ID from **Import → Source library**. Keep the
Discovery store separate from Studio state. This grant uses inline profiles.
The optional `MINIA_DISCOVERY_CONNECTIONS` catalog accepts remote connections
only. Changing a profile invalidates previous run scopes. Restart Studio if
you changed its environment and reopen the wiki after editing the profile.

1. Choose **Review for Discovery** on the source or its completed import.
   Pick one page from the current revision. Studio checks the original import
   job, wiki identity, inventory checksum and page hash. A preview, a discarded
   ad-hoc source or an import without a retained write receipt cannot qualify.
2. Read the numbered text. Select only statements the page explicitly supports,
   such as `Invoice maps to Orders.` or `Review precedes Payment.` These
   document what the imported page says. They cannot establish runtime
   behaviour. For prose such as “Payment may require verification”, choose
   **Add a tentative relationship** and enter its line, `Payment`, `requires`
   and `Verification`. This remains a candidate. Nothing is preselected.
3. Enter a self-reported reviewer ID and keep or edit the generated run ID. **Approve for
   Discovery** saves a local receipt. Studio opens Discovery with that run
   and source selected. Choose **Preview sources** and check for
   `manual/document` under **Available reads and exclusions**.
   Choose **Start discovery** and confirm to collect evidence.
   Keep the source selection to avoid contacting other configured sources.
4. Choose **View evidence** on the run overview. Each finding shows its
   line and reviewer. Expand **Evidence details** for the revision and
   **Inspect import job**. If publication
   is enabled, documented claims can appear on a separate page linking back
   to the import. The imported page stays unchanged.

The same flow applies to retained imports from uploads, ZIPs, server
directories, webpages, captions, S3, oJob Browse and MCP results that wrote
Markdown through `ingest.run`. Cross-wiki Absorb jobs are outside this flow.
Limits are one page per source per run, 64 KiB per page including frontmatter,
100 selected lines including at most one tentative annotation and 4 MiB per
Studio registration. A profile can lower the page and line limits through
`maxResponseBytes` and `maxRows`. A document read consumes one call.

Use permanently public identifiers, page paths and reviewer IDs only. The
receipt pins the selection to its source, revision, page bytes and profile.
Changing those bytes, replacing the source or deleting the registration
blocks subsequent Discovery reads of the run. Review a fresh import under
a new run ID. Remove the profile grant to disable this integration. Existing
Markdown, backups and exports persist after revocation.

Run `DISCOVERY_IMPORT_TEST=1 python3 -B tests/wikiDiscoveryStudio.py` from
the checkout with OpenAF, Node, Playwright and local Chrome available.
The test uses disposable files and a local Studio server. Set
`DISCOVERY_SHOTS` to an existing directory to save browser captures.

### JDBC metadata

The [database MCP](../mcps/README.md#mcp-db) can serve as the local
gateway itself. Start it with `metadataonly=true`, one literal schema
and an explicit list of tables. The server and Discovery grants are
independent. Never point Discovery at the regular SQL endpoint.

For example, after reviewing the database account, timeouts, table
scope and publication audience, replace the example entry in the
profile's `sources` array with the following object. This example assumes
an isolated machine and permanently public demo identifiers. Use a distinct
source ID for each database and schema. Keep `calls` at four or above for
all four reads. Remove any unwanted rules to narrow the investigation.

```json
{
  "id": "harbor",
  "domain": "commerce",
  "url": "http://127.0.0.1:8123/mcp",
  "inventory": true,
  "readOnly": true,
  "enforcedLimits": true,
  "publicRelease": true,
  "maxRows": 100,
  "allow": [
    {
      "name": "db-tables", "predicate": "type", "lineage": "jdbc",
      "kind": "metadata", "effect": "read", "support": "documented", "args": {},
      "schema": {"type": "object", "properties": {}, "additionalProperties": false}
    },
    {
      "name": "db-columns", "predicate": "columnOf", "lineage": "jdbc",
      "kind": "metadata", "effect": "read", "support": "documented", "args": {},
      "schema": {"type": "object", "properties": {}, "additionalProperties": false}
    },
    {
      "name": "db-foreign-keys", "predicate": "references", "lineage": "jdbc",
      "kind": "metadata", "effect": "read", "support": "documented", "args": {},
      "schema": {"type": "object", "properties": {}, "additionalProperties": false}
    },
    {
      "name": "db-column-links", "predicate": "mapsTo", "lineage": "jdbc",
      "kind": "metadata", "effect": "read", "support": "documented", "args": {},
      "schema": {"type": "object", "properties": {}, "additionalProperties": false}
    }
  ]
}
```

In Studio choose **Discovery → Preview sources** and check for four eligible
tools. Start the run and open **Findings → Advanced options**. Enter
`references` under **Predicate** and choose **Search findings**. All four tools
share the same catalog lineage. A foreign key documents a schema relationship.
It cannot establish application use, workflow order or actual row values.
These live reads have no revision feed. Refresh after schema changes.

Run `python3 -B tests/mcpDbDiscovery.py` from the repository root for a
disposable H2 example using this contract, both MCP transports and the real
Discovery service. No model or external database is needed.

### Enforce a single-use read at the gateway

Keep `enforcedLimits: true` only for an independently reviewed gateway
that enforces fixed limits. For a participating gateway use
`"enforcedLimits": "lease-v1"`. It must advertise
`capabilities.experimental["mini-a/readLease"] = 1`. Every tools/call
carries `params._meta["mini-a/readLease"]` with a unique id, absolute
`until` in epoch milliseconds, one call, zero tokens and cost, maximum rows
and responseBytes. Refuse reused IDs, reserve before dispatch, terminate
work before expiry and enforce output limits before sending. Return
`result._meta["mini-a/readUsage"]` with the matching id, calls, tokens
and cost. A stale receipt discards the result and consumes the reservation.
The handshake and receipt enforce agreement. They cannot establish that
an untrusted endpoint obeyed the contract. Keep both clocks synchronized.
Run `python3 -B tests/wikiDiscoverySession.py` for the disposable Git reader
and `python3 -B tests/wikiDiscoveryOpenAF.py` for inventory without grants.

## Coordinate independent reads

Use `python3 -B tests/wikiDiscoveryWorkers.py` from the checkout for a
disposable example with two gateways, two worker jobs and a coordinator.
It checks the same cited mapping in four modes and prints mode, repeat,
elapsed milliseconds, peak reads, MCP requests, signed body bytes,
checkpoint bytes, source result bytes and coordinator traffic bytes.
Run `python3 -B tests/wikiDiscoveryWorkerFaults.py` for denial and recovery.

Only the coordinator can ask questions, rank approved templates, decide
whether the evidence supports an assertion or publish. Each job is a
deterministic verifier of one named metadata template. A child cannot run
a general goal. It has zero model tokens and zero model spend. Source
charges remain unknown. Use only gateways with independently enforced
limits and authorised costs. A hash binds the same reviewed source contract
on both sides. The worker keeps the MCP endpoint, credentials and enforcement
local. Changing either contract invalidates the grant.

* Set top-level `concurrency` to 1 through 4 (default 1). The coordinator
  reserves at most one batch per wiki and one child per source in that batch.
  It stops filling a batch at a repeated endpoint or a budget boundary.
  Ordinary local sources can run concurrently. A source with a `worker`
  descriptor always goes to that worker, including at width one. A mix
  uses both routes. Missing capabilities, denial or a partition never
  trigger reassignment. Use one stable identity per physical source.
* Top-level `workload` caps reserved row slots (default 100 times calls,
  maximum 6400). `responseBytes` caps reserved investigative source bodies
  (default 65536 times calls, maximum 4194304). Each reservation charges
  one call and the source's full maxRows and maxResponseBytes. Status
  reports reserved limits, accepted rows and measured source bytes where
  available. Inventory and worker envelopes have separate bounds. Traffic
  counts coordinator JSON bodies, excluding worker-to-gateway traffic.
* Both ends enforce perMinute (default 64). Failures halve the soft rate,
  successful calls restore one slot each. After one or two consecutive
  failures the source waits one or two seconds. Three or more open the
  circuit for 60 seconds. Skipped calls require a later investigation.
  An ambiguous dispatch holds capacity until the original deadline.
  Only a receipt lookup can retry, once with the same lease. Pending and
  completed receipts live in the worker store's window file. Expired
  entries are pruned on the next admitted verification. Protect that
  directory like the coordinator store.

### Configure a dedicated worker

Use separate private profile files, existing scratch roots and stores.
Start with a single inline public source from the profile format above.
Only permanently releasable metadata is eligible, with up to 64 approved
templates. Do not send private, masked or aggregate data. On the worker
keep the source URL and add these top-level settings, omitting planner,
concurrency and approval settings.

```json
{"agent":{"id":"alpha","zone":"publicTest"},"control":false,"publish":false}
```

On the coordinator copy the same source contract, including ID, domain
and nested key order. Replace its URL with the following source field.

```json
{"worker":{"id":"alpha","zone":"publicTest","url":"http://127.0.0.1:8124/discovery"}}
```

Set MINIA_DISCOVERY_PROFILE independently in each process. Provision
MINIA_DISCOVERY_TOKEN_alpha on both sides with the same dedicated random
secret (32 to 256 characters). Never put secrets in job arguments.
Start the worker with `ojob utils/wikiDiscoveryWorker.yaml onport=8124`.
Use the usual coordinator preview before start. The listener accepts only
loopback POST requests to /discovery. HMAC authenticates both directions
and does not encrypt data. For separate hosts use an administrator-managed
authenticated encrypted tunnel and synchronised clocks. No direct WAN
listener, general worker route or production deployment was tested.

To roll back, drain active leases, stop the dedicated jobs and remove the
keys. Restore the original coordinator profile and its matching store
snapshot together. Keep the publication receipts and protected Markdown.
Do not downgrade a running batch or turn a denied remote grant into a
local connection. Use a new run ID after a scope change.

## Run a single investigation

For a self-contained demonstration from the checkout run
`python3 -B tests/wikiDiscoveryAcquisition.py`. It prints the actual
cited Markdown and the gap report from disposable runs. It also opens
a loopback test MCP for the coverage comparison. No model is necessary.

A documentation MCP can use the existing metadata contract above. For an
existing wiki page or a local manual add an inline source like the following
to the profile's `sources` array. Use inline sources without the remote-only
connection catalog. Only an administrator can bind paths or release data.

```json
{
  "id": "guide",
  "domain": "billing",
  "inventory": true,
  "publicRelease": true,
  "document": {
    "path": "/data/wiki/Guide.md",
    "sha256": "7502b6d4dc28aa2c6092ec3db0fa40f763b09fe8c0448a3b1d9b2aab6070f645",
    "lineage": "guide",
    "lines": [4],
    "reviewer": "editor"
  }
}
```

The example digest covers exactly these four UTF-8 lines with LF separators
and no final newline.

```text
feature: invoiceLines emits id 42
catalog: invoiceLinesArchive contains id 42
schema: z17 references parent
manual: invoiceLines maps to z17
```

Review the actual file and pin its SHA-256 and one-based evidence lines.
Only use trusted parent directories and canonical, non-symlink absolute
paths. Only `.md` and `.txt` up to 65,536 bytes are supported. The whole
file must be permitted for local processing. The digest covers all bytes.
Only selected lines can produce observations, up to 100 per file. The
parser accepts two identifiers joined by `maps to`, `precedes`, `requires`
or `is a`, with optional list bullet, `manual: ` prefix and final period.
Additional declarations appear in [Query the typed ontology](#query-the-typed-ontology). It ignores other prose. Do not select example lines or hypothetical rules.
The mapping records documentation, never proof of a runtime database read.
Preview lists the source without reading the document. Each acquisition
uses one read slot. Subsequent local integrity checks rehash the document
separately. A changed document blocks access to the affected run. Review
and repin before using a new run ID.

For an external manual omit `reviewer`. Setting it requests a reviewed
companion link only for a public, flat wiki Markdown page with publication
enabled. The new snapshot cites the exact revision and line. The receipt
records the supplied reviewer label, path, digest, generation and claim
IDs. The original page remains untouched.

To extend an existing page with a specific reviewed set of facts, collect
with publication off first. Review the documented claim IDs from query.
Choose a new run ID. In the target page place a single line of the form
`[Discovery](discovery-<hash>.md)`, where hash is the first 20 lowercase
hex digits of SHA-256 of the UTF-8 run ID. Pin the resulting page bytes
and enable publication in a separate profile with this top-level object.
Replace all placeholders with reviewed values.

```json
{
  "enrichment": {
    "page": "Guide.md",
    "sha256": "<64 lowercase hex digits>",
    "runId": "reviewed",
    "reviewer": "editor",
    "assertions": ["<reviewed claim ID>"]
  }
}
```

The profile permits only this run. The new page links back. Its receipt
records the target revision, reviewer and assertions. A missing link,
changed page or different claim set prevents publication. Review labels
are administrator attestations. No automatic edit or overwrite of a human
page occurs. Run `python3 -B tests/wikiDiscoveryEnrichment.py` for a complete
example including a revision conflict.
For gateways with `recheckSeconds`, publication re-lists the source outside
the writer lock and quarantines mismatched or unavailable revisions.
Other gateways provide point-in-time observations only. An interrupted
commit can require another metadata inspection on repeat start.

Use `discoverygoal` (up to 512 characters) and `discoveryintro` (up to
4096) on the shortcut, or `goal` and `introduction` in start parameters.
Both are optional. Only terms matching configured labels or permitted
planner terms influence selection. The introduction stays local. Raw
guidance is excluded from new checkpoints. Shell history may retain it.
Keep all operator inputs free of sensitive data.

Within a priority tier the queue selects one representative of each
domain, predicate and read kind before repeating. Each round reports
`added` observations and provisional `gained` and `lost` documented claims.
Only `verified` at completion accounts for unchecked rivals. Current
queries also check freshness and corrections. A pause with
`reason=declining_gains` follows three consecutive successful rounds
without new support once representatives have been explored. Set
`stallRounds` in the profile to an integer from 1 to 64 to tune that
window. Resume retains the original deadline and resets the window.
To extend a completed, call-limited run before its deadline pass a higher
`calls` to resume within the administrator cap. This requires re-inventory
and is disabled for approval queues. After expiry use refresh.

Use `discoveryinteractive=true` on the shortcut in a terminal to review
a pending queue and answer a gap. Only an explicit `yes` resumes a queued
run. Press Enter at the focus prompt to defer, or enter `/back` to leave
the question pending. Without a terminal, pending work remains available
through status. For unattended deferral pass `"defer":true` to start or
refresh. To defer an existing question send the same parameter to clarify.
A clarification with a goal changes ranking only. It cannot grant access
or supply evidence. Repeated refreshes suppress the same deferred question.
Changed evidence can open a new question. A zero-context run with no
evidence reports `no_evidence` and asks once for a mapping or manual.
Starting discovery never enables session capture, scheduling or Dream. See [maintenance](#maintain-a-discovery-run) for separate opt-ins.

## Inspect policy and inventory

Use the local process's profile (`wikidiscoveryprofile=` or `MINIA_DISCOVERY_PROFILE`). For an administrator
catalog set `MINIA_DISCOVERY_CONNECTIONS` to a separate canonical, absolute
JSON file outside the wiki. Use the same file access restrictions as for the
profile. The [example catalog](../examples/wiki-discovery-connections.json)
shows one connection. Use a copy with your reviewed test gateway and policies.
The example port is illustrative. The following profile selects its ID.

```json
{
  "version": 1,
  "root": "/data/wiki",
  "store": "/data/operator/discovery",
  "audience": "public",
  "control": false,
  "publish": false,
  "sources": ["docs"]
}
```

With a catalog, only exact connection IDs are accepted. Each must resolve
once. Keep the ID, remote type, URL and discovery restrictions together in
the catalog. Use an empty allowlist for inventory only. Credentials,
commands, executable plugins, custom authentication headers and arbitrary
endpoints are unsupported. No Studio plugin or ambient agent connection
is automatically trusted. Without a catalog the inline administrator
profile above remains supported. A request cannot supply a profile path,
URL, schema, new selector or tool argument. Start a new run after a binding
or scope change.

```sh
ojob utils/wikiDiscover.yaml discoverypolicy=true discoverycalls=1
ojob utils/wikiDiscover.yaml dryrun=true
ojob utils/wikiOps.yaml operation=discovery.policy wikiroot=/data/wiki params='{"calls":1}'
```

On the checkout session shortcut use `wikidiscover=true` with
`discoverypolicy=true` for offline settings or `dryrun=true` for inventory.
Policy inspection takes precedence if both are requested. Omit both only
when starting an investigation. WikiOps also accepts `params='(calls: 1)'`.
With the JS runner below use `runner.execute(runner.spec("discovery.policy", { calls: 1 }))`.
Substitute discovery.preview for the bounded inventory. The same operations
are available from the local console, WikiMan and the Studio administrator tab.

* Policy reads local configuration only. It reports the active audience,
  whether this caller can control runs, configured templates and limits.
  It cannot establish that the gateway implements its declared restrictions.
* Preview performs initialize, notifications/initialized and tools/list.
  Per-source summaries count descriptions, bounded schemas, fields, missing
  configured names and exclusions by reason. Descriptive-only counts
  include write-shaped or unsafe capabilities. No remote text, raw schema,
  hidden tool name, credential, argument or URL is rendered. The eligible
  list contains approved identifiers only. A partial inventory is discarded.
  Preview has zero investigative calls, model calls and wiki writes.
* With no approved templates, use preview to inventory the connection.
  The default hides all unapproved names. Only if the gateway guarantees
  all non-denied tool names can be disclosed to the profile audience,
  add `"inventoryNames":true` to that source. This also requires the
  matching public or owner release. The preview can then show at most
  128 non-denied identifiers across sources, property counts, description
  presence and classification. The truncated count covers additional
  eligible identifiers for display. Only ASCII letters, numbers, underscores,
  hyphens and dots are supported, starting with a letter or number, up to 64
  characters. These labels carry no authority and do not enter the planner
  or run checkpoint. Start with no safe tools stops with no_safe_tools.
* `calls` or `discoverycalls` can reduce the configured ceiling. A larger
  value fails. The preview estimate ranges from zero to the smaller of the
  effective cap and eligible reads. Model reservations are upper bounds.
  Source cost remains unknown. Traffic counts JSON body bytes processed,
  excluding HTTP headers and bodies discarded before reading.
* Keep `allowedFields` narrow. The subject and object columns must both
  be permitted. Aggregates also need count. `collection` selects a named
  array in structuredContent and defaults to rows. For example, the
  shipped catalog expects `{"structuredContent":{"docsItems":[{"feature":"invoiceLines","tableId":"z17"}]}}`.
  Only the two approved identifiers enter observations. The gateway must
  withhold prohibited rows and columns before transfer.
* `maxRows` can lower the 100-row ceiling and never raises the three-row
  masked sample cap. `maxResponseBytes` lowers the 65536-byte ceiling for
  inventory and investigation. Oversize replies are discarded in full.
  For an oversized adaptive MCP read, Studio shows the measured reply size
  and the per-call limit. Discovery charges the excess bytes to the run and
  can ask the model to request fewer fields or items, use a smaller page,
  or finish with existing evidence. This uses the same correction and run
  budgets. An oversized write receipt leaves the outcome uncertain and
  stops exploration. Check the external system before starting another run.
  `perMinute` caps investigative reads. Inventory has separate bounds.
* Omitted `retention` remains `permanent`. Set `none` to block collection.
  Unknown strings also deny collection. A numeric lifetime in seconds
  (1 through 31536000) requires an isolated owner profile without workers,
  assistants, models, maintenance or publication. The shortest configured
  lifetime covers the entire run, including history, corrections and
  derived answers. Refresh cannot extend it. Record the current generation
  and `retainUntil` from status before expiry. All reads then fail with
  `retention_expired`. A confirmed owner cancel with that exact generation
  after expiry compacts the run to a replay-prevention tombstone. This
  removes corrections too. Read operations never delete files. For an
  erasure deadline use independently expiring storage including backups,
  temporary files and logs. Otherwise decline the source. Run
  `python3 -B tests/wikiDiscoveryRetention.py` to exercise these boundaries.
* With single-recipient catalog planning, set both `planningModel` and `planningUrl` on
  consenting sources to the exact approved recipient. Without a match
  that source cannot contribute to a planner request.
* Input schemas are pinned including property order. Inspection stops at
  depth 8, 256 values, 64 keys or items per container and 2048 characters
  per string. References, patterns and defaults are unsupported. Arguments
  must be fixed, declared, flat identifiers, numbers or booleans. A
  destructive or explicitly non-read hint can veto a call. A positive
  read hint grants nothing. Generic command and tool dispatch are excluded.

For a reproducible local exercise run `python3 -B tests/wikiDiscoveryInventory.py`.
It creates two disposable SQLite databases, read-only MCP views, profiles
and ephemeral listeners. It also checks the shipped catalog with its URL
rebound to a local test port. See the [phase 1 results](WIKI-DISCOVERY-REPORT.md#phase-1-inventory-and-authorization).

## Operate

Use the dedicated job from this checkout. Only a configured defaultAccess of
rw and control true permit an implicit writable start. Otherwise pass
`wikiaccess=rw` explicitly. A matching installed package exposes the same
job as `mini-a wikidiscover=true` and accepts `dryrun=true` for preview.

```sh
ojob utils/wikiDiscover.yaml dryrun=true
ojob utils/wikiDiscover.yaml
ojob utils/wikiOps.yaml operation=discovery.status wikiroot=/data/wiki
ojob utils/wikiOps.yaml operation=discovery.query wikiroot=/data/wiki params='{"question":"What does invoice map to?"}'
```

For programmatic use load `js/wiki/mini-a-wikiops.js` from the package.
Construct `new MiniAWikiOps({ wikiroot: root, wikiaccess: "ro" })`, call
`runner.spec("discovery.query", { subject: "invoice" })` and pass the result
to `runner.execute(spec)`. Writes require rw and a second argument
`{ confirm: true }`. The generic job accepts JSON or SLON in params and
requires `confirm=true` for writes. For example, `params='(runId: trial)'`
selects a fresh named run. The default ID is `default`.

| Operation suffix | Use |
| --- | --- |
| policy | Inspect effective settings and local restrictions offline. |
| runs | List saved runs for the current wiki and profile, newest first. Each entry includes a revision and a deletion restriction when applicable. |
| delete | Supply an explicit runId and its revision from runs. Permanently remove the confirmed run and all its snapshots, retaining an ID reservation. |
| preview | Inspect eligibility, skipped sources and call ceiling without investigation or writes. |
| assess | Score the need for a starting ontology from local pages. Accepts goal, focus and sources. |
| start | Optional goal, focus, introduction, deferral and a reduced calls ceiling. A repeated ID returns the existing receipt unless createOnly is true, as in Studio. |
| status | Inspect budget, deadline, observations, pending questions and publication. |
| pause, resume, cancel | Use another process while a call is running. Pause allows an in-flight reply to finish. Cancel discards it. Resume keeps the original deadline. |
| redirect, clarify | Set goal and optionally calls for an active queue. Clarify can also defer a question. Use refresh for a new investigation. |
| refresh | Full or incremental recheck, or saved evidence review with `reprocess` and `revision`. Uses a new budget and retains up to eight prior generations. |
| query | Filter by domain, source, subject, predicate, object, id or evidence. Use offset and limit for paging and asOf for epoch milliseconds. |
| correct | Provide claim ID, reviewer and proposed identifier value to quarantine a claim. |
| review | Provide claim ID, reviewer and decision dismissed or sustained. A sustained dispute stays quarantined. Reviewer names are operator-supplied. |
| history | List generation times, corrections and claims. |
| export | Choose format json, graph, markdown, jsonld, rdf (N-Triples) or turtle. Use the JS result's data field for machine-readable output. |

Question patterns include “What does invoice map to?”, “What follows submit?”,
“What precedes submit?” and “What requires submit?”. Only an unambiguous
documented answer includes a citation. An unknown response can still contain
candidates for review. The STDIO job `mcps/mcp-wiki-discovery.yaml` binds
wikiroot and runid at startup and exposes only consult-evidence. It grants
no operational authority.

### Operator interfaces

The local console accepts `/wiki discovery status` and other suffixes with
optional JSON or SLON. WikiMan shows Discovery with a configured profile.
The guided form asks for run-specific inputs and supports `/back`. Enable
Advanced options for arbitrary operation parameters. The dedicated job and
the `wikidiscover=true` shortcut accept `discoveryoperation` and
`discoveryparams`. An explicit write needs `confirm=true`. With no operation,
the existing single-switch start and interactive approval flow are unchanged.
`dryrun=true` forces preview and `discoverypolicy=true` forces offline inspection.

For a configured fixture with source ID `docs`, inspect a subset and
start a named investigation with a lower call ceiling.

```sh
ojob utils/wikiDiscover.yaml discoveryoperation=preview discoveryparams='{"sources":["docs"]}'
ojob utils/wikiDiscover.yaml discoveryoperation=start discoveryparams='{"runId":"trial","sources":["docs"],"calls":1}' confirm=true
ojob utils/wikiDiscover.yaml discoveryoperation=query discoveryparams='(runId: trial, subject: invoice)'
ojob utils/wikiDiscover.yaml discoveryoperation=history discoveryparams='{"runId":"trial"}'
```

A nonempty `sources` array narrows the approved inventory. Omission selects
all sources on a new run and keeps the previous selection on refresh.
Use full refresh to replace or expand the selection with already configured
IDs. It inventories again, applies the current limits and observes any
approval requirement. Previous generations remain available through
history. Selection is a work filter. It cannot revoke historical access.
Changing administrator grants or adding a connection to the profile
invalidates the old scope. Preview again and start with a fresh ID.
Redirect ranks remaining tasks. Refresh accepts new context. Resume checks
the queue and ceilings before increasing an eligible call budget.

In [Wiki Studio](WIKI-STUDIO.md#discovery), open **Discovery** on a matching public
wiki with an administrator session. The **Run** selector opens the newest run by
default. **New run** generates an ID, with a custom ID available under
**Advanced options**. **Delete run** removes only finished or cancelled
runs without active dependencies. Published Markdown, import approvals and
downloads remain. Deleted IDs cannot be reused in the same wiki store.
The single-run STDIO servers do not expose listing or deletion.

- **New run** opens the source picker. On a saved run, choose **Sources** to
  see the local profile. Select sources, optionally enter a goal
  and choose **Preview sources**. Review eligible reads, exclusions and limits.
  Choose **Start discovery** and confirm. Changing the selection clears the preview.
  When a permitted model is available, expand **Goal suggestions** and choose
  the **Goal model**. **Suggest goal** makes one
  separate request to the selected `OAF_LC_MODEL` or `OAF_MODEL`. The request
  allows up to 2,048 output tokens including reasoning, subject to any lower
  provider setting. The editable goal is limited to 512 characters. Studio shares
  the selected IDs, kinds, domains, wiki scope, tool names and write permissions.
  It reads no pages and calls no MCP tools. **Use goal** replaces the draft
  without starting a run or changing the investigation model.
- **Run overview** shows progress, findings and calls used. Answer or defer
  pending questions here. Expand **Investigations and provisional gains** for
  changes by round. Calls per current fact includes failed calls. Reused
  evidence may contribute facts without new calls. Prices are unknown.
  Use **Resume run** for paused work. If the run reached a reduced call limit
  and is still eligible, raise **New maximum calls** before the deadline.
  When the queue is exhausted, use **Refresh evidence** to check for changes
  or **New run** to investigate another goal.
  **Incomplete** means exploration stopped after an unresolved error. Expand
  **Investigations and provisional gains** to see which call failed. Discovery
  can ask the model for up to two corrections per generation within the original
  limits. A correction can choose another tool or different inputs. Failed
  requests are never replayed automatically, and their errors are excluded
  from evidence. Check for external changes before rerunning a write.
- **Findings** lets you browse claims or ask a question. Choose the **Evidence**
  layer for citations or **Uncertain claims** for hypotheses and disputes.
  **Advanced options** holds filters, workflow lookup and JSON parameters.
- **History** lets you inspect earlier generations, expand a claim to propose
  a correction or review a pending one.

Use **Actions** to manage the run, check permissions or download documented
results to the browser. During a run you can pause or cancel the displayed
generation. Switching views stops polling and leaves server work running.
Return to **Run overview** with the same ID. Cancel the run explicitly to
discard an outstanding reply. Closing the HTTP request cannot retract
a dispatched call. Avoid overlapping Studio maintenance.

The `revision` from history is checked under the
writer lock. On conflict reload history before deciding. Older API callers
can omit this field. By default reviewer names are self-reported. For a dedicated operator
process, have the trusted launcher set `MINIA_DISCOVERY_REVIEWER` to that
operator's identifier. Mismatching names are denied and matching records
are marked bound in history. Do not share that process among operators.
The binding identifies the process principal and does not authenticate
the human holding a shared Studio token. Published pages retain their bytes.

In Graph choose **Explore discovery evidence**, or use **Findings** in Discovery.
Filter before paging with `view=ontology` and `layer` set to `conceptual`,
`technical`, `functional`, `cross-source`, `uncertainty` or `evidence`.
Omit layer for all predicates. Evidence expands observation details.
Use As of for epoch milliseconds. Follow an edge to its target scope
at the same time or open a hash-checked Graph V2 document reference.
Only the discovery view queries claims. Ordinary graph IDs are unchanged.

### Review findings after a run

In **Wiki Studio → Discovery**, select a completed run and open **Run overview →
Review findings**. WikiMan offers a review after **Start**, **Resume** or
**Refresh** completes in the standard menu. To return later, choose
**Discovery → Review findings** and select a completed run.

1. Choose **All pending** or a category, then a limit of 5, 10 or 20 questions.
   Studio starts when you select **Start guided review**. A claim can have
   several decisions, such as a run opinion and a wiki-wide proposal.
2. Check the relationship direction, source and counterevidence. **Inspect
   full evidence** shows the original records. Reading findings and saving
   decisions use local evidence. Online follow-ups have a separate confirmation.
3. Choose an answer and confirm it. **Skip** leaves the question open and
   counts toward this session's limit. End the review or go back at any time.
   Previously confirmed decisions stay saved.
4. Check the updated assessment. If you filtered the session, choose **Review
   more** in Studio or reopen **Review findings** in WikiMan. Use **Suggestions**
   for wiki edits and **Investigations** to follow up on missing evidence.

Pending corrections and conflicts receive priority. The ordering also uses
shared endpoints, matches with saved goal terms, counterevidence and estimated
confidence when available. It is a heuristic. The queue is rebuilt after
each decision and can finish before the selected limit.

| Choice | Effect |
| --- | --- |
| Agree, disagree, same or different entity, more evidence needed, or unsure | Save an attributed opinion and optional note of up to 500 characters for this generation. Revisit it under **Reviewed** or inspect **History**. Opinions guide the live ontology and investigation order. They cannot establish proof or change published pages. |
| Propose corrected identifier | Challenge the claim immediately. A pending correction can be sustained or dismissed. Sustaining keeps the original disputed without asserting the proposed value. |
| Adopt, add, suppress or dismiss a suggestion | Apply the [wiki-wide suggestion rules](WIKI-INTEGRATION.md#review-suggestions) with a reviewer and reason. Adoption is manual. Dismissing a suggestion leaves its relationship alone. |
| Merge entities or keep separate | Resolve a shared identity across **all** listed wiki pages. This is separate from giving an opinion on a possible match in the run. |
| Approve, defer or dismiss investigation | Update the queue. Approval requires an eligible grant and makes no calls. |
| Run targeted follow-up | Confirm the named maintenance run and its call limit. Run one bounded [online investigation](WIKI-INTEGRATION.md#investigate-under-policy) for the selected item. |

Saving Discovery feedback requires a writable wiki and a control-enabled
profile. Reviewer IDs start with a letter or digit and use up to 64 letters,
digits, underscores or hyphens. Keep private information out of visible notes.
A changed review revision requires reopening the review before saving.

#### How Discovery uses answers

- **I agree** gives priority to eligible adoption suggestions. Adoption still
  needs a separate wiki-wide decision and a reason. **I disagree** marks a
  tentative relationship with insufficient support as disputed in the live
  wiki ontology and offers suppression. An existing correction, stronger
  conflict, manual edit or documented source retains its own status.
- **More evidence needed** and **I disagree** prioritize follow-up. **I don’t
  know** leaves the relationship uncertain. These three choices withhold
  tentative adoption suggestions. Revising an opinion under **Reviewed**
  updates the live view. A possible match still needs explicit identity review.
- A refresh without a new goal prioritizes authorized reads behind disputed
  or evidence-requested answers. A new review uses the latest retained answer
  only while the directed claim, state, reason, evidence and counterevidence
  continue to match. An observation timestamp alone does not reopen a question.
  Legacy answers without an evidence digest apply to their original generation.
- The assessment counts unresolved claims separately from reviewed ones.
  **Carried forward** counts unchanged answers from earlier generations.
  **Reopened**, **newly documented** and **no longer observed** describe
  previously reviewed claims. Missing evidence does not establish a resolution.
  Manual and suppressed counts describe the visible wiki ontology.
  Historical opinions remain with their original generation under normal
  retention rules.

Wiki-wide decisions appear only for eligible claims linked or merged into the
visible ontology. **Ontology sources** controls that view. Investigation
eligibility follows the host configuration. Review shows pending and approved
items tied to this run. In review mode approve first, then select **Run
targeted follow-up**. The host can use a separate maintenance run. The receipt
reports that run's evidence while the assessment stays scoped to the selected
run. If no grant is available, refresh the original run under its source policy.
Sessions using forwarded MCP credentials review only their own Discovery
findings. The bound operator MCP keeps its existing operation list.

For a local read-only preview of the next question, run

```sh
ojob utils/wikiDiscover.yaml discoveryoperation=guided runid=trial
```

The result contains `impact`, a readable `summary`, category counts and one question with the available
actions. An optional `category` selects a group. Pass up to 20 question IDs
in `skip` to omit them for that request. For example, to record an opinion,
use the selected `discovery.feedback` action's `params` with its exact
`claim`, `revision`, `runId` and `decision`, supply `reviewer` and optional
`note`, and confirm the write. Reload the question after each save.

### Scoped operator MCP

The separate STDIO descriptor `mcps/mcp-wiki-discovery-control.yaml` is
for a trusted operator client only. Never register it as an investigative
source, an agent tool or an unrestricted network endpoint. Bind a wiki
and a run at launch. Set `MINIA_DISCOVERY_OPERATIONS` on this process only.
Unlisted actions are denied. A read-only binding can be launched with

```sh
MINIA_DISCOVERY_OPERATIONS=query,status,history ojob mcps/mcp-wiki-discovery-control.yaml wikiroot=/data/wiki runid=trial
```

Call `discovery-operation` with `{"action":"query","parameters":{"subject":"invoice"}}`.
Caller-supplied run IDs are rejected. To grant a control, list that action
explicitly and launch with `wikiaccess=rw` under a control-enabled profile.
Each write requires a top-level boolean `confirm` set to true. Treat
`resume` as approval authority. Keep the existing consult-evidence server
for read-only agent use. Stop the operator process to remove its grants.

## Export a public snapshot

Use the same profile and primary wiki as the run. The dedicated job
returns JSON with `ok`, `format` and `data`. Save only `data` for readers
of the native format. For example, on a configured public default run

```sh
ojob utils/wikiDiscover.yaml discoveryoperation=export discoveryparams='{"format":"jsonld","view":"ontology"}'
ojob utils/wikiDiscover.yaml discoveryoperation=export discoveryparams='(format: turtle, view: ontology)'
```

Choose `json` for claims and observations, `graph` for directed edges
and observations, or `markdown` for a cited list. `rdf` emits N-Triples
and `turtle` uses that same valid Turtle subset. `jsonld` uses expanded
IRIs and an empty local context. No remote resolver or OWL inference
is needed. The generic `utils/wikiOps.yaml` prints a human-readable tree.

Use `view:"ontology"` to distinguish type and alias IDs. In this view
Markdown and RDF also resolve the observation IDs to a source, tool,
lineage and time, plus line and revision when present. Observation times
are epoch milliseconds. RDF times, line numbers and cardinality values
are integers. Default graph identities and default RDF triples are
unchanged. Claim IDs are stable across formats. Cross-source mappings
retain their target domain and require independent evidence.

Exports cover one run. Optional `asOf` selects a historical snapshot.
Current access, corrections and source integrity still apply. Owner
and mixed private profiles cannot export. Only documented claims and
their cited observations are included. An empty set can be valid.
Use query for subject, source or domain filters. Export rejects such
parameters to prevent an unintended whole-run disclosure. The service
rejects malformed identifiers before rendering. It never writes a
download into the wiki. Any saved public copy will outlive revocation.

For an offline check, install RDFLib 7.6.0 in a separate test environment
and run `python3 -B tests/wikiDiscoveryPortable.py`. The runtime has no
RDF dependency. The [acceptance report](WIKI-DISCOVERY-REPORT.md#phase-8-export-and-evaluation)
links the comparison scripts and measured limits.

## Recovery and rollback

There is no migration of prior Markdown, indexes or graph IDs. Start writes
version 1 state outside the wiki. Unsupported versions fail closed. Policy
changes invalidate existing run access. Use a new run ID after a scope
change. An interrupted reservation remains uncertain until its lease expires.
Resume skips that call. Repeat start to recover pending publication using
the journal and hash. On conflict, inspect both copies and preserve the
human page. No page is replaced, even on refresh. Reindex separately when
using an existing published retrieval index.

Run `python3 -B tests/wikiDiscoveryUpgrade.py` to alternate pinned and new
readers through an interrupted publication. Before rollback compact expired
owner runs and retain any external expiry controls. Older builds cannot
interpret the new protocol, lease or enrichment options. Stop discovery
clients, disable the profile and restart Studio.
Existing wikis remain readable. Preserve the external state directory and
operator policy together under their original access controls. Verify hashes
and human edits before manually archiving any generated snapshots. Removing
the profile cannot recall public Markdown. See the [acceptance report](WIKI-DISCOVERY-REPORT.md)
and [progress record](WIKI-DISCOVERY-PROGRESS.md) before considering deployment.

## Optional local planning

The deterministic path needs no model. An administrator may add this top-level
profile field for a separately authorised, unmetered local chat gateway.

```json
{
  "planner": {
    "url": "http://127.0.0.1:8124/v1/chat/completions",
    "model": "fixture",
    "terms": ["reconcile"],
    "inputTokens": 2048,
    "outputTokens": 64,
    "enforcedLimits": true,
    "zeroCost": true
  }
}
```

Set `planningModel` to that exact model on each consenting source. Use only a
gateway that independently enforces the model, zero charges, tokenizer limits,
workload timeout and privacy restrictions. No inherited provider, Decision or
embedding configuration is used. Preview reports the maximum model calls.
Start or refresh may reserve one call and the entire token allowance to rank
2–16 approved choices. Only domain, predicate, collection kind, slot number
and allowlisted goal terms are sent. The model cannot add tools, change
arguments or authorise a call. It must return a permutation of all slot
numbers, its exact model and token usage. A malformed or ambiguous response
pauses the run with the reservation held. Inspect the gateway before resuming.
Resume uses the existing queue without another model call. The scripted gateway checks failures. An isolated gemma4:e2b trial
found no ranking improvement. Keep deterministic ordering for similar
workloads. The separate Decision experiment lost correct answers and
was removed. See the [measured comparison](WIKI-DISCOVERY-REPORT.md#optional-decision-prioritisation).
Paid gateways remain unverified.

### Choose among explicit planner gateways

An optional `planner.alternatives` array accepts up to three additional
complete planner configurations, each without nested alternatives.
Set `maxChoices` on a planner to bound the number of labels it can rank
(2–16, default 16). For example, give the smaller model maxChoices 2
and inputTokens 1024, and the larger model maxChoices 16 and inputTokens
4096. Both must still enforce zero charges, context and workload limits.
Use source-level grants like the following **instead of** planningModel
and planningUrl to approve multiple recipients.

```json
{
  "planningProviders": [
    {"model":"small","url":"http://127.0.0.1:8125/v1/chat/completions"},
    {"model":"large","url":"http://127.0.0.1:8126/v1/chat/completions"}
  ]
}
```

With alternatives, even a single planningModel needs an exact planningUrl.
Each candidate sees only its authorised slots and terms. Among candidates
that fit the request, prefer greater eligible coverage, then the smaller
token reservation, then configuration order. Preview shows planningModel
and maxTokens when a call fits. A failed reply holds the reservation and
never falls through to another provider. This is a token budget comparison
for zero-charge endpoints. It does not estimate provider prices.
Run `python3 -B tests/wikiDiscoveryRoutes.py` for the local routing fixture.

## Use cited guidance in ordinary tasks

Run `python3 -B tests/wikiDiscoveryTasks.py` and
`python3 -B tests/wikiDiscoveryActions.py` from the checkout for the
paired MiniAEval replay and the executor failure scenario. The scripts use
disposable gateways and scripted model replies. They require no live keys.
The second example obtains a tool name and field from documentation,
uses a value from the task, then retrieves the cited failure procedure
after the simulated application reports an error.

For a dedicated trusted local agent, add this top-level field to the
discovery profile before starting the run. Use the actual public source,
run ID, model and exact loopback OpenAI-compatible base URL.

```json
{
  "assist": {
    "runId": "default",
    "source": "docs",
    "model": "fixture",
    "url": "http://127.0.0.1:8125"
  }
}
```

Enable `MINIA_DISCOVERY_ASSIST=true` only in the intended process with
MINIA_DISCOVERY_PROFILE set. Use the ordinary agent executor with
`usewiki=true`, the same primary filesystem wikiroot and the specified
main model. Keep low-cost switching off. Use only material approved for
permanent public release, including model history, prompts and traces.
This switch does not enable discovery calls, capture, planning, online
Dream, action execution or skill generation. A different profile requires
a new run. Unset the switch and start a fresh session to disable assistance
without changing the stored scope.

The executor checks up to three initial turns, a 4 MiB run file, 512
observations, three linked workflow steps and at most 12 rows or 2048
JSON characters per turn. Use a single exact identifier such as
`Plan submit`. Guidance starts with the first step, expands on later
turns and focuses on documented onFailure relations after an error.
Missing, disputed, tentative, stale or ambiguous steps produce no advice.
The deterministic query service remains available separately. No context
is added to the web, chatbot or worker execution paths by this feature.

A tool suggestion requires an unambiguous registered MCP tool, its closed
input schema, documented required field names and an allowing policy.
The executor never derives argument values from the discovery selector.
At dispatch it checks the ordinary policy and handoff, the snapshot and
expiry, and the current tool catalog and arguments before using a cached
or live result. A guarded action requires a single complete catalog page
and gets one dispatch attempt. If validation fails, recheck access and
schema in a fresh session. A discovery read grant cannot authorize a task
operation. Documentation is advisory and does not prove execution.
Model-generated prose still needs citation review.

## Query the typed ontology

Run `python3 -B tests/wikiDiscoveryOntology.py` from the checkout for
a disposable example with indexing, scoped queries and the STDIO reader.
Run `python3 -B tests/wikiDiscoveryHypotheses.py` for the two-call investigation
comparison. Both use local fixtures. Their temporary directories are discarded.

For an existing run, use `discovery.query` through WikiOps. The following
examples are JSON values for `params`. The STDIO `consult-evidence` tool
also supports the same proof, identifier and edge lookups for its bound run.

| Parameters | Result |
|---|---|
| `{"view":"ontology","source":"guide","domain":"billing","limit":20}` | Directed edges, node roles, assertion states, observation IDs and verified page links |
| `{"subject":"Bill","instanceOf":"Record","domain":"billing","source":"guide"}` | Proof through one unambiguous alias, an explicit type and documented parents |
| `{"question":"What does submit require?"}` | Documented prerequisite with citation |
| `{"question":"What requires invoice?"}` | Inverse lookup, preserving the recorded direction |
| `{"question":"What should I do if submit fails?"}` | Documented failure procedure |
| `{"question":"Which tool does submit use?"}` | Tool label in the documentation, with no operational grant |
| `{"question":"What argument does submit take?"}` | Documented field name |
| `{"question":"What is the outcome of submit?"}` | Documented outcome |
| `{"subject":"invoiceLines","predicate":"mapsTo"}` | Forward mapping or an explicit unknown |
| `{"object":"z17","predicate":"mapsTo"}` | Incoming mappings without reversing any claim |

Questions use bounded English forms and exact case-sensitive identifiers.
Unknown forms and ambiguous results return `unknown`. Use structured filters
for multiple matches. Querying tool documentation never contacts the tool.

The equivalent SLON proof request is
`(subject: Bill, instanceOf: Record, domain: billing, source: guide)`.
To inspect one assertion pass its `id`. To find claims citing or contesting
one observation pass its ID in `evidence`. Use `discovery.history` with
`id` to filter the transition log. The current snapshot is still reported.
An optional `asOf` uses epoch milliseconds. Current access and corrections
apply even when reading old evidence. A model relationship becomes visible
once it has been recorded and both supporting observations are available.
Its freshness is measured from the older observation. Historical citations
whose pages no longer match their indexed revisions require a refresh.
Retrieval has no planner, network,
index build or embedding step.

The [Studio Ontology tab](WIKI-STUDIO.md#ontology) uses two optional forms of
`discovery.query`. Both require `view: "ontology"` and accept the same run ID
and optional `asOf`. Existing queries without `browse` keep their response shape.

- `{"runId":"orders","view":"ontology","browse":"index","offset":0,"limit":500}`
  returns compact directed edges with typed endpoints, claim IDs, states and the
  retained generation dates. Increment the offset by the number of returned
  edges while `more` is true. The page limit defaults to 500 and cannot exceed it.
- `{"runId":"orders","view":"ontology","browse":"detail","id":"<claim ID>"}`
  returns the claim, supporting and opposing observations, recorded transitions,
  current corrections and verified page links. Use the `claim` field of an edge
  for the ID. A withdrawn claim needs a recorded withdrawal and a retained
  earlier assertion. Missing evidence alone cannot establish withdrawal.

Discard responses with different `snapshot` values before combining pages or
attaching evidence. Studio loads the compact index in memory for the active view,
then requests details on selection. It starts with eight neighbours and displays
up to 80 edges. The relationship list provides access beyond that limit.
Reopen or reload the run after an access or evidence change. There is no
ontology migration or separate graph store to roll back.

Run the disposable Studio example with local Chrome, Playwright available to
Node.js and OpenAF on the path. Set `DISCOVERY_SHOTS` to an output directory to
save browser captures. The 15,000-node test uses a separate simulated HTTP
response to measure rendering independently of the discovery service.

```sh
DISCOVERY_ONTOLOGY_TEST=1 python3 -B tests/wikiDiscoveryStudio.py
```

An administrator can review the following lines as local evidence. Include
the full file digest and approved line numbers as described above.

```text
Bill is an alias of invoice
invoice is a Artifact
Artifact is a subtype of Record
invoice requires account
invoice precedes review
review when valid
review on failure inspect
review has outcome decision
mapsTo has maximum cardinality 1
invoiceLines does not map to invoiceLinesArchive
```

These declarations produce `aliasOf`, `type`, `subClassOf`, `requires`,
`nextStep`, `condition`, `onFailure`, `outcome`, `maxCardinality` and
`notMapsTo` respectively. The same predicate names work with reviewed
MCP pairs. Declare a maximum as a canonical nonnegative decimal identifier
of at most nine digits. It constrains the number of distinct targets per
subject in that source and domain. Conflicting declarations or documented
violations suppress the constraint. No sample establishes a universal rule.
Use the exact grammar for reviewed lines. General prose has no authority.

The proof above returns `Bill is a Record` with evidence for all three
steps. A type and an entity named Artifact have distinct typed IDs.
Membership visits at most 128 paths with at most twelve edges each.
An absent proof returns `unknown`. Ambiguous aliases, cycles, unsupported
directions, unresolved checks and disputed premises cannot supply proof.
An ontology page can include candidates and disputes for inspection.
Only a documented assertion can answer a factual query. A documented
sequence remains advisory.

A mapping observation prioritises eligible opposing checks and, for a
cross-source mapping, a target type check. Tentative observations also
prioritise direct documentation. The pending queue changes order only.
No new arguments, calls beyond the cap or extra grants are created.
Consult `rounds[].checks` for the prioritised templates. A registered
unavailable denial prevents a positive conclusion. A documented denial
rejects a matching tentative mapping. Opposed documented statements
produce a dispute. A new refresh can reopen the same stable claim.
The transition log stores evidence references, reasons and recorded times
within retained generations. Empty negative results never establish a fact.

Existing Graph V2 IDs remain unchanged. After the usual structural build
and reindex, `links` resolve to the generated snapshot and reviewed source
documents by `doc:` path. The service derives these references from the
publication receipt and hashes. It does not rebuild the index or assert
that the index is up to date. A changed generated page loses its links.
Old receipts without source bindings need a new reviewed run for source
links. Use `view:"ontology"` on graph or RDF exports for separate role IDs.
Existing export requests keep their original entity IDs. Cardinality values
are integers. Only supported facts enter the export.

## Evidence and refresh

For an explicit cross-domain declaration, add `"targetSource":"db"` to a
reviewed `mapsTo` rule. The named source must independently document the
object's `type` under a distinct lineage. Results cite both observations.
The mapping records what was documented. It does not establish a runtime
database read. Missing, copied, contested or expired evidence prevents a
factual answer. A budget stop with an unchecked rival predicate does too.

Query with `{"workflow":"submit","source":"docs","limit":2}` to follow a
documented sequence. Use the returned continuation as the next starting
step. At most twelve steps are returned. The predicates nextStep, requires,
condition, outcome, onFailure, argument and tool are advisory. A tool label
never invokes the tool. Missing or disputed steps return unknown. Studio
supports these lookups and expansion of a claim's destination, preserving
its source, domain and historical time. Expansion replaces the current
filters. The graph tab links to the evidence view.

Full refresh is the default. To enable bounded reuse set `recheckSeconds`
on the source (1–86400) and pass `{"incremental":true}` to discovery.refresh.
The gateway must change the tool's `_meta["mini-a/revision"]` identifier for
every relevant change and report the same value on tools/list and tools/call.
The service stores its digest. Missing inventory revisions require a read.
A mismatch discards the reply. A matching revision can reuse complete rows
only within both the recheck and freshness intervals. This preserves their
original timestamps. Inventory is always repeated. There is no snapshot
transaction with the source, so a change after inventory can remain unseen
until the next check. Use full refresh for gateways without reliable revisions.

## Maintain a discovery run

Run `python3 -B tests/wikiDiscoveryMaintenance.py` from the checkout for
a disposable end-to-end example. It exercises all five job triggers and
ordinary wiki searches. `python3 -B tests/wikiDiscoveryContinuity.py`
covers retention, corrections, overlapping jobs and template reuse.
`python3 -B tests/wikiDiscoveryRefresh.py` compares full and incremental
reads on six snapshots. All three use Python's standard library and local
OpenAF. No live model or external application is needed.

Maintenance is off by default. To enable it in an isolated public-data
pilot, add the following top-level member to a reviewed profile **before**
starting the run. Use a new run ID after a policy or source grant change.
Use a private state directory (POSIX mode 0700), a dedicated OS user,
`control=true`, `defaultAccess=rw` and trusted local jobs. Keep the
profile, state directory and job output outside wiki and Studio roots.
The online job requires a profile without the template ranking planner or
an approval queue. An autonomous profile authorizes model use during enabled
online runs. Start the job with the same model, pricing and MCP configuration.
Each invocation reserves against the profile's run limits. The online daily
limit counts calls. Offline Dream sends no prompts. Manual operations retain
their original approval and publication rules.

```json
{
  "maintenance": {
    "runId": "watch",
    "historySeconds": 604800,
    "dream": true,
    "capture": ["invoice", "missingterm"],
    "online": {
      "modes": ["scheduled", "change", "idle", "onlineDream"],
      "calls": 1,
      "dailyCalls": 3,
      "seconds": 15,
      "intervalSeconds": 900,
      "idleSeconds": 600
    }
  }
}
```

Omit `online` for offline-only use. Remove any modes that should not be
authorised. The operator invokes **one** job per tick. No daemon is
installed. Use an existing local scheduler or source-change notification
to invoke the chosen command. Each invocation checks policy again.

| Command | Effect |
|---|---|
| `ojob utils/wikiDiscoveryMaintenance.yaml trigger=scheduled` | Start the configured run or incrementally refresh it. |
| `ojob utils/wikiDiscoveryMaintenance.yaml trigger=change` | Probe inventory and skip a new generation if all observations remain reusable. |
| `ojob utils/wikiDiscoveryMaintenance.yaml trigger=idle` | Run only if the host-maintained activity file has been quiet long enough. |
| `ojob utils/wikiDiscoveryMaintenance.yaml trigger=dream` | Consolidate an existing completed run locally and return the private review. |
| `ojob utils/wikiDiscoveryMaintenance.yaml trigger=onlineDream` | Explicitly fund an incremental investigation, independent of offline Dream. |

For idle mode the operator's activity monitor must keep the modification
time of the regular file `activity` in the state directory current.
A missing marker is an error. Recheck activity before each batch. Already
dispatched reads can finish. Do not enable this mode without a reliable
activity signal. Change mode can poll revisions but cannot detect silent
behaviour changes until the recheck interval. Configure `recheckSeconds`
on each applicable source. Missing revisions, outstanding disputes,
unresolved links and worker observations require fresh reads. A newly
available approved template participates on the next inventory.

All online modes share one minimum interval, one active lease and one
rolling 24-hour call allowance per wiki and store. Their calls and seconds
must fit the profile caps. Reserve the full job allowance before inventory.
Charge actual investigative calls on certain completion and hold the full
reservation after a crash or ambiguous result. The ordinary source limits
still apply. Inventory requests count separately. A job that returns
`not_due`, `active` or `daily_budget` does no new investigation.
A busy writer or an unfinished generation requires later inspection.
Use status and resume under the original limits. A trigger cannot bypass
a pause, pending approval or cancellation.

Only the designated run rotates completed history, retaining up to eight
prior generations within historySeconds. Reads hide expired generations.
The next checkpoint or offline consolidation removes them from the active
file. This window also expires review entries and strategy records. It
does not delete the current evidence, human corrections, publication
receipts, old scope files or backups. Only use sources authorised for
permanent retention. `asOf` takes epoch milliseconds. History reports
generation starts, completion times and the next generation boundary.
Current corrections and permissions govern historical answers too.

Strategy records retain source/template IDs, call cost, successes, failures
and expiry inside the run's policy scope. Refresh breaks ties between
equally ranked candidates using the previous outcomes. It always gets
arguments and schemas from the live approved contract. Strategy records
never grant access. A successful read alone cannot establish a relationship.

### Session observations and offline Dream

Set `MINIA_DISCOVERY_CAPTURE=true` only in a dedicated trusted session
whose users have consented. The profile also needs dream and a capture
list of up to 64 approved public topic identifiers. The ordinary wiki
tool records only exact topics in that list, the time and a hit or gap.
Use a complete, non-regex search with `wiki=primary` on a writable
local manager. Agentic searches and mounted wikis are excluded. Search
results and traces do not include the queue. Capture is best effort
during writer contention. Never use confidential topic labels.

Offline Dream runs the dedicated MiniADreams consolidation method.
It rechecks the current local profile and pinned documents, reassesses
claims and gaps, and compares deduplicated session topics with documented
subjects. The local operator receives `cited_subject_available` or
`needs_evidence`. Neither result promotes a search hit or initiates a
call. Keep the review output private. No automatic transfer to a planner,
wiki page or online job occurs. Ordinary Dream and its preserve/manage
settings remain independent. Discovery never takes over Dream's index
receipts.

To disable, stop the external ticks, unset MINIA_DISCOVERY_CAPTURE and
drain active leases. Keep the original profile with its matching state
if historical access is needed. Restore the pre-maintenance profile and
store together for rollback. Older code rejects the maintenance key.
Retain reviewed corrections and edited pages. Never reset a live budget
by swapping stores.

## Single-owner isolation

For a standalone POSIX process with a dedicated OS account, set
`"audience":"owner"`, `"publish":false`, omit planner and replace publicRelease
with `"ownerRelease":true` on every source. Use mode 0700 on the wiki and store,
and 0600 or 0400 on the profile. Keep parent directories trusted. Use only
trusted JS with `runner.execute(spec, { localOwner: true, confirm: true })`
for controls and omit confirm for reads. This is a local process capability.
Never forward it from untrusted request fields or share that process.
Studio, exports, publication and model use are unavailable in this mode.
There is no shared-user ACL, encryption, erasure or backup management.
Use disposable data without retention obligations for this pilot.

## Owner-only discovery beside a shared wiki

Set `"audience":"shared"` for a shared root with a dedicated private
side store. Keep all owner-mode requirements except mode 0700 on the
wiki root itself. Each source must allow exactly one of `publicRelease`
and `ownerRelease`. The entire run, including all derived claims, counts,
histories and even public-source observations, is restricted to the local
owner. Other readers receive `scope_denied` before inventory. No Markdown,
model calls or exports are permitted. Store confidential manuals outside
the shared tree. The operator must control the parent directories and
process. Do not grant the local capability to a browser or MCP client.
There is no multi-user identity provider or per-reader filtered subset.
Changing the release policy invalidates the run. Remove old private state
under the operator's retention policy. No automatic secure erasure occurs.

## Deferred approval

Add `"requireApproval":true` at the profile root to queue investigative
work until reviewed. This mode requires deterministic ranking and full
refresh. Start or refresh inventories the gateway and saves a paused run.
Status returns the requested source/template pairs, limit and approval ID.
Inspect the fixed arguments in the trusted profile. Use **Review and resume**
in Studio or pass the ID in `params` to discovery.resume with write access
and confirmation. Cancel to discard the request. The approval ID identifies
the pending request and does not confer control authority or authenticate
a second reviewer. Approval rechecks the inventory and begins the execution
deadline. A changed set of eligible tools requires a new review. Ordinary
pause/resume preserves the existing deadline. Refresh needs fresh approval.
