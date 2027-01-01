"""Measure the ontology that Discovery builds for wikis of different domains, with the configured model.

Each wiki starts with its base pages, then gains pages and, for some, an MCP source. Scores compare the result with
expected.json, which was written first. This sends the synthetic pages to the model in OAF_MODEL or OAF_LC_MODEL.

  python3 tests/wikiDiscoveryDomains.py [--role lc|main] [--keep folder] [--local] [--calls N] [--output N] [--width N] [domain ...]
"""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

HOME = Path(__file__).resolve().parent / "wiki-discovery-domains"


def serve(path):
    """List record IDs, then read one record at a time."""
    records = {k: v for group in json.loads(Path(path).read_text())["mcp"]["records"].values() for k, v in group.items()}
    for line in sys.stdin:
        request = json.loads(line)
        if "id" not in request:
            continue
        method = request["method"]
        reply = {"jsonrpc": "2.0", "id": request["id"]}
        if method == "initialize":
            reply["result"] = dict(protocolVersion=request["params"]["protocolVersion"], capabilities={"tools": {}},
                                   serverInfo=dict(name="records", version="1"))
        elif method == "tools/list":
            reply["result"] = dict(tools=[
                dict(name="list-records", description="List the IDs of all records", annotations=dict(readOnlyHint=True),
                     inputSchema=dict(type="object", properties={}, additionalProperties=False)),
                dict(name="get-record", description="Read one record by its ID", annotations=dict(readOnlyHint=True),
                     inputSchema=dict(type="object", properties=dict(id=dict(type="string", description="ID from list-records")),
                                      required=["id"], additionalProperties=False))])
        elif method == "tools/call":
            args = request["params"]["arguments"]
            data = dict(records=sorted(records)) if request["params"]["name"] == "list-records" else records.get(args["id"], {})
            reply["result"] = dict(content=[], structuredContent=data)
        else:
            reply["error"] = dict(code=-32601, message="Method not found")
        print(json.dumps(reply), flush=True)


SCRIPT = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var spec = JSON.parse(getEnv("SPEC"))
var args = { wikiroot: spec.root, wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true }
if (spec.mcp) args.mcp = [spec.mcp]
function report(key, value) { print("RESULT " + key + " " + JSON.stringify(value)) }
function run(action, params, other) {
  var runner = other || new MiniAWikiOps(args)
  return runner.execute(runner.spec(action, params), { confirm: true })
}
try {
  var cfg = new MiniAWikiOps(args).targetConfig()
  report("index", run("wiki.reindex"))
  if (!spec.local) {
    var catalog = MiniADiscoveryProfile.manage(cfg, { action: "catalog" })
    var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
    var p = active.profile
    var model = catalog.models.find(m => m.role === spec.role) || catalog.models[0]
    p.calls = spec.calls
    p.seconds = 300
    p.concurrency = spec.width
    p.sources[0].wiki.semantic = true
    p.exploration = { inputTokens: 16384, outputTokens: spec.output, recipient: model.recipient }
    if (spec.mcp && !p.sources.some(s => s.id === spec.mcp.id)) {
      var items = MiniADiscoveryExploration.catalog(cfg, spec.mcp.id).items
      p.sources.push({ id: spec.mcp.id, domain: "records", inventory: true,
        mcp: items.filter(t => t.approved).map(t => ({ name: t.name, digest: t.digest })) })
    }
    MiniADiscoveryProfile.manage(cfg, { action: "save", profile: p, revision: active.revision, confirm: true })
    // A new source changes what was approved, so it needs a new run. Both runs then feed one ontology.
    var id = spec.phase === "mcp" ? "records" : "study"
    var linked = new MiniAWikiOps(Object.assign({}, args, { wikiontologyruns: "study" }))
    var result = spec.phase === "growth" ? run("discovery.refresh", { runId: id }) :
      run("discovery.start", { runId: id, goal: spec.goal, focus: "auto" }, spec.phase === "mcp" ? linked : __)
    for (var i = 0; i < 4 && result.ok && result.status === "paused"; i++) result = run("discovery.resume", { runId: id })
    report("run", result)
    report("claims", run("discovery.query", { runId: id, limit: 1000 }))
  }
  var linked = new MiniAWikiOps(Object.assign(spec.local ? {} : { wikiontologyruns: spec.phase === "mcp" ? "study,records" : "study" }, args))
  report("reconcile", run("ontology.reconcile", {}, linked))
  ;["classes", "instances", "relations", "issues"].forEach(function(view) {
    var all = []
    var page
    do {
      page = run("ontology.model", { view: view, limit: 500, offset: all.length }, linked)
      all = all.concat(page.items || [])
    } while (page.items && page.items.length && all.length < page.total)
    report(view, page.ok === false ? page : { items: all, total: page.total, quality: page.quality })
  })
} catch (e) {
  printErr("Failed " + (e.discoveryCode || e) + " " + e.stack)
}
"""


def norm(text):
    text = re.sub(r"[^a-z0-9]+", " ", str(text).lower()).strip()
    return text if text.endswith("species") else re.sub(r"(?<=[a-z]{3})s$", "", text)


def split(name):
    return re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name).lower()


class Score:
    def __init__(self, expected, results, phases):
        self.e, self.r = expected, results
        self.names = {}
        for canonical, others in expected["aliases"].items():
            for other in others:
                self.names[norm(other)] = norm(canonical)
        self.classes = {c["id"]: c for c in results["classes"]["items"]}
        self.things = {i["id"]: i for i in results["instances"]["items"]}
        self.phases = phases

    def name(self, text):
        return self.names.get(norm(text), norm(text))

    def gather(self, part):
        out = []
        for phase in self.phases:
            source = self.e[part] if phase != "mcp" else self.e.get("mcp", {}).get(part, {})
            out.append(source if phase == "mcp" else source.get(phase, {}))
        return out

    def links(self):
        rows = [(self.name(r["subject"]["label"]), r["predicate"], self.name(r["object"]["label"]), r["status"])
                for r in self.r["relations"]["items"] if r["predicate"] not in ("mentions", "references", "correspondsTo")]
        return rows

    def parents(self):
        edges = set()
        label = {k: self.name(c["label"]) for k, c in self.classes.items()}
        for c in self.classes.values():
            for p in c.get("parents", []):
                p = p.get("id", p) if isinstance(p, dict) else p
                edges.add((self.name(c["label"]), label.get(p, self.name(p))))
        for i in self.things.values():
            for t in i.get("classes", []):
                t = t.get("id", t) if isinstance(t, dict) else t
                edges.add((self.name(i["label"]), label.get(t, self.name(t))))
        for a, p, b, _ in self.links():
            if re.fullmatch(r"type|subClassOf|isA|instanceOf|belongsTo(Class|Group|Category)?|has(Class|Category|Group|DrugClass)", p):
                edges.add((a, b))
        return edges

    def report(self):
        edges = self.parents()
        up = {}
        for a, b in edges:
            up.setdefault(a, set()).add(b)

        def reaches(a, b):
            seen, todo = set(), [a]
            while todo:
                for n in up.get(todo.pop(), ()):
                    if n == b:
                        return True
                    if n not in seen:
                        seen.add(n)
                        todo.append(n)
            return False

        out, missed = {}, {}
        # A named thing must exist as one entry and carry a type of the right kind.
        wanted = [(kind, n) for group in self.gather("entities") for kind, names in group.items() for n in names]
        labels = [self.name(i["label"]) for i in self.things.values() if not i.get("owner")] + [self.name(c["label"]) for c in self.classes.values()]
        found = [(k, n) for k, n in wanted if self.name(n) in labels]
        typed = [(k, n) for k, n in found if any(re.search(k, split(t)) for t in self.closure(up, self.name(n)))]
        doubles = [n for k, n in found if sum(1 for i in self.things.values() if not i.get("owner") and self.name(i["label"]) == self.name(n)) > 1]
        out["entities"] = [len(found), len(wanted)]
        out["typed"] = [len(typed), len(wanted)]
        missed["entities"] = [n for k, n in wanted if (k, n) not in found]
        missed["typed"] = [n + ": " + ", ".join(sorted(up.get(self.name(n), []))) for k, n in found if (k, n) not in typed]
        missed["duplicates"] = doubles
        taxonomy = [t for group in self.gather("taxonomy") for t in group]
        out["taxonomy"] = [sum(1 for a, b in taxonomy if reaches(self.name(a), self.name(b))), len(taxonomy)]
        missed["taxonomy"] = [f"{a} < {b}" for a, b in taxonomy if not reaches(self.name(a), self.name(b))]
        # Kinds that the pages do not state, for a person to judge. A kind given by the search plan is expected.
        known = set([self.name(n) for _, n in wanted]) | {self.name(x) for t in self.e["taxonomy"].values() for pair in t for x in pair}
        stated = {(self.name(a), self.name(b)) for t in self.e["taxonomy"].values() for a, b in t}
        missed["other kinds"] = sorted(f"{a} < {b}" for a, b in edges if a in known and b in known and (a, b) not in stated and
                                       not any(reaches(a, m) and reaches(m, b) for m in known - {a, b}))
        links = self.links()
        good, total, wrong, spread = 0, 0, set(), {}
        for kind, rule in self.e["relations"].items():
            pairs = [p for phase in self.phases for p in
                     (rule.get(phase, []) if phase != "mcp" else self.e.get("mcp", {}).get("relations", {}).get(kind, []))]
            truth = {(self.name(a), self.name(b)) for a, b in pairs}
            got = set()
            for a, p, b, _ in links:
                text = split(p)
                forward, inverse = re.search(rule["forward"], text), re.search(rule["inverse"], text)
                if (a, b) in truth and forward or (b, a) in truth and inverse:
                    got.add((a, b) if (a, b) in truth and forward else (b, a))
                    spread.setdefault(kind, set()).add(p)
                elif forward or inverse:
                    wrong.add((kind, a, p, b))
            good += len(got)
            total += len(truth)
            missed[kind] = [f"{a} > {b}" for a, b in sorted(truth - got)]
        # One predicate can fit two kinds. It is extra only if it is right for none of them.
        right = set()
        for kind, rule in self.e["relations"].items():
            pairs = [p for g in [rule.get("base", []), rule.get("growth", []), self.e.get("mcp", {}).get("relations", {}).get(kind, [])] for p in g]
            right |= {frozenset((self.name(a), self.name(b))) for a, b in pairs}
        right |= {frozenset((self.name(a), self.name(b))) for t in self.e["taxonomy"].values() for a, b in t}
        extra = sorted({f"{a} {p} {b}" for k, a, p, b in wrong if frozenset((a, b)) not in right})
        out["relations"] = [good, total]
        missed["extra"] = extra
        banned = {frozenset((self.name(a), self.name(b))) for a, b in self.e["forbidden"] + (self.e.get("outdated", []) if "growth" in self.phases else [])}
        broken = sorted({f"{a} {p} {b}" for a, p, b, _ in links if frozenset((a, b)) in banned})
        out["false statements"] = len(broken)
        missed["false statements"] = broken
        out["predicates"] = {k: sorted(v) for k, v in spread.items()}
        return out, missed

    @staticmethod
    def closure(up, name):
        seen, todo = {name}, [name]
        while todo:
            for n in up.get(todo.pop(), ()):
                if n not in seen:
                    seen.add(n)
                    todo.append(n)
        return seen - {name}


def study(domain, role, local, keep, calls=40, output=2048, width=1):
    expected = json.loads((HOME / domain / "expected.json").read_text())
    with tempfile.TemporaryDirectory() as folder:
        base = Path(folder).resolve()
        root = base / "wiki"
        env = {k: v for k, v in os.environ.items() if k not in ("MINIA_DISCOVERY_PROFILE", "OAF_MINI_A_WIKI_LEXICAL", "OAF_EMBED_MODEL", "OAF_DECIDE_MODEL")}
        env["MINIA_DISCOVERY_DIR"] = str(base / "operator")
        phases, lines = [], []
        for phase in ["base", "growth"] + (["mcp"] if "mcp" in expected and not local else []):
            phases.append(phase)
            spec = dict(root=str(root), role=role, local=local, phase=phase, goal=expected["goal"], calls=calls, output=output, width=width)
            if phase == "mcp":
                spec["mcp"] = dict(id="records", type="stdio", timeout=5000, cmd=[sys.executable, str(Path(__file__).resolve()), "serve",
                                   str(HOME / domain / "expected.json")],
                                   discovery=dict(readOnly=True, publicRelease=True, enforcedLimits=True, zeroCost=True, reads=["list-records", "get-record"]))
            else:
                shutil.copytree(HOME / domain / phase, root, dirs_exist_ok=True)
            env["SPEC"] = json.dumps(spec)
            proc = subprocess.run(["oaf", "-c", SCRIPT], text=True, env=env, timeout=1500, capture_output=True, stdin=subprocess.DEVNULL)
            results = {k: json.loads(v) for line in proc.stdout.splitlines() if line.startswith("RESULT ") for _, k, v in [line.split(" ", 2)]}
            if keep:
                Path(keep).mkdir(parents=True, exist_ok=True)
                (Path(keep) / f"{domain}-{phase}.json").write_text(json.dumps(results, indent=1))
                (Path(keep) / f"{domain}-{phase}.err").write_text(proc.stderr)
            if "relations" not in results or "items" not in results["relations"]:
                return [f"{domain} {phase}: FAILED {results.get('run')} {proc.stderr[-800:]}"]
            scores, missed = Score(expected, results, phases).report()
            run = results.get("run", {})
            lines.append(f"{domain} {phase}: " + " · ".join(f"{k} {v[0]}/{v[1]}" if isinstance(v, list) else f"{k} {v}" for k, v in scores.items() if k != "predicates") +
                         (f" · calls {run.get('calls')} {run.get('status')} {run.get('error', '')}" if run else ""))
            lines += [f"    predicates {k}: {', '.join(v)}" for k, v in scores["predicates"].items()]
            lines += [f"    {k}: {'; '.join(v)}" for k, v in missed.items() if v]
        return lines


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "serve":
        serve(sys.argv[2])
        sys.exit(0)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("domains", nargs="*")
    parser.add_argument("--role", default="lc")
    parser.add_argument("--keep")
    parser.add_argument("--local", action="store_true", help="read the pages without a model")
    parser.add_argument("--calls", type=int, default=40, help="call limit of each run")
    parser.add_argument("--output", type=int, default=2048, help="output tokens of each model call, up to 8192")
    parser.add_argument("--width", type=int, default=1, help="paths explored at the same time, up to 4")
    options = parser.parse_args()
    for name in options.domains or sorted(p.name for p in HOME.iterdir()):
        print("\n".join(study(name, options.role, options.local, options.keep, options.calls, options.output, options.width)), flush=True)
