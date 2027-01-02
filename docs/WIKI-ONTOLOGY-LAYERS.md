# Ontology layers: implementation plan

**Status:** all phases are implemented. Ontologies can be published, versioned and released to
customer scopes. An attached layer is part of a wiki's model, upgrades are previewed and can be rolled
back, a wiki can record exceptions, and parents can share a class name. WikiMan and
Studio cover the same tasks.

## Goal

Specialised wikis should be able to build on shared ontologies that change over time. A customer
portfolio wiki can inherit from several finance areas, which inherit generic finance concepts.

```text
                 finance-core
               /      |       \
        banking   investments   insurance
           \        /               |
        Customer A wiki       Customer B wiki
```

An ontology can have several parents, so this is a directed graph without cycles, not a strict tree.

Agreed rules:

- Inherited ontologies are on top. A wiki adds to them and does not silently redefine them.
- A wiki, or an ontology in the middle, can override an ancestor through a **recorded exception**.
- An ontology can have multiple parents, and a parent can have parents.
- A new version is offered and previewed. It is never applied silently.
- Customer content never moves up by itself.
- Each customer has a separate catalog scope. Approved layers are copied into it.

## Recommendation: extend Ontology Families

[Ontology Families](WIKI-FAMILIES.md) already has the catalog and the version graph. It is not connected
to the consolidated ontology model. Conversely, a [primary import](WIKI.md#use-an-import-as-the-basis)
affects that model but has no parents or versions. This plan connects the two. It does not add a
second catalog, selection store or approval flow.

| Need | Today | Gap |
| --- | --- | --- |
| Immutable, named versions | `publish` in `js/wiki/mini-a-families.js`. A SHA-256 pin identifies the content | Cannot hold a whole ontology |
| Parents of parents | `resolve` loads each pin once, rejects cycles, allows depth 16 and 64 objects | It flattens the result. A child that differs from its parent is a conflict, so **both values are dropped** |
| Access | Operator grant file, checked again on every read | None |
| Copy to another scope | `mirror` copies between catalogs of the **same** scope and keeps the pins | Cannot change the scope, which is part of each artifact |
| Select, upgrade, roll back | `family.attach`, `preview`, `rebase` and `rollback`, with 32 revisions | The preview does not show the effect on the consolidated model |
| Local differences | `family.edit` and `family.review` | Text for definitions and patterns only, and 32 reviews. They do not reach the model |
| Finding dependents | `family.impact` | None |
| Inherited basis in the model | One `authority=primary` import, copied into the wiki | One only, and manual edits silently outrank it |
| Stable identity | Class IDs are hashed from the wiki and the class name | A rename creates a new class |
| Same name, two meanings | `classFor` in `js/wiki/mini-a-ontology-model.js` keeps one class per name | Two areas that define "Position" would be merged |

## Terms

- **Layer:** one published version of one ontology, such as `banking` version 4.
- **Parent:** a layer that another layer, or a wiki, selects directly.
- **Ancestor:** a parent, or any parent above it.
- **Base scope:** the catalog scope where shared ontologies are maintained.
- **Customer scope:** the separate catalog scope of one customer.
- **Release:** an approved layer with all its ancestors, packed for copying into a customer scope.
- **Exception:** a recorded decision to differ from one statement of an ancestor.

## Format

A layer is a normal family artifact with one new module, `ontology`. Its key uses the artifact's name.

```json
{
  "format": 2,
  "name": "banking",
  "version": 4,
  "imports": ["<pin of finance-core version 3>"],
  "entries": {
    "ontology:banking": {
      "schema": 1,
      "title": "Banking",
      "content": { "classes": [], "entries": [], "relations": [], "rules": [] },
      "deprecated": [
        { "id": "urn:mini-a:ontology:banking:class:client-1f0c2a9b3d", "replacedBy": "urn:mini-a:ontology:finance-core:class:customer-7be01d44c2", "since": 4 }
      ],
      "exceptions": []
    }
  }
}
```

- `content` has the shape that `MiniAOntologyImport.normalize` returns. JSON, Turtle, OWL and SKOS
  files therefore need no new parser.
- `content` holds only what this layer adds. Anything an ancestor already states is removed with
  `MiniAOntologyImport.difference` before publication.
- References can point to IDs in any ancestor. Publication refuses an ID that nothing defines.
- An `ontology:` key must match the artifact's name. Two versions of one ancestor therefore collide on
  the same key, which is how a version conflict is found.
- Older Mini-A versions refuse an artifact with this module, because `validate` rejects unknown
  modules. They fail closed and do not misread it.

### Versions

Versions stay positive integers, and a parent is always an **exact pin**. There are no ranges such as
`2.x`. A range would make the same customer wiki produce different results over time.

The cost is that a new `finance-core` reaches a customer only after `banking` is republished with the
new parent. Phase 3 adds a command for that. If a wiki's parents need two versions of one ancestor,
attaching is refused with `layer_version_conflict`, which names both routes.

### Identity

- The first publication gives each item an ID: `urn:mini-a:ontology:<name>:<kind>:<slug>-<hash>`.
- An IRI from an external ontology is kept as it is.
- The next version reuses IDs by matching the previous version, first by ID and then by name and kind.
  The publisher must confirm a rename, since a rename looks the same as one removal and one addition.
- An ID is never reused for another meaning.
- To remove an item, deprecate it first. Publication refuses to remove an item that the previous
  version did not mark as deprecated, unless the reviewer confirms it.

### What may be published

Classes, concepts, hierarchy, rules and relations between published items are included. Entries such as
currencies or regulations are **excluded by default**, and each must be selected by ID. Page paths,
quotes, source references and reviewer names are never included.

## Customer scopes

The guide for families says not to mix tenants in one scope, and this plan keeps that rule.

```text
Base scope                     Customer A scope            Customer A wiki
finance-core 3 ─┐   release    finance-core 3 ─┐  grant
banking 4 ──────┴──► file ───► banking 4 ──────┴────────►  attach, upgrade
```

A release is a **file**, so no process needs access to both scopes. It also works when a customer runs
its own installation without a connection to the base catalog.

- **Export:** an operator selects approved layers in the base scope. The file contains those layers and
  all their ancestors, with the `ontology` module only. Any other module is left out. The base scope's
  name is not included.
- **Import:** an operator at the destination reviews the file and publishes its layers into the
  customer scope, ancestors first. Parent pins are rewritten for that scope.
- **Repeat:** importing the same file again changes nothing and repairs an interrupted import. A
  different layer with the same name and version is refused, as `publish` does today.
- **Approve:** the import reports the new pins. The operator adds them to the customer's grant file.
  Until then, the wiki cannot see or attach them.

The same layer has a different pin in each scope, because the scope is part of the hashed content. Each
layer therefore also has a **release digest**: a hash of its name, version, `ontology` entry and the
release digests of its parents. It is computed from the artifact, never trusted from the file, and is
the same in every scope. Use it to check that two customers have the same version.

The digest shows that a file is intact, not who made it. Compare it with the one that the base
maintainer published through another channel. Signed releases are outside this plan.

Export and import are operator commands in a new `utils/wikiOntologyRelease.yaml`. They are not WikiOps
operations, because a wiki has one grant and one scope. Agents, MCP clients and Studio requests cannot
run them. Customer wiki grants keep `publish` and `capture` false.

## Merge rules

Layers apply from the most generic ancestor down to the wiki. An ancestor reached by two routes applies
once. Sibling order never decides anything.

| Situation | Result |
| --- | --- |
| A lower layer adds a class, label, relation or entry | Added |
| A lower layer makes a rule stricter, such as a lower `maxCardinality` | Added, no exception needed |
| A lower layer contradicts an ancestor | The ancestor stays. Reported as `needs_exception` |
| The same, with a valid exception | The exception applies, and both values stay visible |
| Two siblings state incompatible things | Reported as `layer_conflict`. Neither wins until the wiki decides |
| Two layers use one class name for different IDs | Two classes, such as `banking:Position` and `investments:Position` |
| A page differs from a layer | The layer stays first. Reported as `differs_from_import`, as today |

A **contradiction** is what `MiniAOntologyImport.basis` already checks: hierarchy loops, disjoint
classes, `maxCardinality`, `notMapsTo` and aliases of two different entries. For layers, it also covers
changing the domain or range of a relation to an unrelated class, and renaming or removing an
inherited class. An additional definition is not a contradiction. An inherited class that a wiki does
not use needs no exception.

The order for a wiki that uses layers is:

1. Exceptions recorded in this wiki
2. Layers, with the exceptions they contain
3. Manual edits and the reviewed class vocabulary
4. Pages and Discovery runs
5. Supplementary imports

Items 2 and 3 are the opposite of today's order for a primary import. This applies **only** to wikis
that attach an ontology layer. Every other wiki keeps its current behaviour.

A wiki cannot have both an ontology layer and a primary import. Attaching is refused with
`primary_import_exists`. The preview offers to publish that import as a layer instead.

### Unchanged guarantees

- A layer is never proof for `wiki.answer`. Exact-name lookups ignore it as well.
- `status` says how a statement is supported. `authority` and the new `layer` field say where it came
  from and why it has precedence.
- A model can suggest exceptions or promotions. Only a person can record them.

## Exceptions

Find the statement, preview the exception and record it with the `revision` from `family.status`:

```sh
ops="ojob utils/wikiOps.yaml wikiroot=/srv/wikis/customer-a wikifamilies=grants.json wikiontology=true"
$ops operation=family.statements params='{"query":"hasCustodian maxCardinality"}'
$ops operation=family.exceptPreview params='{"target":"STATEMENT_ID","decision":"replace","value":"2","reason":"A second custodian","author":"Ana"}'
$ops wikiaccess=rw confirm=true operation=family.except \
  params='{"target":"STATEMENT_ID","decision":"replace","value":"2","reason":"A second custodian","author":"Ana","reviewBy":"2027-07-01","revision":1}'
```

A `needs_exception` or `layer_conflict` issue lists the statements that an exception can change in
`targets`, with their IDs.

| `decision` | Use |
| --- | --- |
| `suppress` | Leave out a link, relation, rule, label or whole item. It does not assert the opposite |
| `replace` | Put another value in its place: a class, a relation target, a rule value or a name. `value` names an inherited item |
| `restore` | Use the base's statement although a parent has an exception for it |
| `remove` | Delete this wiki's exception |

To replace a relation's predicate too, pass `value` as `{"p":"usedBy","o":"Account"}`. To link an
inherited item to a class of this wiki, suppress the inherited link and state the new one on a page.

- An exception applies where it is recorded and below. It never changes a parent or sibling. The one
  nearest to the wiki wins.
- If one parent has an exception that a sibling does not, the base's statement stays. The wiki gets a
  `layer_conflict` and decides with `suppress`, `replace` or `restore`.
- A renamed item keeps its ID, and its inherited name stays as a label.
- An exception that contradicts another inherited statement is refused.
- If an upgrade changes the statement, the preview lists the exception in `staleExceptions`. Attaching
  then needs `exceptions`, such as `{"ID":"keep","ID2":"drop"}`. `keep` applies it to what now stands in
  the same place. Pass a new exception instead to edit it. A changed name of an item never makes an
  exception for its links or rules stale.
- After `reviewBy`, the exception still applies but is reported as `exception_review_due`.
- Exceptions are stored in the family selection, so they roll back with it. After a detach they wait for
  the next attach.
- `family.publishOntology` from a wiki includes its exceptions to the new layer's ancestors, with their
  reasons but without author and time. **Check the reasons for private information.** For a file, pass
  `exceptions` as `{"ID":{"action":"suppress","reason":"..."}}`.
- In the model, an affected item has `exception: { by, was }`. `layers.exceptions` shows both values.
  Turtle exports contain only the value that applies.

## Shared class names

If two layers define different classes with one name, each is shown with the name of its layer, such as
`banking:Position`. Identifiers never change. `family.preview` and `family.status` list these names in
`sharedNames`.

A page that says only "Position" keeps a class of its own until the wiki decides. The model reports it as
`ambiguous_layer_match`. Entries that belonged to the class before the second parent came leave it until
then. The preview lists these pages in `ontologyEffect.ambiguous`.

```sh
$ops wikiaccess=rw confirm=true operation=family.mean \
  params='{"decision":"use","name":"Position","means":"investments:Position","path":"trading/","author":"Ana","revision":3}'
```

| `decision` | Use |
| --- | --- |
| `use` | `name` means the class `means` in `path`: a page, a folder ending in `/`, or the whole wiki if blank. The longest path wins |
| `same` | `name` and `means` are two classes that are the same thing here. The first one keeps its ID and name. Both need a full name, such as `ledger:Account`, if the name is shared |
| `remove` | Delete a decision. `name` is its ID from `meanings` in `family.status` |

- Use `family.meanPreview` to see the effect first.
- Decisions are stored in the family selection, so they roll back with it. One whose class is missing waits.
- The full name works on pages too. Manual edits cannot contain a colon, so write `banking-Position` there.
- Rules and links of a layer keep the meaning of that layer.
- Merge checks use the decision for the page that a statement comes from. Without one, a shared name
  neither confirms nor contradicts an inherited statement.
- Decisions stay in the wiki. A published layer does not contain them, so each wiki below decides again.
- If a parent adds a name that a child already has, `family.republish` asks. Use `replace` with
  `{"Position":"Position"}` to hand the class to the parent, or `{"Position":false}` to keep both.

## WikiMan and Studio

In Studio, open the wiki and choose **Ontology Families**. In WikiMan, choose **Ontology Families**, then
**Manage inherited ontologies**. Both show the ontologies with their parents and sizes, and offer:

| Task | Studio | WikiMan |
| --- | --- | --- |
| Use a new version | **Review upgrade to …** | **Review upgrade** |
| Choose ontologies | **Bases to use**, then **Preview** | **Choose bases** |
| Settle a conflict | **Open questions** | **Settle an open question** |
| Record an exception | **Change an inherited statement** | The same |
| Remove an exception, or undo a parent's | **Exceptions to inherited ontologies** | **Exceptions** |
| Say what a name means, or join two classes | **Decide shared class names** | **Shared class names** |

Each change is previewed and needs a confirmation. The wiki must be open for writing, and its grant must
allow `select`. Otherwise only the preview is available in WikiMan, and Studio hides the forms. The
**Ontology** view and WikiMan's class list show where each inherited item comes from.

## Operations

Existing operations are extended where possible. They stay available in WikiOps, WikiMan and Studio.

| Operation | Change |
| --- | --- |
| `family.proposeOntology`, `family.publishOntology` | **Done.** Review and publish this wiki's model, or a file with `contentfile`. Separate from `family.propose`, which has unrelated fields |
| `family.preview` | **Done.** Adds `ontologyEffect`, the effect on this wiki's model, and a `digest` |
| `family.attach`, `family.rebase` | Require that `digest` when an ontology layer is selected, so what was reviewed is what is applied |
| `family.status` | Shows the layer graph, versions, newer approved versions, and exceptions by state |
| `family.rollback`, `family.detach` | Same use. Exceptions follow the selection |
| `family.republishPreview`, `family.republish` | **Done.** Review and publish a child with new parent pins |
| `family.statements`, `family.exceptPreview`, `family.except` | **Done.** Find an inherited statement, then preview, record, edit or remove one exception |
| `family.meanPreview`, `family.mean` | **Done.** Decide what a shared class name means, or join two classes |
| `ontology.model`, `ontology.export` | Items carry `layer: { name, version }`. Exceptions show both values |

"Newer version" means a pin that the operator has already approved for this customer, with the same name and a
higher version. An unapproved version is never revealed.

## Publish and release an ontology

Use a dedicated seed wiki with a family grant that has `publish: true`. Without `contentfile`, the
wiki's own ontology model is used.

```sh
ojob utils/wikiOps.yaml wikiroot=/srv/wikis/finance wikifamilies=grants.json operation=family.proposeOntology \
  params='{"name":"finance-core","version":1,"contentfile":"/srv/ontologies/finance.ttl"}'
# Review the whole proposal, then repeat the same parameters with its digest.
ojob utils/wikiOps.yaml wikiroot=/srv/wikis/finance wikifamilies=grants.json wikiaccess=rw confirm=true operation=family.publishOntology \
  params='{"name":"finance-core","version":1,"contentfile":"/srv/ontologies/finance.ttl","digest":"REVIEWED_DIGEST"}'
```

Add the returned pin to the grant before you publish the next version or a child. Versions must follow
each other without gaps.

| Parameter | Use |
| --- | --- |
| `parents` | Pins of the parents, which must be approved in the grant |
| `entries` | Entries to include, by name or ID. All others stay private |
| `renames` | Old name to new name, such as `{"Client":"Customer"}`. The ID stays, and the old name becomes a label |
| `deprecate` | Item to replacement, such as `{"Account":"Party"}`. Use `""` for no replacement, or `false` to undo |
| `removals` | Items to remove. `label:Client` removes that label from every item |

`unresolved` lists items of the previous version that are missing. Publication is refused until each is
renamed, deprecated or removed. Deprecated items and old labels are carried into later versions until
they are removed. Candidates never become part of a layer. `excluded` counts what was left out, and
`joined` shows which classes matched a parent by name or label, so check it for wrong matches.

Definitions and labels are published as they are. Review them for private information.

Then copy it to a customer:

```sh
ojob utils/wikiOntologyRelease.yaml action=export directory=/srv/base/catalog scope=base layers=banking@4 file=/srv/releases/banking-4.json
ojob utils/wikiOntologyRelease.yaml action=import directory=/srv/customer-a/catalog scope=customer-a file=/srv/releases/banking-4.json
# Check the digest and the layers, then repeat the import:
#   digest=REVIEWED_DIGEST confirm=true
```

Add all printed pins, including those of ancestors, to the customer's grant. The command supports
local catalog folders. For a catalog on S3, call `MiniAOntologyLayers.install` from a trusted host.

## Use layers in a wiki

Enable `wikiontology`, then preview and attach the layers. Select only direct parents, because their
ancestors follow.

```sh
ojob utils/wikiOps.yaml wikiroot=/srv/wikis/customer-a wikifamilies=grants.json wikiontology=true operation=family.preview params='{"pins":["BANKING_PIN"]}'
ojob utils/wikiOps.yaml wikiroot=/srv/wikis/customer-a wikifamilies=grants.json wikiontology=true wikiaccess=rw confirm=true \
  operation=family.attach params='{"pins":["BANKING_PIN"],"revision":0,"digest":"PREVIEW_DIGEST"}'
```

`family.attach` and `family.rebase` need the `digest` of the preview whenever they change an ontology.

- Selections made before phase 2 without the `ontology` module stay as they are. Attach again to add it.
- Each inherited item shows its `layer`. An item that several layers describe shows the one that defined it.
- `ontologyIssues` in the preview lists contradictions between the layers. `ontology.model` with
  `view: issues` also lists the ones with this wiki.
- A manual edit or vocabulary entry that contradicts a layer has no effect on the inherited statement.
  It is kept and reported as `needs_exception`. The preview lists these under `contradicted`, so check
  it before you attach a layer. Then record an exception for each edit that should win.
- If two layers use one class name for different things, decide what it means here. See
  [Shared class names](#shared-class-names).
- Start every process that reads the wiki with the same grants, through `wikifamilies` or
  `MINIA_FAMILY_GRANTS`. Without them, the model is marked `partial` and reports `layers_unavailable`.
  The wiki keeps the names of its layers in `.mini-a-wiki-state/ontology-layers.json` for this check.
- While layers are unavailable, Discovery merges, proposals and primary imports are refused.

## Upgrade

1. **Move the children.** When `finance-core` has a new version, `family.impact` with the old pin lists
   the ontologies that still use it. For each, run `family.republishPreview` with `name`, the next
   `version` and the new `parents`, and then `family.republish` with the returned `digest`. The content
   stays the same.
2. **Release.** Copy the new versions to each customer scope and approve their pins, as described above.
   `family.status` then lists them in `upgrades`. An entry with `direct: false` arrives through a new
   version of a selected ontology.
3. **Preview.** Run `family.preview` with the new pins in the customer wiki. Nothing is changed.
4. **Apply.** Run `family.attach` with the same pins, the `revision` and the `digest`. If a page, the
   selection or an ontology has changed since, it stops with `revision_conflict`.
5. **Roll back.** `family.rollback` returns to the earlier selection without a new preview.

If a parent no longer has an item that the child uses, or now has a class with the same name as one of
the child's own, the republish preview lists it in `unresolved`. Use `replace`, such as
`{"Product":"Asset","Loan":"Loan"}`. The second example hands the child's own "Loan" to the parent.

| `ontologyEffect` | Meaning |
| --- | --- |
| `added`, `removed`, `renamed`, `deprecated` | Inherited items that change. `entries` and `pages` count their use in this wiki today |
| `contradicted`, `settled` | Contradictions that appear or disappear |
| `ambiguous` | Pages that use a class name with several meanings, without a decision |
| `moved` | Entries that end up in another class |
| `folded`, `joined` | Page labels and entries that fit into an inherited item after the change |
| `totals` | Full counts. Each list holds up to 200 items, the most used first |
| `available: false` | No comparison, for example because `wikiontology` is off. `reason` says why |

An entry's ID follows the ID of its inherited class, so a renamed class does not change it. The first
attach can give entries of that class a new ID.

## Phases

Each phase can ship alone. A wiki without an ontology layer must behave the same after every phase.

### Phase 1: publish and release a layer (done)

Changes in the new `js/wiki/mini-a-ontology-layers.js`, `js/wiki/mini-a-families.js` and `js/wiki/mini-a-wikiops.js`:

- Add the `ontology` module to `validate` and to the list of modules.
- Add the ontology proposal, stable IDs, rename matching and deprecation.
- Add the release digest, and the export and import commands in `utils/wikiOntologyRelease.yaml`.
- Show counts in `inspect`. The content is too large for a status result.
- `resolve` omits records without a source label when a selection filters by source. Report this for an
  ontology layer, which would otherwise disappear without a message.

Tests, run with `python3 -B tests/wikiOntologyLayers.py`:

- A published ontology reads back the same from the filesystem. Extend `tests/wikiFamiliesS3.js` for S3.
- Entries, paths, quotes and reviewer names from the seed wiki are absent unless selected.
- A confirmed rename keeps its ID. An unconfirmed rename and an undeprecated removal are refused.
- A reference to an undefined ID is refused.
- Existing format 1 and 2 artifacts keep their pins.
- A release imported into two scopes has different pins and the same release digests.
- A release contains no other module and no base scope name.
- A changed file, a missing ancestor and a reused name and version are refused. Nothing is then
  attachable in the customer scope.
- An import stopped halfway completes when it is run again.
- A grant for one customer cannot read a pin from another customer's scope or from the base scope.

### Phase 2: use layers in the model (done)

Changes in `js/wiki/mini-a-ontology-model.js`, `js/wiki/mini-a-wiki-ontology.js` and `js/wiki/mini-a-families.js`:

- Give the family host access to `catalog.layers()` from phase 1. It returns verified layers in order,
  with their parents, and keeps both sides of a conflict, which `resolve` drops.
- Combine the layers into one basis with `MiniAOntologyLayers.combine`, and give it to the code that
  already handles a primary import. Every row keeps the layer that stated it.
- Extend `importedBasis` and `primaryClasses`, so that Discovery merges, the advisor and
  `ontology.induce` also respect layers.
- Add layer pins to the cache key in `consolidated`. Keep the strict lookup, which passes empty imports,
  free of layers.
- Supply layers to every caller. The family host is created in WikiOps, but `js/wiki/mini-a-wiki.js`
  calls `MiniAWikiOntology.execute` directly. An agent and Studio must see the same model.
- If a grant is revoked or an artifact is missing, return `layers_unavailable` and mark the model as
  partial. Never build it silently without the layer.
- Until phase 5, refuse siblings that share a class name, with `layer_homonym`.

Tests:

- The diamond above contains `finance-core` once. Changing the order of parents changes nothing.
- Each item names the layer that it came from.
- A cycle, a missing ancestor, a revoked pin and two versions of one ancestor are refused.
- `wiki.answer` and exact-name lookups return the same with and without layers.
- The agent, WikiOps and Studio return the same model snapshot.
- A wiki without layers produces an identical export. Run `tests/wikiOntologyPrimary.js`,
  `tests/wikiOntologyModel.js` and `tests/wikiOntologyImport.js` unchanged.

### Phase 3: upgrade (done)

- Build the model before and after in `family.preview`, as `ontologyImport` does for an import.
- Group changes as added, renamed, deprecated, removed and contradicted. Count the affected entries and
  pages in this wiki.
- Bind attach and rebase to the preview digest, the selection revision and the model snapshot.
- Show in `family.status` the release digest and version of each layer, so an operator can find wikis
  that are behind without reading their content.
- Add `family.republish`. Use `family.impact` to list the children that still use the old parent.

Tests:

- From version 1 to 2, a renamed class keeps its pages, entries and relations.
- A changed page or selection between preview and apply gives `revision_conflict`.
- Rollback restores an identical export.
- An upgrade that needs two versions of `finance-core` is refused, and the message names both routes.

### Phase 4: exceptions (done)

- Add the exception store, `family.except`, scope rules and stale detection.
- Report a manual edit or vocabulary class that contradicts a layer as `needs_exception`. Offer to
  record one. Do not discard the edit.
- Before a first attach, the preview lists existing edits that would lose precedence.

Tests:

- An exception changes the wiki that records it, and not its parent or another wiki.
- An exception in `banking` reaches Customer A. A disagreement with `investments` is reported.
- An upgrade that changes the target makes the exception stale. One that does not leaves it valid.
- Rollback restores the earlier exceptions with the earlier layers.
- Stricter rules need no exception. Looser rules do.

### Phase 5: one name, several meanings (done)

This phase has the highest risk, because class names are keys throughout the model, rules, checks and
advisor.

- Give each class of a shared name its layer name when the layers are combined. Keys in
  `mini-a-ontology-model.js` then stay unique, and only names read from pages need a decision.
- Show `banking:Position` and `investments:Position` when a name is shared.
- When a page says only "Position", use the wiki's recorded decision for that page or folder. Without
  one, keep the page's class separate and report `ambiguous_layer_match`. Do not guess.
- Let a wiki record that two sibling classes mean the same thing.

Tests:

- Two "Position" classes stay separate through reconcile, export, import and Turtle.
- Adding a second parent does not change the ID of any existing class.
- Merge checks and the advisor use the right "Position".

### Phase 6: WikiMan and Studio (done)

- Show the layer graph with versions, available upgrades, conflicts and exceptions.
- Use one flow for choosing, previewing and applying. Show the origin beside each inherited item.
- Keep WikiMan and Studio equivalent, as `AGENTS.md` requires.

Tests: extend `tests/wikiFamiliesStudio.py`, and check light, dark and narrow layouts in a browser.
Check Back and Cancel in an interactive terminal.

## Limits

At 4,900 classes, 18,000 entries and 18,000 relations in three layers, reading took about 1 second,
combining 3 seconds and building the model 9 seconds. The same content as a primary import took 8
seconds to build. The combined result is kept in memory until the layers change. Typical ontologies
without thousands of entries take well under a second.

| Limit | Value | Source |
| --- | --- | --- |
| Depth and number of layers | 16 and 64 | Existing family limits |
| One artifact and all selected artifacts | 16 MiB and 32 MiB | Existing family limits |
| Classes and entries in one layer | 2,000 and 20,000 | Existing import limits |
| Classes and entries in all layers | 5,000 and 20,000 | Proposed |
| Exceptions in one wiki or layer | 500 | Enforced |
| Decisions about names in one wiki | 200 | Enforced |

Three levels, generic, area and customer, should cover most cases. Deeper graphs work, but make it
harder to explain where a rule came from.

## Risks

- **Precedence changes on attach.** Existing manual edits can lose to a layer. The preview lists
  them first, and an exception can keep the ones that matter.
- **Republishing.** Exact pins mean that a `finance-core` change passes through each area. This is
  deliberate, but it is real work for the maintainers.
- **Every release has a step per customer.** Each customer needs an import, a grant change and an
  upgrade. The commands can run from a script, but approval stays with a person. Customers will be on
  different versions, so keep deprecated items for several versions.
- **Revocation does not reach copies.** Removing a layer from the base scope leaves customer copies
  working. To withdraw one, its pin must be removed from each customer's grant.
- **Leaks.** Publishing from a customer wiki could expose names. Use a dedicated wiki to maintain each
  shared ontology, and keep `publish` and `capture` false in customer grants.
- **Silent test success.** `oaf -f` can exit with 0 after an error. The new test must print a final
  count, and its runner must check for it.

## Out of scope

- Version ranges and automatic upgrades
- Trust tiers between ordinary sources
- Live inheritance from a mounted wiki
- Automatic promotion from customer wikis. The base maintainer cannot see customer exceptions. A
  customer who wants a change to the base must send a proposal without customer details, which goes
  through the normal review
- Signed releases and a central list of which customer has which version

## Decisions

| Date | Decision | Reason |
| --- | --- | --- |
| 2027-01-01 | If parents disagree about an exception, the base's statement stays until the wiki decides | The base stays on top unless someone decides otherwise |
| 2027-01-01 | Exceptions can override a base, but must be recorded | Customers differ, and the difference must stay visible |
| 2027-01-01 | An ontology can have several parents, and parents can have parents | Finance areas share generic concepts |
| 2027-01-01 | One scope per customer, with approved layers copied in | Stronger isolation. The extra step in each release is accepted |
