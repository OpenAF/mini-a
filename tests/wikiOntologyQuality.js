// Measure what the ontology extractor finds against a small hand-labelled wiki.
// The labels were written from the page text. Never change one to match the extractor.
// Run with: oaf -f tests/wikiOntologyQuality.js
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var facts = MiniAOntologyFacts

// Each group is one wiki. "tuned" groups guide the rules and "held out" groups only check them.
var groups = {
  prose: {
    pages: {
      "message-queue.md": "# Message queue\n\nA message queue is a data channel that stores messages until a consumer reads them.\n",
      "kafka.md": "# Kafka\n\nKafka is a type of message broker for event streams.\n",
      "invoice.md": "# Invoice\n\nAn invoice is a type of commercial document that requests a payment.\n",
      "gateway.md": "# Edge Gateway\n\nThe Edge Gateway is a reverse proxy that terminates TLS.\n"
    },
    members: [["Kafka", "message broker"], ["Edge Gateway", "reverse proxy"]],
    taxonomy: [["message queue", "data channel"], ["invoice", "commercial document"]],
    concepts: ["message queue", "data channel", "invoice", "commercial document"],
    relations: []
  },
  inventory: {
    pages: {
      "ops/services.md": "# Services\n\n| Service | Database | Depends on | Team | Purpose |\n|---|---|---|---|---|\n" +
        "| Billing | orders-db | Catalog | Payments | Sends invoices. |\n| Catalog | items-db | - | Commerce | Lists products. |\n" +
        "| Checkout | orders-db, items-db | Billing, Catalog | Commerce | Takes orders. |\n| Audit | unknown-db | - | Payments | Records changes. |\n",
      "ops/databases.md": "# Databases\n\n| Database | Engine | Purpose |\n|---|---|---|\n| orders-db | PostgreSQL | Stores orders. |\n| items-db | MySQL | Stores products. |\n",
      "ops/teams.md": "# Teams\n\n| Team | Purpose |\n|---|---|\n| Payments | Handles money. |\n| Commerce | Runs the shop. |\n"
    },
    members: [["Billing", "service"], ["Catalog", "service"], ["Checkout", "service"], ["Audit", "service"], ["orders-db", "database"],
      ["items-db", "database"], ["Payments", "team"], ["Commerce", "team"]],
    taxonomy: [],
    relations: [["Billing", "database", "orders-db"], ["Catalog", "database", "items-db"], ["Checkout", "database", "orders-db"],
      ["Checkout", "database", "items-db"], ["Billing", "requires", "Catalog"], ["Checkout", "requires", "Billing"], ["Checkout", "requires", "Catalog"],
      ["Billing", "team", "Payments"], ["Catalog", "team", "Commerce"], ["Checkout", "team", "Commerce"], ["Audit", "team", "Payments"]],
    questions: [
      { ask: "Which services use orders-db?", predicate: "database", object: "orders-db", answer: ["Billing", "Checkout"] },
      { ask: "What does Checkout depend on?", predicate: "requires", subject: "Checkout", answer: ["Billing", "Catalog"] },
      { ask: "Which services does Payments own?", predicate: "team", object: "Payments", answer: ["Audit", "Billing"] }
    ]
  },
  glossary: {
    pages: {
      "glossary.md": "# Glossary\n\n| Term | Meaning |\n|---|---|\n| Settlement | The transfer that closes a payment. |\n| Ledger | A dated list of entries. |\n| `retryCount` | How often a transfer is tried. |\n",
      "concepts.md": "# Basics\n\n## Key concepts\n\n- **Chargeback**: A payment the bank reverses.\n",
      "ledgers.md": "# Ledgers\n\n| Ledger | Purpose |\n|---|---|\n| Cash book | Records cash. |\n\n## Parameters\n\n| Name | Type |\n|---|---|\n| `retryCount` | number |\n",
      "termos.md": "# Termos\n\nEsta página descreve os termos de uma loja e não inclui os testes.\n\n| Termo | Significado |\n|---|---|\n| Fatura | Um pedido de pagamento. |\n"
    },
    members: [["Cash book", "ledger"], ["retryCount", "parameter"]],
    taxonomy: [], relations: [], concepts: ["settlement", "chargeback", "fatura"]
  },
  headings: {
    pages: {
      "guide.md": "# Guide\n\n## Cookies\n\n- `session`: Keeps the login.\n- `theme`: Keeps the colours.\n\n" +
        "## Move skills between folders\n\n- **Drag**: Drops a skill.\n- **Menu**: Opens the picker.\n\n" +
        "## Undo last exchanges\n\n- **Shortcut**: Reverts one exchange.\n\n## What each source contains\n\n- **Local**: Files.\n\n" +
        "## Source contains\n\n- **Remote**: Links.\n\n## Search indices\n\n- `titles`: Page titles.\n- `bodies`: Page text.\n\n" +
        "## Run modes\n\n- `fast`: Skips checks.\n- `safe`: Runs checks.\n"
    },
    members: [["session", "cookie"], ["theme", "cookie"], ["titles", "search index"], ["bodies", "search index"], ["fast", "run mode"], ["safe", "run mode"]],
    taxonomy: [], relations: []
  },
  portuguese: {
    pages: {
      "servicos.md": "# Serviços\n\nEsta página descreve os serviços de uma loja e não inclui os testes.\n\n| Serviço | Base de dados | Descrição |\n|---|---|---|\n" +
        "| Faturação | encomendas-db | Envia faturas. |\n| Catálogo | artigos-db | Lista os produtos. |\n",
      "dados.md": "# Dados\n\nEsta página descreve as bases de dados de uma loja.\n\n| Base de dados | Descrição |\n|---|---|\n| encomendas-db | Guarda encomendas. |\n| artigos-db | Guarda artigos. |\n\n" +
        "## Parâmetros\n\n| Nome | Tipo | Obrigatório |\n|---|---|---|\n| `limite` | número | sim |\n| `modo` | texto | não |\n"
    },
    members: [["Faturação", "serviço"], ["Catálogo", "serviço"], ["encomendas-db", "base de dados"], ["artigos-db", "base de dados"],
      ["limite", "parâmetro"], ["modo", "parâmetro"]],
    taxonomy: [],
    relations: [["Faturação", "baseDeDados", "encomendas-db"], ["Catálogo", "baseDeDados", "artigos-db"]],
    questions: [{ ask: "Que serviço usa artigos-db?", predicate: "baseDeDados", object: "artigos-db", answer: ["Catálogo"] }]
  },
  markup: {
    pages: {
      "image.md": "# Caches\n\n<img src=\"a.png\" style=\"width:40%\">\n\n| Cache | Purpose |\n|---|---|\n| Hot tier | Keeps recent items. |\n",
      "details.md": "# Queues\n\n| Queue | Purpose |\n|---|---|\n| Mail queue | Sends mail. |\n\n<details>\n<summary>Old</summary>\n\n| Queue | Purpose |\n|---|---|\n| Folded queue | Sent mail. |\n\n</details>\n\n" +
        "| Queue | Purpose |\n|---|---|\n| Print queue | Prints labels. |\n",
      "open.md": "# Stores\n\n<div hidden>\n\n| Store | Purpose |\n|---|---|\n| Secret store | Hidden. |\n"
    },
    members: [["Hot tier", "cache"], ["Mail queue", "queue"], ["Print queue", "queue"]],
    taxonomy: [], relations: []
  },
  "held out": {
    pages: {
      "it/apps.md": "# Applications\n\n| Application | Server | Uses | Owner team |\n|---|---|---|---|\n| Payroll | srv-01 | Directory | People |\n| Directory | srv-02 | - | Platform |\n",
      "it/servers.md": "# Servers\n\n| Server | Region |\n|---|---|\n| srv-01 | north |\n| srv-02 | south |\n",
      "it/teams.md": "# Teams\n\n| Team | Purpose |\n|---|---|\n| People | Hires. |\n| Platform | Runs servers. |\n",
      "it/endpoint.md": "# Endpoint\n\nAn endpoint is a network address that accepts requests.\n",
      "it/clients.md": "# Client notes\n\n## Configure clients\n\n- **Desktop**: Opens settings.\n\n## Matrices\n\n- `identity`: Leaves a vector unchanged.\n",
      "es/servicios.md": "# Servicios\n\nEsta página describe los servicios de la tienda y las bases que usan.\n\n| Servicio | Descripción |\n|---|---|\n| Facturación | Envía facturas. |\n",
      "de/dienste.md": "# Dienste\n\nDiese Seite beschreibt die Dienste und nicht die Tests.\n\n| Dienst | Beschreibung |\n|---|---|\n| Abrechnung | Verschickt Rechnungen. |\n",
      "zh/fuwu.md": "# 服务\n\n| 服务 | 描述 |\n|---|---|\n| 账单 | 发送发票。 |\n| 目录 | 列出产品。 |\n"
    },
    members: [["Payroll", "application"], ["Directory", "application"], ["srv-01", "server"], ["srv-02", "server"], ["People", "team"], ["Platform", "team"],
      ["identity", "matrix"], ["Facturación", "servicio"], ["Abrechnung", "dienst"], ["账单", "服务"], ["目录", "服务"]],
    taxonomy: [["endpoint", "network address"]],
    concepts: ["endpoint", "network address"],
    relations: [["Payroll", "server", "srv-01"], ["Directory", "server", "srv-02"], ["Payroll", "uses", "Directory"],
      ["Payroll", "ownerTeam", "People"], ["Directory", "ownerTeam", "Platform"]],
    questions: [{ ask: "What runs on srv-01?", predicate: "server", object: "srv-01", answer: ["Payroll"] }]
  }
}

// These totals are what the current rules reach. Raise them with each improvement and never lower them.
var floors = {
  members: { hits: 38, wrong: 0 },
  concepts: { hits: 7, wrong: 0 },
  taxonomy: { hits: 2, wrong: 0 },
  relations: { hits: 18, wrong: 0 },
  questions: { hits: 5, wrong: 0 }
}

// Compare normalized statements and list both kinds of error.
function score(found, wanted) {
  var key = row => row.map(v => facts.classKey(v)).join(" / ")
  var a = new Set(found.map(key))
  var b = new Set(wanted.map(key))
  return { hits: Array.from(b).filter(k => a.has(k)).length, expected: b.size,
    missing: Array.from(b).filter(k => !a.has(k)), wrong: Array.from(a).filter(k => !b.has(k)) }
}

// Candidates await review, so only stated relations and memberships count here.
function measure(group) {
  var pages = Object.keys(group.pages).map(path => ({ path: path, source: "page:" + path,
    facts: facts.extract(group.pages[path], { path: path, metadata: {} }, {}) }))
  var model = MiniAOntologyModel.build({ claims: [], evidence: [], groups: [], pages: pages, wiki: "quality" })
  var documents = new Set(model.classes.filter(c => c.document).map(c => c.id))
  var relations = model.relations.filter(r => r.status !== "candidate" && !["references", "mentions", "partOf", "correspondsTo"].includes(r.predicate))
  var out = {
    members: score([].concat.apply([], model.instances.map(i => i.classes.map(c => [i.label, c.label]))), group.members),
    concepts: score((model.concepts || []).map(c => [c.label]), (group.concepts || []).map(c => [c])),
    taxonomy: score(model.taxonomy.filter(t => t.status !== "derived" && !documents.has(t.subject.id)).map(t => [t.subject.label, t.object.label]), group.taxonomy),
    relations: score(relations.map(r => [r.subject.label, r.predicate, r.object.label]), group.relations),
    questions: { hits: 0, expected: 0, missing: [], wrong: [] }
  }
  ;(group.questions || []).forEach(function(q) {
    var rows = relations.filter(r => r.predicate === q.predicate && (!q.subject || r.subject.label === q.subject) && (!q.object || r.object.label === q.object))
    var answer = Array.from(new Set(rows.map(r => q.subject ? r.object.label : r.subject.label))).sort()
    out.questions.expected++
    if (JSON.stringify(answer) === JSON.stringify(q.answer)) out.questions.hits++
    else out.questions.wrong.push(q.ask + " " + JSON.stringify(answer))
  })
  return out
}

var totals = {}
Object.keys(floors).forEach(part => totals[part] = { hits: 0, expected: 0, wrong: 0 })
Object.keys(groups).forEach(function(name) {
  var result = measure(groups[name])
  Object.keys(floors).forEach(function(part) {
    var s = result[part]
    totals[part].hits += s.hits
    totals[part].expected += s.expected
    totals[part].wrong += s.wrong.length
    if (s.missing.length || s.wrong.length) print("  " + name + " · " + part + " · missing " + JSON.stringify(s.missing) + " · wrong " + JSON.stringify(s.wrong))
  })
})
Object.keys(floors).forEach(part => print("QUALITY " + part + " · " + totals[part].hits + "/" + totals[part].expected + " found · " + totals[part].wrong + " wrong"))
Object.keys(floors).forEach(function(part) {
  if (totals[part].hits < floors[part].hits || totals[part].wrong > floors[part].wrong) throw new Error("Quality fell for " + part + ": " + JSON.stringify(totals[part]))
})
