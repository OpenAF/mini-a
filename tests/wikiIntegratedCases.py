"""External v1 ground truth. Only questions and documents are sent to OpenAF."""
DOMAINS = [
    ("billing", "Invoice", "Record", "Document", "INV12", "Bill", "ledger", "Payment"),
    ("inventory", "Sensor", "Device", "Asset", "T100", "Gauge", "registry", "Service"),
    ("support", "Ticket", "Incident", "Event", "S12", "Case", "tracking", "Review"),
]


def fixture(row):
    domain, kind, parent, top, item, alias, target, step = row
    lines = [f"# {domain}", "", f"{kind} is a subtype of {parent}",
             f"{parent} is a subtype of {top}", f"{item} is a {kind}",
             f"{alias} is an alias of {item}", f"{item} requires {step}",
             f"{item} maps to {target}", f"Draft maps to {target}",
             f"Draft does not map to {target}", "~~~", "Fake maps to Lost", "~~~"]
    cases = [(f"Is {alias} a {top}?", "supported", [6, 5, 3, 4]),
             (f"Is {item} a {parent}?", "supported", [5, 3]),
             (f"What does {item} require?", "supported", [7]),
             (f"What does {item} map to?", "supported", [8]),
             (f"What does {target} map to?", "unknown", []),
             ("What does Draft map to?", "disputed", [9, 10]),
             ("What does Fake map to?", "unknown", [])]
    return "\n".join(lines) + "\n", cases
