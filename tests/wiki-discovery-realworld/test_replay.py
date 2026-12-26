"""Exercise the frozen regression cases without starting providers or MCPs."""
import gzip
import json
from pathlib import Path
import tempfile
import unittest
from replay import archive,replay


class ReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work=tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.work.cleanup)
        cls.root=Path(cls.work.name)
        for name,value in json.loads(gzip.decompress(archive.read_bytes())).items():
            dest=cls.root/name
            assert dest.resolve().is_relative_to(cls.root.resolve())
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_text(value)
        cls.report=replay(cls.root)

    def test_partition_parent(self):
        if "pagilaBefore" not in self.report:
            tables=self.report["database"]["pagila"]["metadata"]["metrics"]["table"]
            self.assertEqual((tables["correct"],tables["expected"]),(21,21))
            return
        before=self.report["pagilaBefore"]["metrics"]["table"]
        after=self.report["database"]["pagila"]["metadata"]["metrics"]["table"]
        self.assertEqual((before["correct"],after["correct"],after["expected"]),(20,21,21))
        def names(file):
            rows=json.loads((self.root/file).read_text())
            return {r["subject"] for c in rows if c["name"]=="db-tables"
                    for r in c["reply"]["structuredContent"]["rows"]}
        self.assertEqual(names("pagila-metadata.json")-names("pagila-before.json"),{"payment"})

    def test_scopes_and_constraints(self):
        for db in self.report["database"].values():
            self.assertEqual(db["metadata"]["metrics"]["visibleFk"]["recall"],1)
            self.assertIsNone(db["metadata"]["metrics"]["constraint"])
            self.assertLess(db["metadata"]["metrics"]["fk"]["recall"],1)
            for metric in db["sql"]["metrics"].values():
                self.assertEqual((metric["precision"],metric["recall"]),(1,1))

    def test_public_models(self):
        self.assertEqual(len(self.report["trials"]),22 if "pagilaBefore" in self.report else 14)
        for trial in self.report["trials"].values():
            self.assertTrue(trial["ok"])
            self.assertEqual((trial["writes"],trial["verified"]),(0,0))
            self.assertLessEqual(trial["usd"],.05)
            self.assertLessEqual(trial["input"]+trial["output"],36864)
        typed=self.report["earthdata"]["trio-lc-directed"]["typed"]
        self.assertEqual(typed["correct"],typed["returned"])
        self.assertGreater(typed["correct"],0)
        if "candidates" not in self.report.get("declarations", {}).get("tier100", {}):
            self.assertEqual(typed["correct"],7)

    def test_completed_inventory(self):
        for tier, row in self.report["tiers"].items():
            if "batches" not in row:
                self.assertEqual(row["ontology"][1:],["time_limit","time_limit"])
                continue
            self.assertEqual(row["ontology"][0]["pending"],0)
            self.assertTrue(all(result["ok"] for result in row["ontology"]))
            self.assertGreaterEqual(row["hits5"]["graph"],row["rawGraphHits5"])
            cold = self.report.get("initialBrowse", {}).get(tier + "-ontology")
            if cold:
                self.assertTrue(cold[0]["ok"])
                self.assertEqual(cold[0]["pending"], 0)
                self.assertEqual(sum(cold[0]["batchChanges"]), self.report["declarations"][tier]["eligible"])
                self.assertEqual(row["changedTotal"], 0, "reopen should be idempotent")
            else:
                self.assertGreater(row["changedTotal"], 0)
        if "pagilaBefore" not in self.report:
            for mount in self.report["mounts"].values():
                self.assertEqual(mount["browse"],[True,True])

    def test_inventory_decisions(self):
        from replay import selectivity
        if "selectivity" not in self.report:
            self.skipTest("local selectivity control added in run four")
        rows = json.loads((self.root / "selectivity.json").read_text())
        self.assertEqual(set(rows), {"blank", "directed"})
        for mode, row in rows.items():
            score = self.report["selectivity"][mode]
            self.assertTrue(score.get("relationship"), score)
            self.assertEqual(score["distractions"], 0)
            for bad in ([True], [0, 0], [99], [0, 1, 2, 3, 4]):
                probe = dict(row, reply=json.dumps({"reads": bad}))
                self.assertFalse(selectivity(probe)["valid"])

    def test_candidate_evidence(self):
        if "candidates" not in self.report.get("declarations", {}).get("tier100", {}):
            self.skipTest("candidate audit was added in the third run")
        for label,record in self.report["declarations"].items():
            for row in record["candidates"]:
                self.assertIn(row["subject"],row["quote"])
                self.assertIn(row["object"],row["quote"])
                self.assertGreater(row["line"],0)
            if label in self.report["tiers"]:
                result=self.report["tiers"][label]["ontology"][0]
                self.assertEqual(len(record["candidates"]),result["proseCandidates"])
                self.assertEqual(record["rows"],result["statements"])
        for path in self.root.glob("db-*/trace.json"):
            events=json.loads(path.read_text())["events"]
            records={}
            for event in events:
                if not event.get("samples"):
                    continue
                samples=event["samples"]
                text="".join(s["excerpt"] for s in samples if s["block"]==samples[0]["block"])
                records[samples[0]["request"]]=json.loads(text)["rows"]
            for row in events[-1]["view"]["evidence"]:
                if row.get("method")!="structure":
                    continue
                self.assertEqual(row["support"],"candidate")
                pair={"subject":row["subjectLabel"],"object":row["objectLabel"]}
                self.assertIn(pair,records[row["request"]])
                self.assertIn(pair["subject"],row["excerpt"])
                self.assertIn(pair["object"],row["excerpt"])

    def test_recovery(self):
        data=json.loads((self.root/"recovery.json").read_text())
        for fault in ["normal","kill","disconnect","429","malformed"]:
            trial=data[fault]
            self.assertTrue(all(trial["checks"].values()),fault)
            expected={(r["subject"],r["object"]) for r in trial["rows"][1]}
            for view in ["query","reference"]:
                self.assertEqual(expected,{(r["subject"],r["object"]) for r in trial[view]["claims"]})

    def test_gateway_and_joins(self):
        self.assertEqual(self.report["gateway.json"],["[200, 200, 403, 403, 403]"])
        self.assertEqual(len(self.report["mounts"]),4)
        data=json.loads((self.root/"cross.json").read_text())
        self.assertEqual(data["records"][1],data["records"][-1])
        for stage in data["records"]:
            for entry in stage["entries"]:
                self.assertIn(entry["target"].split("/")[0][1:],stage["sources"])

    def test_provenance(self):
        for tier in self.report["tiers"].values():
            exact,total=tier["citationExact"]
            self.assertGreater(total,0)
            self.assertEqual(exact,total)
        self.assertEqual(len(self.report["federation"]),5)
        for stage in self.report["federation"]:
            self.assertEqual(stage["outside"],[])
        self.assertIs(self.report["federation"][-1]["removedReadable"],False)


if __name__=="__main__":
    unittest.main()
