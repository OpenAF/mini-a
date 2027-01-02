# Unreleased

- Wiki ontology identifiers changed once. Class, instance, document and ontology IRIs in
  `ontology.model` and `ontology.export` now include the wiki, and no longer depend on page
  order. Import exported Turtle again instead of mixing it with an earlier export. Saved
  edits, merges and claims are unaffected.
- The ontology advisor processes wikis of any size over several incremental runs, accepts
  hyphenated names for multi-word terms, and continues after an unusable reply. Its cached
  proposals are generated again once, because the prompt changed.
- The ontology model links entries named in table columns, suggests parent classes from
  definitions, reads tables in other languages, reads around folded HTML sections and reports
  class problems as issues. Run `ontology.reconcile` once to rebuild the page facts.
- General terms from glossaries are now concepts in the ontology model instead of entries. Run
  `ontology.reconcile` once to rebuild the page facts.
- A reviewed class vocabulary can be imported from YAML, JSON or Turtle, previewed and undone.
  It gives one name to classes that pages label differently.
  With `wikiontologyadvisor=true`, `ontology.induce` suggests one from the current class list.
- A whole ontology can be imported from the formats that `ontology.export` writes, JSON and Turtle, or from
  OWL and SKOS files of other tools. Use `scope=model` with the import operations, WikiMan or Studio. Each
  import has a preview and an undo, and is never used as proof.
- Reviewers can declare inverse predicates, transitive or symmetric predicates, and classes that
  share nothing. The names `inverseOf`, `characteristic` and `disjointWith` are now reserved: a manual
  relationship that already uses one is read as a rule.
- With `wikiontology=true`, `mcps/mcp-wiki.yaml` also offers a read-only `ontology` tool. Agents can
  describe an entry, list its links or connect two entries.
- With `usewiki=true wikiontology=true`, Mini-A sessions have a `wiki_ontology` action to look up named things and
  their typed facts. With `wikiaccess=rw` it can also edit them, and asks you to approve each edit.
- `mcps/mcp-wiki-edit.yaml` is a new MCP server to read and edit one wiki. Every change to a page needs its current
  revision. `mcp-wiki.yaml` stays read-only.
- In `mcps/mcp-wiki-ops.yaml`, editing, creating, moving and deleting pages is deprecated in favor of
  `mcp-wiki-edit.yaml`. Until then, its section edit needs the exact heading (a partial one is now refused), an
  optional `revision` protects changed pages, and `edit` and `maintain` are marked as destructive.
- The consolidated model shows what each refresh added, removed or retyped.
- Sentences such as "Basket owns Checkout" suggest an `ownedBy` relation between known entries, as a
  candidate to review. Sentences such as "The refresh-rates job fills rates-db" suggest what a job reads,
  writes, calls or starts, and can add the job as a candidate entry. Pages are read again once after
  the upgrade.
- Tables whose other columns hold only times of day, such as `Job | Schedule`, now list their entries.
- Ingestion with `wikiontologyingest=true` refreshes every imported page, for up to a minute.

- Add standalone local Wiki Studio with token auth, explicit root allowlists,
  conflict-safe Markdown editing, existing constellation exports, durable isolated
  workers, streamed directory/ZIP staging, local hydration and absorption adapters,
  dream gates, verified snapshots and guarded restore. Include a model-free demo,
  tests and explicit packaging. Remote adapters/non-fs Studio connections remain
  disabled; see `docs/WIKI-STUDIO.md` for limits and verification coverage.
- Add opt-in manager `write(..., undefined, { preserveRaw: true })` for editors;
  existing callers retain normal metadata serialization.

- Outgoing delegation defaults to `forkpolicy=auto`, selecting bounded clean, memory, context, or full inheritance. Set `forkpolicy=legacy` to restore previous inheritance behavior. Capability enabling flags retain their existing defaults.
- Configured decision models can assist ambiguous inheritance automatically. `forkdecide=false` selects deterministic inheritance; `usedecide=false` disables this classifier alongside other decision integrations. Classification is bounded to one attempt per snapshot, eight run-local reservations, and a two-second transport timeout.
- Explicit task overrides retain precedence. Forced scopes fail when infeasible; explicit child state/conversation suppresses automatic inheritance and conflicts with an additional explicit inheritance request.
- Console delegation follows the session policy and now parses `fork`, `clean`, and `auto` modifiers. Escape literal goals with `/delegate -- <goal>`.
- Updated workers accept prepared context on both transports, enforce operator limits, and preserve idempotent submission. Parent decision credentials are not forwarded. Offline contract tests and evaluator fixtures are included; no live quality or monetary improvement is claimed.
