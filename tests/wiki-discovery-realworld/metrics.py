"""Independent scoring of typed relations and evidence retrieval."""
from collections import Counter
import itertools
import json
import re
from score import score


def nasa(root):
    # Compare only the two typed, enumerable fields in the matched response.
    rows=json.loads((root/"public.json").read_text())
    reference=set()
    for call in rows:
        if call["source"]!="earth" or call["method"]!="tools/call":
            continue
        if call["params"]["arguments"].get("keyword")!="sea surface temperature":
            continue
        if call["result"].get("isError"):
            continue
        collections=json.loads(call["result"]["content"][0]["text"])["collections"]
        for item in collections:
            for field,predicate in [("instruments","hasInstrument"),("platforms","hasPlatform")]:
                reference.update((item["concept_id"],predicate,v) for v in item.get(field,[]))
    result={}
    for path in sorted(root.glob("trio-*-directed/trace.json")):
        events=json.loads(path.read_text())["events"]
        if "view" not in events[-1]:
            continue
        claims=events[-1]["view"]["claims"]
        output={(c["subjectLabel"],c["predicate"],c["objectLabel"]) for c in claims
                if c["predicate"] in ["hasPlatform","hasInstrument"]}
        result[path.parent.name]=dict(typed=score(output,reference),other=len(claims)-len(output))
    return result


def candidate_retrieval(root,targets):
    result={}
    tier=json.loads((root/"tier100.json").read_text())
    for path in sorted(root.glob("kube-*/trace.json")):
        events=json.loads(path.read_text())["events"]
        if "view" not in events[-1]:
            continue
        evidence=events[-1]["view"]["evidence"]
        result[path.parent.name]=candidate_hits(tier,targets,evidence)
    return result


def candidate_hits(tier,targets,evidence):
    # Exploratory offline rank fusion. The online ontology endpoint has a separate score.
    def terms(value):
        return set(re.findall("[a-z0-9]+",value.lower()))
    hits=Counter()
    for row in tier["queries"]:
        q=row["q"]
        ranked={k:row[k]["paths"] for k in ["lucene","graph"]}
        scores=Counter()
        for item in evidence:
            label=" ".join(item.get(k,"") for k in ["subjectLabel","predicate","objectLabel"])
            matches=terms(label)&terms(q)
            if matches and item.get("page"):
                scores[item["page"]]+=len(matches)
        ranked["candidate"] = sorted(scores,key=lambda p:(-scores[p],p))[:5]
        for n in range(1,4):
            for group in itertools.combinations(ranked,n):
                weights=Counter()
                for name in group:
                    for rank,page in enumerate(ranked[name]):
                        weights[page]+=1/(61+rank)
                hits["+".join(group)]+=int(targets[q] in sorted(weights,key=weights.get,reverse=True)[:5])
    return dict(hits)
