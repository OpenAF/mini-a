"""Deterministic contracts for live captures, including PostgreSQL partition parents."""
import json
from score import database,base,score

assert score(set(),set())["precision"] is None
assert score({1,2},{2,3})["recall"]==.5
for db in ["adventure","pagila","chinook"]:
    for mode in ["metadata","sql"]:
        result=database(db,mode)
        assert not result["unexpected"],result
        metrics=result["metrics"]
        for key in ["table","column"]+(["visibleFk"] if mode=="metadata" else ["fk","constraint"]):
            assert metrics[key]["precision"]==metrics[key]["recall"]==1,(db,mode,key,metrics[key])
        print(db,mode,"exact within grant")
for path in list(base.glob("*-blank/trace.json")) + list(base.glob("*-directed/trace.json")):
    events=json.loads(path.read_text())["events"]
    runs=[e["run"] for e in events if "run" in e]
    assert len(runs)==1 and runs[0]["ok"] and runs[0]["verified"]==0,path
    assert runs[0]["calls"]<=6 and len([e for e in events if "reply" in e])<=4,path
    run=runs[0]
    allowed={(e["source"],t["name"]) for e in events if "granted" in e for t in e["granted"]}
    for call in run.get("exploration",{}).get("calls",[]):
        assert not call["write"] and (call["source"],call["name"]) in allowed,path
    assert all(c["state"]=="candidate" for c in events[-1]["view"]["claims"]),path
    assert run["budget"]["estimatedCostUsd"]<=.05,path

if (base/"recovery.json").exists():
    delta=json.loads((base/"recovery.json").read_text())
    for name in ["normal","kill","disconnect","429","malformed"]:
        assert all(delta[name]["checks"].values()),name
if (base/"gateway.json").exists():
    assert json.loads((base/"gateway.json").read_text())==[200,200,403,403,403]

# The early catalog-only check runs before models. Require all stages on the final pass.
if (base/"results.json").exists():
    report=json.loads((base/"results.json").read_text())
    expected={f"{kind}-{role}-{mode}" for kind in ("db","trio","kube")
              for role in (["main","lc","local"] if kind=="db" else ["main","lc"])
              for mode in ("blank","directed")}
    assert set(report["trials"])==expected
    for name in expected:
        trial=report["trials"][name]
        assert trial["input"]+trial["output"]<=36864,name
        assert trial["ok"] and not trial["writes"] and not trial["verified"],name
    assert "gateway.json" in report and "recovery" in report
    assert len(report["tiers"])==4 and len(report["mounts"])==4
    for label,tier in report["tiers"].items():
        exact,count=tier["citationExact"]
        assert count and exact==count
        # Replay retains timeout codes as strings. Fail the check with the affected tier.
        outcomes=tier["ontology"]
        assert len(outcomes)==3 and all(isinstance(row,dict) and row.get("ok") for row in outcomes),(label,outcomes)
        assert outcomes[0]["pending"]==0,label
    for mount in report["mounts"].values():
        assert mount["reconcile"]["pending"]==0 and mount["browse"]==[True,True]
    assert len(report["federation"])==5 and not any(s["outside"] for s in report["federation"])
    assert report["federation"][-1]["removedReadable"] is False
    navigation=[json.loads(line) for line in report["studio3.log"]]
    assert {row["theme"] for row in navigation}=={"light","dark"}
    assert all(row["history"] and not row["overflow"] for row in navigation)
    for label,result in report["regressions"].items():
        assert result["passed"]>0 and not result["failures"],result
        assert len(result["exitCodes"])==8
        for suite,code in result["exitCodes"].items():
            if code!="0":
                retry=report.get("serialRetries",{}).get(label,{}).get(suite)
                final=report.get("validation",{}).get("finalRetries",{})
                retry=final.get(label,{}).get(suite,retry)
                assert retry==0,(label,suite,code)
                print(label,"failed on first attempt and passed on retry",suite)
            else:
                assert code=="0",(label,suite,code)
    assert report["regressions"]["after"]["passed"]==report["regressions"]["before"]["passed"]
    final_codes=dict(line.split() for line in report["retry.txt"])
    assert len(final_codes)==6 and set(final_codes.values())=={"0"},final_codes
