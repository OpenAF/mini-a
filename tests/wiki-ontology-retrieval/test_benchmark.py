"""Regressions for paired coverage scoring and offline citation replay."""
from pathlib import Path
import tempfile
import unittest

from benchmark import freeze, read, replay_citations, review_packet, scoring, validate_review


class ProtocolTest(unittest.TestCase):
    def test_frozen_review(self):
        with tempfile.TemporaryDirectory() as work:
            corpus = Path(work)
            frozen = freeze(corpus)
            packet = review_packet(frozen, corpus)
            review = read(Path(__file__).with_name("review.json"))
            rows = validate_review(frozen, packet, review)
            self.assertEqual(len(rows), 30)
            self.assertEqual(sum(r["status"] == "answerable" for r in rows.values()), 24)
            review["packetHash"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "Review input differs"):
                validate_review(frozen, packet, review)

    def test_replay_utf16_and_integrity(self):
        pack = dict(corpora={"wiki": ["Page.md"]}, questions=[dict(id="q1", wiki="wiki")])
        with tempfile.TemporaryDirectory() as work:
            corpus = Path(work)
            (corpus / "wiki").mkdir()
            (corpus / "wiki" / "Page.md").write_bytes("é😀\r\nDefault 4\r\n".encode())
            import hashlib
            reference = dict(path="Page.md", start=5, end=14, text="Default 4", posting="1" * 40,
                             revision=hashlib.sha1((corpus / "wiki" / "Page.md").read_bytes()).hexdigest(),
                             **{"from": 2, "to": 2})
            row = dict(id="q1", wiki="wiki", arm="lexical", native=[reference], equal=[reference])
            self.assertEqual(replay_citations(pack, corpus, [row]), 2)
            reference["text"] = "Default 9"
            with self.assertRaisesRegex(ValueError, "invalid citation replay"):
                replay_citations(pack, corpus, [row])

    def test_all_parts_and_pairing(self):
        pack = dict(questions=[dict(id="q1", wiki="wiki")])
        review = dict(q1=dict(status="answerable"))
        row = dict(path="Page.md", start=3, end=12, text="Default 4")
        header = dict(path="Page.md", start=0, end=3, text="Hdr")
        gold = dict(q1=dict(anchors=[("Page.md", 3, 10)], qualified=[("Page.md", 0, 3), ("Page.md", 3, 12)]))
        arms = ["lexical", "graph", "unified", "ontology"]
        rows = [dict(id="q1", wiki="wiki", arm=arm, round=0, millis=5, partial=False, packetBytes=100, stops=[],
                     verifiedClaims=0, native=[row, header] if arm == "ontology" else [row],
                     equal=[row, header] if arm == "ontology" else [row]) for arm in arms]
        result = scoring(pack, review, gold, rows, 1, arms)
        self.assertEqual(result["summary"]["lexical"]["equal_anchors"], 1)
        self.assertEqual(result["summary"]["lexical"]["equal_qualified"], 0)
        self.assertEqual(result["paired"]["ontology:lexical:equal_qualified"]["gain"], 1)
        with self.assertRaisesRegex(ValueError, "Missing or repeated"):
            scoring(pack, review, gold, rows[:-1], 1, arms)


if __name__ == "__main__":
    unittest.main()
