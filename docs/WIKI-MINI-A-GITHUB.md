# Build a wiki and discover ontologies from OpenAF/mini-a

This walkthrough uses the README and four guides from [OpenAF/mini-a](https://github.com/OpenAF/mini-a). It creates a searchable wiki, a navigation graph, a page ontology and a semantic Discovery run. You can inspect the evidence without a model. Only the optional agent question uses your configured model.

Use Bash or Zsh with Git, Python 3 and OpenAF's `ojob` on your PATH. Run the steps in the same shell. Start in a directory where you want to keep the checkout.

## 1. Get the code and select the documents

The `wiki-discovery` branch contains the Discovery jobs. If you already have this branch checked out, start the second block from the repository root.

```sh
git clone --branch wiki-discovery https://github.com/OpenAF/mini-a.git
cd mini-a
```

Create a private working directory outside the checkout. Save the commit and copy only committed documents so local edits and generated files stay out of the wiki.

```sh
umask 077
work=$(mktemp -d "$HOME/mini-a-wiki.XXXXXXXX")
work=$(cd "$work" && pwd -P)
wiki="$work/wiki"
src="$work/source"
mkdir -p "$src/docs" "$wiki" "$work/semantic"
git rev-parse HEAD > "$work/revision"
rev=$(cat "$work/revision")
git archive "$rev" README.md docs/WIKI-QUICKSTART.md \
  docs/WIKI-GRAPH-V2.md docs/WIKI-RETRIEVAL-V2.md \
  docs/WORKERS-QUICKSTART.md | tar -xf - -C "$src"
find "$src" -type f
printf 'Keep this directory for later: %s\n' "$work"
```

Check that all five files appear. For broader documentation coverage, select more Markdown files in the archive command before ingesting. The optional staging job has a 50-file maximum per pass.

## 2. Optionally inspect the source before ingestion

`wikiDiscovery.yaml` stages the files and reports candidate relationships. It keeps its own state outside the wiki. Skip this step if you only want the ontology derived from indexed pages.

```sh
ojob utils/wikiDiscovery.yaml wikiroot="$wiki" source="$src" \
  state="$work/state" maxfiles=50 \
  goal="Identify Mini-A wiki commands, prerequisites and workflows"
```

Inspect the candidate count and any failures. The next step reads the same source directory directly.

## 3. Ingest the documents and build the graph

```sh
ojob utils/wikiHydrate.yaml wikiroot="$wiki" source="$src" \
  mode=none ingestmode=raw compact=false semantic=false \
  wikiretrievalv2=true usewikigraph=true

ojob utils/wikiOps.yaml operation=graph.stats wikiroot="$wiki" \
  wikiaccess=ro wikiretrievalv2=true usewikigraph=true
```

Look for five ingested files on the first run and nonzero graph nodes and edges. `ingestmode=raw` avoids model calls during ingestion. The graph records connections between pages and concepts. Semantic Discovery runs separately in step 5.

## 4. Extract the page ontology

Define a shortcut for wiki operations. It passes the same root and retrieval settings to each command. Reconciliation writes the local ontology, so it needs write access and confirmation.

```sh
mini_wiki_op() {
  ojob utils/wikiOps.yaml wikiroot="$wiki" wikiretrievalv2=true \
    usewikigraph=true wikiontology=true wikiunifiedretrieval=true "$@"
}

mini_wiki_op operation=ontology.reconcile wikiaccess=rw confirm=true
mini_wiki_op operation=ontology.status wikiaccess=ro
```

If `pending` is greater than zero, repeat reconciliation until it reaches zero. Inspect `skipped` as well. A page may contain useful prose candidates even if it has no explicit typed statements.

## 5. Discover relationships across the indexed pages

Create a private profile that grants Discovery access to the local wiki. The profile uses a separate store, disables model assistance and leaves publication off. The public audience allows the run to be linked to wiki answers. Use this profile for the public repository documents in this example.

```sh
export MINIA_DISCOVERY_PROFILE="$work/profile.json"
python3 - "$work" <<'PY'
import json
import sys
from pathlib import Path

work = Path(sys.argv[1])
profile = {
    "version": 1, "root": str(work / "wiki"), "store": str(work / "semantic"),
    "audience": "public", "control": True, "publish": False,
    "defaultAccess": "rw", "seconds": 30,
    "sources": [{
        "id": "pages", "domain": "wiki", "inventory": True,
        "wiki": {"scope": "all", "semantic": True, "links": True,
                 "statements": True, "modelAssistance": "off"}
    }]
}
(work / "profile.json").write_text(json.dumps(profile, indent=2))
PY

mini_wiki_discover() {
  ojob utils/wikiDiscover.yaml wikiroot="$wiki" wikiretrievalv2=true \
    runid=docs "$@"
}

mini_wiki_discover dryrun=true
mini_wiki_discover discoveryoperation=start wikiaccess=rw confirm=true
mini_wiki_discover discoveryoperation=query wikiaccess=ro \
  discoveryparams='{"view":"ontology","limit":20}'
```

Check for a completed run with zero failures. Inspect the returned edges and their evidence. A candidate is a tentative relationship that needs review. The [original five-file trial](WIKI-OPENAF-TRIAL.md) at commit `04b0be05` found 4 documented relationships and 87 candidates. Counts can change with the selected revision.

## 6. Link the run and query the combined ontology

Set the integration profile to the same absolute wiki root and the run ID `docs`. This lets the reader consult the saved Discovery evidence alongside the page ontology.

```sh
export MINIA_WIKI_INTEGRATION=$(python3 - "$wiki" <<'PY'
import json
import sys
print(json.dumps({"root": sys.argv[1], "wikiontology": True,
                  "wikiunifiedretrieval": True, "runs": ["docs"]}))
PY
)

mini_wiki_op operation=ontology.query wikiaccess=ro \
  params='{"browse":"index","limit":20}'
mini_wiki_op operation=wiki.answer wikiaccess=ro \
  params='{"question":"How do I hydrate a wiki without model calls?"}'
```

Inspect the ontology edges and follow the answer's citations to `source/docs/wiki-quickstart.md`. Look for `ingestmode=raw`. If you see `unknown`, check the excerpts and leads before treating the question as resolved. If the run is missing, verify both environment variables, the exact root path and the run ID.

## 7. Optionally ask the Mini-A agent

With `OAF_MODEL` configured, run the following from the checkout. The agent can send retrieved excerpts to the configured model.

```sh
ojob mini-a.yaml usewiki=true wikiroot="$wiki" wikiaccess=ro \
  wikiretrievalv2=true usewikigraph=true wikiontology=true \
  wikiunifiedretrieval=true useshell=false useutils=false maxsteps=8 \
  goal="How do I hydrate a wiki without model calls and then query it? Cite the wiki paths."
```

The expected answer includes `ingestmode=raw` for ingestion and `wikiquery=true` for querying.

## Refresh after a repository update

After updating the checkout, repeat the archive step with the new commit and the same source directory for the same five paths. Repeat hydration and reconciliation, then refresh the existing run.

```sh
mini_wiki_discover discoveryoperation=refresh wikiaccess=rw confirm=true
```

Repeat step 6 to inspect the new evidence. To reopen the wiki in a fresh shell, set `work` to the printed directory, restore `wiki="$work/wiki"` and `export MINIA_DISCOVERY_PROFILE="$work/profile.json"`, then recreate the shell functions and integration variable above.

See [Discovery](WIKI-DISCOVERY.md) for source selection and [Wiki integration](WIKI-INTEGRATION.md) for run linking and evidence handling.
