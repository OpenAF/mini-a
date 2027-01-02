"""Check the unrestricted stdio server with an isolated, revocable host grant."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
from wikiMcpSkills import server, tool

with tempfile.TemporaryDirectory() as work:
    home = Path(work).resolve()
    root = home / "wiki"
    root.mkdir()
    (root / "guide.md").write_text("# Widgets\n")
    catalog = home / "catalog"
    catalog.mkdir()
    grants = home / "grants.json"
    os.environ["MINIA_FAMILY_GRANTS"] = str(grants)
    grant = dict(root=str(root), directory=str(catalog), pins=[], scope="test", contract="test", mcp=True)
    grants.write_text(json.dumps([grant]))
    key = hashlib.sha256(json.dumps([str(root), "test", ""], separators=(",", ":")).encode()).hexdigest()
    selection = dict(revision=1, current=dict(pins=[], overlay={"definition:test/Table": {"value": "Private vocabulary"}}))
    (catalog / (key + ".selection")).write_text(json.dumps(selection))
    def search(**kwargs):
        return tool(rpc, "search", modern=False, query="Table", **kwargs)

    with server(home) as rpc:
        assert "Private vocabulary" not in json.dumps(search())
        assert "Private vocabulary" not in json.dumps(search(familyVocabulary=True))
        result = search(familyVocabulary=True, wiki="primary")
        assert "Private vocabulary" in json.dumps(result) and not result["localEvidence"], result
        grant["mcp"] = False
        grants.write_text(json.dumps([grant]))
        assert "Private vocabulary" not in json.dumps(search(familyVocabulary=True, wiki="primary"))

    # Only the server startup option can choose a grants file.
    os.environ.pop("MINIA_FAMILY_GRANTS")
    grant["mcp"] = True
    grants.write_text(json.dumps([grant]))
    with server(home, extra=["wikifamilies=grants.json"]) as rpc:
        result = search(familyVocabulary=True, wiki="primary")
        assert "Private vocabulary" in json.dumps(result) and not result["localEvidence"], result
        grants.write_text("[]")
        assert "Private vocabulary" not in json.dumps(search(familyVocabulary=True, wiki="primary"))
    print("MCP vocabulary isolation passed")
