// Read explicit structure from one page: tables, definition lists, schemas, declarations and links.
// Pure functions only. No file, model or network access, and no judgement about other pages.
// Standalone readers need the same markup rules as the full wiki loader.
if (typeof MiniADiscoveryAcquisition === "undefined") {
  if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")
  loadLib(__miniAPath("js/wiki/mini-a-discovery-policy.js"))
  loadLib(__miniAPath("js/wiki/mini-a-discovery-acquisition.js"))
}

var MiniAOntologyFacts = (function() {
  var version = 14
  // Lost items or relations make a page incomplete. Lost mentions or links only trim navigation.
  var limits = { chars: 1048576, json: 524288, items: 2000, mentions: 1000, links: 500, values: 40, sentences: 200, names: 200 }

  // Headings and columns that name a part of a document rather than a class of things.
  var notClasses = new Set(("note example step benefit advantage prerequisite basic detail question practice tip change " +
    "correction result limitation goal requirement consideration case issue section page content link reference " +
    "thing way reason pattern highlight update improvement fix table summary description overview usage date time " +
    "run status symptom check id no number test value input output before after area phase size arm situation need " +
    "topic problem cause action fact expectation decision finding observation total count score document guide " +
    "article file example text type kind set list collection group part form variety instance one item step day week " +
    "month year reading conclusion scenario difference constraint caveat assumption total row line word side lot " +
    "bit look version release evidence sample pass claim support hit reviewed rejected use create read where purpose " +
    "measure measurement trial experiment evaluation baseline workload failure concern distinction audit maintenance " +
    "verdict comparison millisecond ms inventory subset").split(" "))

  // Column names that say nothing about the class of their rows.
  var genericHeads = new Set("name key entry item path title element what identifier".split(" "))

  // Leading words that qualify a class without changing it.
  var qualifiers = new Set(("available supported common core built-in builtin key main other additional optional " +
    "required all basic advanced useful new standard general current more important major minor typical various " +
    "possible valid following existing default primary the a an some our your extra full complete quick first last " +
    "earlier later final latest recommended selected saved one two three four five six seven").split(" "))

  // Rows of these classes belong to an owner. Equal names in different owners are different things.
  var memberHeads = new Set("argument parameter option field property column execarg flag key method attribute setting".split(" "))

  // Small word lists for the other languages this reader knows. Any other language still gets
  // classes from its column names, but no translated column meanings or section classes.
  function words(text) {
    return new Set(text.split(" "))
  }
  var languages = {
    pt: { common: words("uma não são os das dos para com pelo também esta as"), articles: words("o a os as um uma"),
      heads: words("nome chave"), members: words("parâmetro opção campo argumento atributo coluna propriedade"),
      notClasses: words("nota exemplo passo página secção seção resumo introdução descrição total data valor número dado resultado detalhe pré-requisito"),
      columns: [[/^tipo(?: de dados)?$/i, "datatype"], [/^(?:valor )?(?:padrão|por defeito|por omissão|predefinido)$/i, "default"],
        [/^(?:descrição|definição|finalidade|objetivo|significado)$/i, "definition"], [/^obrigatório$/i, "mandatory"], [/^exemplos?$/i, "example"]],
      endings: [[/(?:ões|ães)$/, "ão"], [/ais$/, "al"], [/éis$/, "el"], [/eis$/, "el"], [/ns$/, "m"], [/([aeiouáéíóú][rz])es$/, "$1"], [/s$/, ""]] },
    es: { common: words("una los las del para con por esta que y son"), articles: words("el la los las un una"),
      heads: words("nombre clave"), members: words("parámetro opción campo argumento atributo columna propiedad"),
      notClasses: words("nota ejemplo paso página sección resumen introducción descripción total fecha valor número dato resultado detalle requisito"),
      columns: [[/^tipo(?: de datos?)?$/i, "datatype"], [/^(?:valor )?(?:predeterminado|por defecto)$/i, "default"],
        [/^(?:descripción|definición|propósito|objetivo|significado)$/i, "definition"], [/^(?:obligatorio|requerido)$/i, "mandatory"], [/^ejemplos?$/i, "example"]],
      endings: [[/iones$/, "ión"], [/([aeiouáéíóú][rldn])es$/, "$1"], [/s$/, ""]] },
    fr: { common: words("les des une est dans pour avec cette et sont du"), articles: words("le la les un une des"),
      heads: words("nom clé"), members: words("paramètre option champ argument attribut colonne propriété"),
      notClasses: words("note exemple étape page section résumé introduction description total date valeur numéro donnée résultat détail prérequis"),
      columns: [[/^type(?: de données)?$/i, "datatype"], [/^(?:valeur )?(?:par )?défaut$/i, "default"],
        [/^(?:description|définition|but|rôle|signification)$/i, "definition"], [/^(?:obligatoire|requis)$/i, "mandatory"], [/^exemples?$/i, "example"]],
      endings: [[/eaux$/, "eau"], [/aux$/, "al"], [/s$/, ""]] },
    de: { common: words("der die das und ist nicht eine mit für sind"), articles: words("der die das ein eine"),
      heads: words("name schlüssel"), members: words("parameter option feld argument attribut spalte eigenschaft"),
      notClasses: words("notiz beispiel schritt seite abschnitt zusammenfassung einleitung beschreibung summe datum wert nummer daten ergebnis"),
      columns: [[/^(?:daten)?typ$/i, "datatype"], [/^(?:standard(?:wert)?|vorgabe)$/i, "default"],
        [/^(?:beschreibung|definition|zweck|bedeutung)$/i, "definition"], [/^(?:pflicht|erforderlich)$/i, "mandatory"], [/^beispiele?$/i, "example"]] },
    zh: { articles: words(""), heads: words("名称 名字 键 项目"), members: words("参数 选项 字段 属性"),
      notClasses: words("步骤 示例 说明 总计 日期 值 编号 概述 备注 描述 结果 页面"),
      columns: [[/^(?:数据)?类型$/, "datatype"], [/^默认值?$/, "default"], [/^(?:描述|说明|用途|定义|含义)$/, "definition"], [/^(?:必填|必需)$/, "mandatory"], [/^示例$/, "example"]] }
  }
  Object.keys(languages).forEach(name => languages[name].members.forEach(word => memberHeads.add(word)))
  var english = words("the and of is to for with that are from")

  // Schema keys whose usual meaning differs from their spelling.
  var keyClasses = { expects: "argument", args: "argument", params: "parameter", execargs: "exec argument",
    typeargs: "type argument", deps: "dependency", props: "property", cmds: "command", opts: "option", envs: "variable",
    env: "variable", todo: "", steps: "", support: "", include: "" }

  // Fields with an established meaning. Other references keep the name of their field.
  var links = { deps: "requires", dependencies: "requires", depends_on: "requires", dependson: "requires", todo: "runs" }

  // Rows of a glossary explain general terms. They are not things of a class called "term".
  var glossaryHeads = new Set("term concept glossary terminology acronym abbreviation termo conceito término concepto terme begriff 术语 概念".split(" "))

  // Column names that state a relation instead of naming the class of their values.
  var relationHeads = { "depends on": "requires", dependencies: "requires", dependency: "requires", requires: "requires", uses: "uses",
    calls: "calls", "owned by": "ownedBy", "runs on": "runsOn", "stored in": "storedIn" }

  // Classes whose entries are people, and classes whose entries are groups of people.
  var personHeads = /(?:^| )(?:person|people|employee|engineer|developer|manager|director|lead|leader|colleague|staff|member|analyst|designer|architect|contact|pessoa|colaborador|funcionário|membro|persona|empleado|miembro|personne|employé|membre)$/
  var teamHeads = /(?:^| )(?:team|squad|crew|tribe|guild|chapter|unit|department|division|equipa|equipe|departamento|equipo|département)$/

  // Columns that say where a person stands. They apply only to tables about people or teams.
  var orgColumns = [
    [/^(?:reports? to|(?:line |direct )?manager|supervisor|boss|reporta a|gestor|chefia|chefe|reporta a|jefe|responsable|rattaché à|supérieur)$/i, "reportsTo"],
    [/^(?:(?:sub-?)?teams?|squads?|crew|tribe|department|division|equipas?|equipes?|departamento|equipos?|équipes?|département)$/i, "memberOf"],
    [/^(?:(?:job )?(?:role|title|position)|função|cargo|papel|puesto|rol|poste|rôle)$/i, "role"],
    [/^(?:e-?mail(?: address)?|correio|correo|courriel)$/i, "email"]
  ]
  var leadColumn = /^(?:(?:team |squad )?(?:lead|leader|manager|head)|líder|responsável|chefe|jefe|responsable|chef)$/i

  // Titles and headings that announce who works where.
  var orgContext = /\b(?:org(?:ani[sz]ation(?:al)?)?[- ](?:chart|structure)|organi[sz]ation|organigram|teams?(?:[- ](?:structure|organi[sz]ation|chart|hierarchy|members|directory))?|reporting (?:lines?|structure)|who['’]?s who)$|organograma|organigrama|organigramme|\bestrutura (?:da|das) equipas?\b|\bestructura del equipo\b/i
  var leadRole = /\b(?:lead|leader|head|manager|director|chief|líder|responsável|chefe|diretor|gestor|jefe|responsable|chef)\b/i
  var personRole = /\b(?:lead|leader|head|manager|director|chief|c[etfpio]o|vp|president|engineer|developer|analyst|designer|architect|consultant|specialist|administrator|coordinator|tester|intern|owner|master|líder|responsável|chefe|diretor|gestor|engenheir[oa]|programador[a]?|analista|arquitet[oa]|consultor[a]?|jefe|ingenier[oa]|responsable|chef|ingénieure?)\b/i

  // Two capitalized words can also name a product or a group. These words settle it.
  var unitWords = new Set(("platform data service services cloud engineering security operations support quality product products infrastructure " +
    "development design finance storage network client server browser engine cache bus web mobile core shared project projects program budget " +
    "calendar report reports release training planning system systems api team squad group department division unit office tools research " +
    "delivery business sales marketing customer payments billing search index queue database").split(" "))
  var particles = new Set("de da do dos das e van von der den la le di del du el y bin al".split(" "))

  // Recognize the shape of a personal name. The shape alone never proves that it names a person.
  function personName(name) {
    if (name.length > 64 || !/^[\p{Lu}][\p{L}\p{M}'’.-]*(?: [\p{L}\p{M}'’.-]+){0,5}$/u.test(name)) return false
    return name.split(" ").every(w => particles.has(w) || /^\p{Lu}/u.test(w) && !/^[\p{Lu}]{4,}$/u.test(w) && !unitWords.has(w.toLowerCase()))
  }

  // A given name alone can mean several people. Initials count as neither.
  function fullName(name) {
    return personName(name) && name.split(" ").filter(w => !particles.has(w) && w.replace(/[.'’-]/g, "").length > 1).length > 1
  }

  // Remove the word that marks a group, so "the Platform team" and "Platform" are one name.
  function teamName(name) {
    var m = /^(?:the )?(.+?) (?:sub-?)?(?:team|squad|crew|tribe|guild|department|division)$/i.exec(name) ||
      /^(?:[Tt]he )?(?:[Tt]eam|[Ss]quad|[Cc]rew|[Tt]ribe|[Dd]epartment|[Ee]quipa|[Ee]quipe|[Ee]quipo|[ÉéEe]quipe)(?: de| da| do)? (\p{Lu}.*)$/u.exec(name)
    if (m && validName(m[1]) && /^[\p{Lu}\p{N}]/u.test(m[1])) return m[1]
  }

  // Recognize the columns shared by most reference tables.
  var columns = [
    [/^(?:data ?)?types?$/i, "datatype"],
    [/^defaults?(?:\s*(?:value|\/.*))?$/i, "default"],
    [/^(?:description|purpose|meaning|summary|behaviou?r|what it does|details?|use|help|explanation|definition)\b/i, "definition"],
    [/^(?:mandatory|required)\??$/i, "mandatory"],
    [/^examples?$/i, "example"],
    [/^returns?(?: type)?$/i, "returns"],
    [/^(?:env(?:ironment)?(?: var(?:iable)?)?)$/i, "environmentVariable"],
    [/^since$/i, "since"]
  ]

  // Plurals that the spelling rules below would reduce to a word that does not exist.
  var irregular = { cookies: "cookie", movies: "movie", zombies: "zombie", calories: "calorie", series: "series", species: "species",
    indices: "index", matrices: "matrix", vertices: "vertex", appendices: "appendix", analyses: "analysis", hypotheses: "hypothesis",
    diagnoses: "diagnosis", syntheses: "synthesis", theses: "thesis", criteria: "criterion", phenomena: "phenomenon",
    people: "person", children: "child", schemata: "schema", caches: "cache", axes: "axis", leaves: "leaf", shelves: "shelf",
    lenses: "lens", databases: "database", canvases: "canvas", biases: "bias", viruses: "virus", quizzes: "quiz" }

  // Reduce only the final word. Leave singular nouns ending in s untouched.
  function singular(word) {
    var w = word.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(irregular, w)) return word[0] + irregular[w].slice(1)
    if (w.length < 4 || /(?:ss|us|is|as|os)$/.test(w)) return word
    if (/ies$/.test(w)) return w.length > 4 ? word.slice(0, -3) + "y" : word.slice(0, -1)
    if (/(?:sses|xes|shes|tches|nches|rches|aliases|statuses|zzes)$/.test(w)) return word.slice(0, -2)
    return /s$/.test(w) ? word.slice(0, -1) : word
  }

  // Romance nouns come first, so "bases de dados" loses the plural of its first words only.
  function singulars(list, endings) {
    var end = list.findIndex((w, i) => i && /^(?:de|do|da|dos|das|del|des|du|d|para|por|pour|con|com)$/i.test(w))
    return list.map(function(word, i) {
      var w = word.toLowerCase()
      if (end >= 0 && i >= end || w.length < 4 || /(?:ss|us)$/.test(w)) return word
      var rule = endings.find(e => e[0].test(w))
      return rule ? w.replace(rule[0], rule[1]) : word
    })
  }

  // Trust a declared language. Otherwise require several common words that outnumber the English ones.
  function language(raw, meta) {
    var declared = String(meta.lang || meta.language || "").toLowerCase().split(/[-_]/)[0]
    if (declared) return languages[declared] ? declared : __
    var sample = raw.slice(0, 20000).toLowerCase()
    // Kana marks Japanese, which shares characters but not these column names.
    if ((sample.match(/[\u4e00-\u9fff]/g) || []).length >= 4 && !/[\u3040-\u30ff]/.test(sample)) return "zh"
    var tokens = sample.match(/\p{L}+/gu) || []
    var count = set => tokens.filter(t => set.has(t)).length
    var best
    Object.keys(languages).forEach(function(name) {
      var n = languages[name].common ? count(languages[name].common) : 0
      if (n >= 3 && (!best || n > best.n)) best = { name: name, n: n }
    })
    if (best && best.n > count(english)) return best.name
  }

  // Remove inline Markdown and HTML while keeping the words a reader sees.
  function clean(text) {
    return String(text).replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
                       .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, a, b) => b || a)
                       .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
                       .replace(/<\/?[a-z][^>]{0,200}>/gi, " ")
                       .replace(/\\([|*_`])/g, "$1")
                       .replace(/\*\*|__|`/g, "")
                       .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|[.,;:)]|$)/g, "$1$2")
                       .replace(/\s+/g, " ").trim()
  }

  // A heading that starts with an instruction, or ends with a verb, describes a task.
  // Words that are also nouns, as in export formats or run modes, stay out of this list.
  var instructions = new Set(("add apply avoid choose configure connect convert create define delete deploy disable discover edit " +
    "enable ensure explain extend find follow generate get identify implement improve include ingest integrate keep learn make manage " +
    "migrate modify move prepare prevent protect recover remove rename replace resolve restore see select submit supply troubleshoot " +
    "understand undo uninstall use validate verify write").split(" "))
  var verbEndings = new Set("contains requires provides includes returns supports needs allows means depends becomes".split(" "))

  // Normalize a class name. Acronyms keep their capitals and other words are lower case.
  function className(text, plural, lang) {
    var local = languages[lang]
    var words = clean(String(text).normalize("NFC").replace(/`[^`]*`/g, " ").replace(/\bI\/O\b/g, "IO"))
      .replace(/^[^\p{L}]+/u, "")
      .replace(/\s*[(:—–].*$/, "")
      .replace(/\s+-\s.*$/, "")
      .replace(/[^\p{L}\p{M}\p{N} _-]+/gu, " ")
      .trim().split(/[\s_]+/).filter(Boolean)
    // Dotted names are identifiers. A leading verb describes the section, not the class.
    if (/\p{L}\.\p{L}|[,、，]/u.test(clean(text))) return
    while (words.length > 1 && (local && local.articles.has(words[0].toLowerCase()) || qualifiers.has(words[0].toLowerCase()) || plural && /^[a-z]{2,}ing$/i.test(words[0]))) words.shift()
    if (!words.length || words.length > 4) return
    if (plural && words.length > 1 && (instructions.has(words[0].toLowerCase()) || verbEndings.has(words[words.length - 1].toLowerCase()))) return
    if (!words.every(w => /^\p{L}[-\p{L}\p{M}\p{N}]*$/u.test(w))) return
    // Chinese has no plural. Only a heading that calls itself a list names a class.
    if (plural && /[\u3040-\u30ff\u4e00-\u9fff]/.test(words.join(""))) {
      if (words.length > 1 || !/.(?:列表|清单|一览)$/.test(words[0])) return
      return className(words[0].replace(/(?:列表|清单|一览)$/, ""), false, lang)
    }
    if (local) {
      var base = local.endings ? singulars(words, local.endings) : words
      if (plural && base.join(" ") === words.join(" ") || local.notClasses.has(base[0].toLowerCase()) && base.length === 1) return
      return base.map(w => /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase()).join(" ")
    }
    var last = words[words.length - 1]
    var one = singular(last)
    if (plural && one === last) return
    words[words.length - 1] = one
    if (one.length < 2 || notClasses.has(one.toLowerCase()) || !plural && /[^r]ing$/.test(one) && !/^(?:setting|binding)$/i.test(one)) return
    if (words.some(w => /^(?:and|or|of|to|for|in|on|with|by|from|how|why|when|what|is|are|not|vs|without|you|it|at|as|that|this|after|before|under|per|your|the|a|an|its|their|only|no)$/i.test(w))) return
    return words.map(w => /[A-Z].*[A-Z]/.test(w) && !/[a-z]{3}/.test(w) ? w : w.toLowerCase()).join(" ")
  }

  // Split compound identifiers so SalesOrder, sales-order and "sales order" share one key.
  function classKey(label) {
    return String(label).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_\s]+/g, " ").trim().toLowerCase()
  }

  function nameKey(name) {
    return String(name).trim().replace(/\(\)$/, "").replace(/\s+/g, " ").toLowerCase()
  }

  function isMember(label) {
    return memberHeads.has(classKey(label).split(" ").pop())
  }

  // Reduce a code span to its name. Commands with several words stay complete.
  function identifier(span) {
    var text = span.trim()
    var m = /^([\w.$-]+)=\S*$/.exec(text) || /^([\w.$]+)\([^)]*\)$/.exec(text) || /^(--?[\w-]+)(?:[= ].*)$/.exec(text)
    return m ? m[1] : text
  }

  // Accept short names with a letter. Sentences, numbers and hashes are not names.
  function validName(name) {
    return name.length > 0 && name.length <= 64 && /\p{L}/u.test(name) && !/^[a-f0-9]{16,}$/i.test(name) &&
      name.split(" ").length <= 5 && !/[.!?;]\s|[\x00-\x1f。！？；]|[.!?]$/.test(name) && !/^(?:true|false|null|none|yes|no|n\/a|total|all)$/i.test(name)
  }

  // One cell can list synonyms or related names as separate code spans.
  function cellNames(cell) {
    var text = cell.trim()
    var spans = text.match(/`[^`]+`/g)
    if (spans && !text.replace(/`[^`]+`/g, "").replace(/\((?:[^)]*)\)/g, "").replace(/\*\*/g, "").replace(/[\s,\/|]|\\\||\bor\b|\band\b/g, "")) {
      return spans.map(s => identifier(s.slice(1, -1))).filter(validName)
    }
    var linked = /^\*{0,2}\[`?([^\]`]+)`?\]\([^)]*\)\*{0,2}$/.exec(text)
    var name = linked ? identifier(linked[1]) : clean(text)
    return validName(name) ? [name] : []
  }

  // A cell can point at several entries. Prose in any part means the cell is a remark, not a list.
  function cellLinks(cell) {
    if (blank(clean(cell))) return []
    var names = cellNames(cell)
    if (!/`/.test(cell) && /[,;、，]/.test(cell)) {
      var parts = clean(cell).split(/\s*[,;、，]\s*/).filter(Boolean)
      names = parts.every(validName) ? parts : []
    }
    return Array.from(new Set(names)).slice(0, 10)
  }

  // Keep pipes inside code spans and escaped pipes in one cell.
  function cells(line) {
    var out = []
    var current = ""
    var code = false
    var text = line.trim().replace(/^\|/, "")
    for (var i = 0; i < text.length; i++) {
      var ch = text[i]
      if (ch === "\\" && text[i + 1] === "|") {
        current += "|"
        i++
      } else {
        if (ch === "`") code = !code
        if (ch === "|" && !(code && text.indexOf("`", i) >= 0)) {
          out.push(current.trim())
          current = ""
        } else current += ch
      }
    }
    if (current.trim()) out.push(current.trim())
    return out
  }

  function datatype(text) {
    var word = clean(text).toLowerCase().split(/[\s,(/|]/)[0]
    var names = { bool: "boolean", boolean: "boolean", int: "integer", integer: "integer", long: "integer", number: "number",
      float: "number", double: "number", str: "string", string: "string", text: "string", array: "array", list: "array",
      map: "object", object: "object", json: "object", func: "function", "function": "function",
      texto: "string", texte: "string", cadena: "string", "número": "number", nombre: "number", zahl: "number",
      inteiro: "integer", entero: "integer", entier: "integer", ganzzahl: "integer", booleano: "boolean", "booléen": "boolean",
      "文本": "string", "字符串": "string", "数字": "number", "整数": "integer", "布尔": "boolean" }
    return names[word] || (/^[a-z][\w.<>\[\]-]{1,23}$/.test(word) ? word : __)
  }

  // Only an explicit introduction makes a list of code spans an enumeration.
  function enumeration(text) {
    var list = "((?:`[^`]{1,40}`(?:\\s*\\([^)]{0,60}\\))?\\s*(?:,\\s*(?:and|or)?|\\/|\\||or|and)\\s*)+`[^`]{1,40}`)"
    var m = new RegExp("\\b(?:one of|(?:accepts?|allowed|supported|valid|possible|available)(?: (?:values?|modes?|types?|levels?|options?))?|values?(?: are)?|modes?|levels?|strategy|policy)\\s*:?\\s*\\(?" + list, "i").exec(text) ||
      new RegExp("^\\s*" + list + "\\s*$").exec(text)
    if (!m) return
    var values = Array.from(new Set(m[1].replace(/\([^)]*\)/g, "").match(/`[^`]+`/g).map(s => s.slice(1, -1).trim())))
    if (values.length < 2 || values.length > limits.values || values.some(v => !v || /\s{2}|[=(){}]/.test(v))) return
    return values.map(v => v.replace(/^(["'])(.*)\1$/, "$2"))
  }

  // Literal properties use short column names and values. Longer text is prose.
  function property(header) {
    var words = clean(header).normalize("NFC").replace(/[^\p{L}\p{M}\p{N} ]+/gu, " ").trim().split(/\s+/)
    if (!words[0] || words.length > 3 || !words.every(w => /^\p{L}[\p{L}\p{M}\p{N}]*$/u.test(w))) return
    return words.map((w, i) => i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()).join("")
  }

  function blank(value) {
    return !value || /^(?:[-—–]+|n\/a|\?)$/i.test(value)
  }

  // Apply one recognized column or field to an item without inventing a value.
  function describe(item, kind, raw) {
    var value = clean(raw)
    if (blank(value)) return
    if (kind === "definition") {
      if (!item.d) item.d = value.slice(0, 300)
      var values = enumeration(raw)
      if (values && !item.e) item.e = values
      var fallback = /\(?\bdefaults?(?: is| to|:|=)\s*:?\s*`([^`]{1,60})`/i.exec(raw) || /\(default(?::|=| is)?\s+([^\s(),;]{1,40})\)/i.exec(raw)
      if (fallback && !item.p.default) item.p.default = fallback[1]
      return
    }
    if (kind === "datatype") {
      var choices = enumeration(raw)
      if (choices) {
        item.e = choices
        return
      }
      value = datatype(raw)
      if (!value) return
    }
    if (kind === "mandatory") {
      if (!/^(?:yes|no|true|false|required|optional|✅|✓|❌|✗|sim|não|sí|oui|ja|nein|是|否)/i.test(value)) return
      value = /^(?:yes|true|required|✅|✓|sim|sí|oui|ja|是)/i.test(value) ? "true" : "false"
    }
    if (value.length <= 80 && Object.keys(item.p).length < 8 && isUnDef(item.p[kind])) item.p[kind] = value
  }

  // Separate the converter metadata from the text a person wrote.
  function frontmatter(raw) {
    var m = /^---\r?\n([\s\S]{0,16384}?)\r?\n---\r?\n/.exec(raw)
    return m ? m[0].length : 0
  }

  // Read positions together with values so every fact cites its own serialized field.
  function parseJson(body, base) {
    var tokens = /"(?:[^"\\]|\\.)*"|[{}[\]]|[^\s,:{}[\]"]+/g
    var count = 0

    function next() {
      var token = tokens.exec(body)
      if (!token || ++count > 60000) throw new Error("layout")
      return token
    }

    function value(token, depth) {
      if (depth > 40) throw new Error("depth")
      var node = { a: base + token.index }
      var child
      if (token[0] === "{") {
        node.map = []
        while ((child = next())[0] !== "}") {
          var entry = value(next(), depth + 1)
          entry.key = JSON.parse(child[0])
          entry.a = base + child.index
          node.map.push(entry)
        }
      } else if (token[0] === "[") {
        node.list = []
        while ((child = next())[0] !== "]") node.list.push(value(child, depth + 1))
      } else node.v = JSON.parse(token[0])
      node.b = base + tokens.lastIndex
      return node
    }
    return value(next(), 0)
  }

  function field(node, names) {
    if (!node || !node.map) return
    for (var i = 0; i < names.length; i++) {
      var found = node.map.find(n => n.key === names[i] && isDef(n.v) && n.v !== null && String(n.v).length)
      if (found) return found
    }
  }

  // Interpret named records and JSON Schema properties. Other data stays uninterpreted.
  function schema(root, out) {
    function add(item) {
      if (out.items.length >= limits.items) {
        out.truncated = true
        return
      }
      out.items.push(item)
      return item
    }

    // Cite a record by its opening fields rather than its whole subtree.
    function cite(name, node) {
      return { a: name.a, b: Math.min(name.b, node.b) }
    }

    function record(node, cls, owner) {
      var name = field(node, ["name", "id", "title"])
      if (!name || !isString(name.v) || !validName(name.v)) return
      var at = cite(name, node)
      // An empty owner means the document itself.
      var item = { n: name.v, c: cls, o: owner || "", p: {}, s: "schema", a: at.a, b: at.b }
      var text = field(node, ["description", "desc", "summary", "help"])
      if (text && isString(text.v)) {
        describe(item, "definition", text.v)
        if (item.d) item.b = Math.max(item.b, text.b - at.a <= 1200 ? text.b : item.b)
      }
      var type = field(node, ["type", "datatype"])
      if (type && isString(type.v) && isMember(cls)) describe(item, "datatype", type.v)
      var needed = field(node, ["mandatory", "required"])
      if (needed && isBoolean(needed.v)) item.p.mandatory = String(needed.v)
      ;["default", "example"].forEach(function(key) {
        var found = field(node, [key])
        if (!found || String(found.v).length > 80) return
        item.p[key] = String(found.v)
        if (key === "default") {
          item.defaultStart = found.a
          item.defaultEnd = found.b
        }
      })
      // Remember plain text fields. They become links only if they name another record here.
      node.map.forEach(function(child) {
        if (child === name || child === text || child === type || out.references.length >= 2000) return
        ;(child.list || [child]).forEach(function(v) {
          if (isString(v.v) && validName(v.v)) out.references.push({ s: name.v, p: child.key, o: v.v, a: child.a, b: Math.min(child.b, child.a + 1200) })
        })
      })
      return add(item)
    }

    function walk(node, key, owner, depth, recorded) {
      if (depth > 24 || out.items.length >= limits.items) {
        out.truncated = true
        return
      }
      if (node.list) {
        var hint = String(key || "").toLowerCase()
        var cls = isDef(keyClasses[hint]) ? keyClasses[hint] : className(classKey(key || ""), true)
        node.list.forEach(function(child) {
          var item = cls && child.map ? record(child, cls, owner) : __
          walk(child, __, item ? item.n : owner, depth + 1, !!item)
        })
        return
      }
      if (!node.map) return

      // A name next to an input schema declares a callable tool. It owns its parameters.
      var signature = !recorded && node.map.find(n => /^(?:inputSchema|input_schema|parameters)$/.test(n.key) && n.map &&
        n.map.some(p => p.key === "properties"))
      if (signature) {
        var tool = record(node, "tool", owner)
        if (tool) owner = tool.n
      }
      var properties = node.map.find(n => n.key === "properties" && n.map)
      var type = field(node, ["type"])
      if (properties && type && type.v === "object") {
        var required = node.map.find(n => n.key === "required" && n.list)
        var names = required ? required.list.map(n => n.v) : []
        var kind = /^(?:inputschema|parameters|arguments|input_schema)$/i.test(String(key || "")) ? "parameter" : "property"
        properties.map.forEach(function(child) {
          if (!child.map || !validName(child.key)) return
          var item = { n: child.key, c: kind, o: owner || "", p: { mandatory: String(names.includes(child.key)) },
            s: "schema", a: child.a, b: Math.min(child.b, child.a + 1200) }
          var text = field(child, ["description"])
          if (text) describe(item, "definition", String(text.v))
          var form = field(child, ["type"])
          if (form) describe(item, "datatype", String(form.v))
          var choices = child.map.find(n => n.key === "enum" && n.list)
          if (choices && choices.list.length > 1 && choices.list.length <= limits.values) item.e = choices.list.map(n => String(n.v))
          var fallback = field(child, ["default"])
          if (fallback && String(fallback.v).length <= 80) {
            item.p.default = String(fallback.v)
            item.defaultStart = fallback.a
            item.defaultEnd = fallback.b
          }
          add(item)
          walk(child, child.key, child.key, depth + 1)
        })
      }
      node.map.forEach(function(child) {
        if (child === properties && type) return
        if (/^(?:dev|peer)?dependencies$/i.test(child.key) && child.map) {
          child.map.slice(0, 100).forEach(function(d) {
            if (validName(d.key) && isDef(d.v)) out.relations.push({ s: owner, p: "requires", o: d.key, a: d.a, b: d.b })
          })
          return
        }
        walk(child, child.key, owner, depth + 1)
      })
    }
    out.references = []
    walk(root, __, __, 0)
    ;(root.map || []).forEach(function(child) {
      ;(child.list || []).forEach(function(v) {
        if (isString(v.v) && validName(v.v)) out.references.push({ p: child.key, o: v.v, a: v.a, b: v.b })
      })
    })

    // Bind a reference to a record of this document. Equal text elsewhere is a coincidence.
    var names = new Set(out.items.filter(i => !isMember(i.c)).map(i => i.n))
    out.references.forEach(function(r) {
      if (!names.has(r.o) || r.s === r.o || out.relations.length >= limits.items || !/^[A-Za-z][\w-]{0,30}$/.test(r.p)) return
      out.relations.push(Object.assign(r, { p: links[r.p.toLowerCase()] || r.p }))
    })
    delete out.references
  }

  // The defined subject has to be the thing its heading names. Other sentences are not definitions.
  function definition(text, heading, start, end, out) {
    var plain = clean(text)
    // "A relay is a network device" is about every relay. "The relay" and "Kafka" name one thing.
    var article = /^An? (?=[A-Za-z])/.exec(plain)
    if (article) plain = plain.slice(article[0].length)
    var m = /^(?:The )?([A-Za-z][^.;:!?]{0,58}?)(?:\s+\(([^)]{2,40})\))?\s+(?:is|provides)\s+(an?|the)\s+([^.;:!?]{2,160})/.exec(plain)
    if (!m || / provides /.test(m[0].slice(0, m[0].length - m[4].length))) return
    var subject = m[1].trim()
    var a = classKey(subject)
    var b = classKey(clean(heading))
    var named = a === b || a.length >= 3 && (" " + b + " ").includes(" " + a + " ")
    if (!named || !validName(subject) || /^(?:it|this|that|there|here|each)\b/i.test(subject)) return
    var kindOf = /^(?:type|kind|form|subtype|variant)\s+of\s+(?:an?\s+)?(.+)$/i.exec(m[4])
    var phrase = (kindOf ? kindOf[1] : m[4]).split(/\s+(?:that|which|who|for|with|using|to|built|used|designed|backed|based|in|on|of|from|where|by|and|or|as|into|at|when|between|containing|providing|allowing|implemented|written|running|via|inside|over)\s|[,(]/)[0]
    var words = phrase.trim().split(/\s+/).slice(-3)
    var cls = className(words.join(" "))
    var sentence = /^[\s\S]{1,300}?[.!?](?=\s|$)/.exec(clean(text))
    if (article) {
      var concept = className(subject)
      var title = clean(heading)
      if (!cls || !concept || a !== b && a !== classKey(title.replace(/\S+$/, singular))) return
      out.items.push({ n: concept, c: cls, g: 1, p: {}, s: "definition", a: start, b: end, d: (sentence ? sentence[0] : clean(text)).slice(0, 300) })
      return
    }
    var item = { n: subject, p: {}, s: "definition", a: start, b: end, d: (sentence ? sentence[0] : plain).slice(0, 300) }
    if (cls && !/(?:ed|ly|ive|ous|able|ful|al)$/.test(cls.split(" ").pop())) item.c = cls
    if (m[2] && /^[A-Z][\w -]*$/.test(m[2])) item.al = [m[2]]
    out.items.push(item)
  }

  // Words that limit, deny or question the rest of a sentence.
  var hedges = new RegExp("\\b(?:not|no|never|neither|nor|or|except|until|unless|if|when|once|but|longer|anymore|" +
    "former|formerly|previously|temporarily|partly)\\b|n['’]t\\b", "i")

  // Visit each sentence that plainly states something and contains one of the given words.
  function sentences(text, start, words, out, visit) {
    var sentence = /\S[\s\S]*?(?:[.!?;](?=\s|$)|$)/g
    var m
    while ((m = sentence.exec(text))) {
      var raw = m[0].trimEnd()
      // Code samples, struck text and questions state nothing.
      if (!words.test(raw) || raw.length > 400 || /~~|[<>]|\?$/.test(raw) || /`[^`]*\s[^`]*`/.test(raw)) continue
      var plain = clean(raw).replace(/\s+/g, " ").replace(/[.;]$/, "")
      // "Once a day" is a schedule. Any other "once" is a condition.
      if (hedges.test(plain.replace(/\bonce (?:an?|per|every) /gi, ""))) continue
      if (out.relations.length >= limits.sentences) {
        out.trimmed = true
        return
      }
      visit(plain.replace(/, (?:which|who) .*$/, ""), raw, { q: 1, a: start + m.index, b: start + m.index + raw.length })
    }
  }

  // Read sentences that only state who owns something, such as "Basket owns Checkout and Pricing".
  // The names stay unresolved here. Only the complete model knows whether both are entries.
  function ownership(text, start, out) {
    sentences(text, start, /\b(?:own|maintain|look|care|responsible|charge)/i, out, function(plain, raw, span) {
      var name = "([^,:()\"“”'’]{1,80}?)"
      var several = "([^:()\"“”'’]{1,300}?)"
      var active = new RegExp("^" + name + " (owns|maintains|looks after|takes care of|is responsible for|is in charge of) (.+)$").exec(plain) ||
        new RegExp("^" + several + " (own|maintain|look after|take care of|are responsible for|are in charge of) (.+)$").exec(plain)
      var passive = new RegExp("^" + name + " is (owned|maintained|looked after) by (.+)$").exec(plain) ||
        new RegExp("^" + several + " are (owned|maintained|looked after) by (.+)$").exec(plain)
      var found = passive || active
      // In "their own limits" the word is not a verb.
      if (!found || /\b(?:its|their|your|our|his|her|my|whose)$/i.test(found[1])) return
      // A singular verb has one subject, so "Research and Development owns" names a single team.
      var single = /^(?:owns|maintains|looks|takes|is)\b/.test(found[2]) || passive && / is (?:owned|maintained|looked)/.test(plain)
      var subjects = single ? [found[1].replace(/^the /i, "")] : listed(found[1])
      var objects = listed(found[3])
      if (!subjects.length || !objects.length || subjects.length > 20 || objects.length > 20) return
      // Any owner can own. The softer verbs also describe software, so the model checks those owners.
      out.relations.push(Object.assign({ p: "ownedBy", things: passive ? subjects : objects, owners: passive ? objects : subjects,
        soft: /^own/.test(found[2]) ? __ : 1, whole: passive ? "things" : "owners" }, span))
    })
  }

  // Read sentences that state a reporting line or a place in a team.
  function placement(text, start, out) {
    sentences(text, start, /\b(?:reports? to|leads?|manages?|heads|led by|managed by|members? of|belongs? to|lead of|manager of|head of)\b/i, out, function(plain, raw, span) {
      if (/^(?:>|`)/.test(raw) || /`/.test(raw)) return
      var one = "([^,:()\"“”]{2,64}?)"
      var many = "([^:()\"“”]{2,200}?)"
      var found
      function people(text) {
        var names = listed(text)
        return names.length && names.length <= 20 && names.every(personName) ? names : __
      }
      function add(from, predicate, to) {
        out.relations.push(Object.assign({ org: predicate, from: from, to: to }, span))
      }
      if ((found = new RegExp("^" + one + " reports to " + one + "$").exec(plain)) || (found = new RegExp("^" + many + " report to " + one + "$").exec(plain))) {
        var staff = people(found[1])
        if (staff && personName(found[2])) staff.forEach(name => add({ n: name, c: "person" }, "reportsTo", { n: found[2], c: "person" }))
        return
      }
      found = new RegExp("^" + one + " (?:leads|heads|manages|is (?:the |a )?(?:team )?(?:lead|leader|manager|head) of) " + many + "$").exec(plain)
      var passive = !found && new RegExp("^" + one + " is (?:led|managed) by " + one + "$").exec(plain)
      if (passive) found = [passive[0], passive[2], passive[1]]
      if (found) {
        if (!personName(found[1])) return
        listed(found[2]).forEach(function(name) {
          var team = teamName(name)
          // Without the word "team", the complete model decides whether this names a person or a team.
          if (team || personName(name) || /^\p{Lu}/u.test(name)) add({ n: found[1], c: "person" }, team ? "leads" : "manages", { n: team || name, c: team ? "team" : __ })
        })
        return
      }
      found = new RegExp("^" + many + " (?:is (?:a |an )?(?:new )?member of|are members of|belongs? to) " + one + "$").exec(plain)
      if (!found) return
      var members = people(found[1])
      var group = teamName(found[2])
      if (members && (group || /^\p{Lu}/u.test(found[2]))) members.forEach(name => add({ n: name, c: "person" }, "memberOf", { n: group || found[2], c: group ? "team" : __ }))
    })
  }

  // Reduce an entry of an organization chart to its name, kind and role.
  function chartEntry(text) {
    var plain = clean(text)
    var led = /^(?:(?:sub-?)?team lead|squad lead|lead|leader|manager|head|director|líder|responsável|chefe|jefe|responsable)\s*[:–—-]\s*(.+)$/i.exec(plain)
    if (led) return personName(led[1]) ? { n: led[1], c: "person", role: plain.slice(0, plain.length - led[1].length).replace(/\s*[:–—-]\s*$/, ""), lead: true } : __
    var m = /^(.+?)\s*(?:\(([^()]{2,60})\)|\s[–—-]\s+(.{2,60})|[,:]\s+(.{2,60}))$/.exec(plain)
    var name = (m ? m[1] : plain).replace(/:$/, "")
    var role = m && (m[2] || m[3] || m[4])
    var team = teamName(name)
    if (team) return { n: team, c: "team" }
    if (role && personName(name) && personRole.test(role)) return { n: name, c: "person", role: role, lead: leadRole.test(role) }
    if (!m && fullName(name)) return { n: name }
  }

  // What a job does with its data. Some verbs name their target directly, others after a preposition.
  var jobVerbs = {
    reads: words("reads scans queries polls consumes fetches pulls collects extracts"),
    moves: words("copies moves transfers loads imports exports syncs streams sends"),
    writes: words("writes stores saves appends inserts pushes"),
    fills: words("fills populates updates refreshes rebuilds"),
    removes: words("removes deletes purges clears"),
    calls: words("calls invokes"),
    starts: words("starts triggers launches")
  }
  var jobVerb = [].concat.apply([], Object.keys(jobVerbs).map(kind => Array.from(jobVerbs[kind]))).join("|")
  var jobKinds = "job|cronjob|script|task|worker|pipeline|workflow|process"
  var jobSentence = new RegExp("^(?:the |our )?([^,:()\"“”'’]{1,60}?) (" + jobVerb + ") (.+)$", "i")
  var jobClause = new RegExp("(?:,\\s*(?:and\\s+)?(?:then\\s+)?|\\s+and\\s+(?:then\\s+)?|\\s+then\\s+)(?=(?:" + jobVerb + ")\\s)")

  // "The long-running job" describes a job. "The refresh-rates job" names one.
  function describes(name) {
    var parts = name.toLowerCase().split(/[-_]/)
    return /^(?:long|short|high|low|end|one|two|three|multi|single|non|pre|post|re|self|full|half|first|second|third|last|well|cross|real|up|in|on|off|out|per|front|back|time|event|user|client|server|data|so|above|below|old|new|same|ad|cron|batch)$/.test(parts[0]) ||
      /(?:ing|ed|en)$|^(?:off|time|level|priority|day|end|side|only|wide|specific|scale|term|hour|minute|week|month|free|safe|like|based|heavy|bound|intensive|critical|hoc|ready)$/.test(parts[parts.length - 1])
  }

  // Read what a job does, such as "The refresh-rates job reads the feed and fills rates-db".
  function activity(text, start, out) {
    sentences(text, start, new RegExp("\\b(?:" + jobVerb + ")\\b"), out, function(plain, raw, span) {
      var found = jobSentence.exec(plain)
      if (!found) return
      var name = found[1]
      var kind = new RegExp(" (?:cron |batch )?(" + jobKinds + ")$", "i").exec(name)
      if (kind) name = name.slice(0, kind.index)
      // Most sentences are about something else. Without "job", keep only a subject written as a name.
      var parts = name.split(" ")
      if (parts.length > 4 || /^(?:it|this|that|these|those|they|we|you|each|every|any|some|all|no|an?|if|then|when)$/i.test(parts[0])) return
      if (!kind && !parts.every(part => /^[A-Z0-9]|[a-z0-9][-_][a-z0-9]/.test(part))) return
      // Only an explicit identifier can introduce a job that no table or list describes.
      var named = kind && /^[\w.-]+$/.test(name) && (raw.includes("`" + name + "`") || /[a-z0-9][-_][a-z0-9]/i.test(name) && !describes(name))
      ;(found[2] + " " + found[3]).split(jobClause).forEach(function(clause) {
        targets(clause).forEach(function(row) {
          out.relations.push(Object.assign({ p: row[0], job: name, k: kind ? kind[1].toLowerCase() : __, x: named ? 1 : __, to: row[1] }, span))
        })
      })
    })
  }

  // Find the targets of one verb. The text before a preposition is what moves, not where it goes.
  function targets(clause) {
    var space = clause.indexOf(" ")
    var verb = clause.slice(0, space).toLowerCase()
    var rest = clause.slice(space)
    var is = kind => jobVerbs[kind].has(verb)
    var lead = rest.split(/ (?:from|to|into|in) /)[0]
    // Another subject and verb before the preposition mean that the target is not this job's.
    if (new RegExp(" and .* (?:" + jobVerb + ")\\b").test(lead)) return []
    var trail = / (?:with|after|before|every|each|at|for|by|using|via|during|on|once|daily|hourly|nightly|weekly|only|so|because|while|whenever|in|from|to|into|then)(?: .*)?$/
    // Drop trailing phrases until only names are left.
    function names(text) {
      while (trail.test(text)) text = text.replace(trail, "")
      return listed(text.trim())
    }
    var from = / from (.+?)(?= (?:to|into) |$)/.exec(rest)
    var into = / (?:to|into|in) (.+)$/.exec(rest)
    var out = []
    if (is("removes")) {
      if (from) out.push(["removesFrom", names(from[1])])
      return out
    }
    if (is("calls") || is("starts")) return [[is("calls") ? "calls" : "starts", names(rest)]]
    if (from) out.push(["reads", names(from[1])])
    if (is("fills")) out.push(["writes", names(rest)])
    else if ((is("moves") || is("writes")) && into) out.push(["writes", names(into[1])])
    else if (!from && /^(?:reads|scans|queries|polls|consumes)$/.test(verb)) out.push(["reads", names(rest)])
    else if (!from && verb === "writes") out.push(["writes", names(rest)])
    return out.filter(row => row[1].length && row[1].length <= 20)
  }

  // Split "A, B and C" into names without their articles.
  function listed(text) {
    return text.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).map(part => part.replace(/^(?:the|both) /i, "").trim())
      .filter(part => part.length > 0 && part.split(" ").length <= 5)
  }

  // Resolve a relative link inside the wiki. External and escaping targets are ignored.
  function target(path, href) {
    var link = String(href).split("#")[0].split("?")[0]
    try {
      link = decodeURIComponent(link)
    } catch (ignore) {
      return
    }
    if (!/\.md$/i.test(link) || /^[a-z][a-z0-9+.-]*:|^\/\/|\\/i.test(link)) return
    var parts = link[0] === "/" ? [] : path.split("/").slice(0, -1)
    var valid = true
    link.split("/").forEach(function(part) {
      if (!part || part === ".") return
      if (part !== "..") parts.push(part)
      else if (parts.length) parts.pop()
      else valid = false
    })
    if (valid) return parts.join("/")
  }

  // Extract every explicit statement of one page with exact character offsets.
  function extract(raw, page, helpers) {
    var out = { doc: {}, items: [], relations: [], mentions: [], links: [] }
    // Even the first heading can belong to a hidden container.
    var view = MiniADiscoveryAcquisition.readable(raw)
    if (view.hidden) {
      out.hidden = true
      out.doc.t = page.path
      return out
    }
    // Keep rolling offsets and the original source intact for every visible citation.
    raw = MiniADiscoveryAcquisition.mask(raw, view)
    var meta = page.metadata || {}
    if (view.partial) {
      // The index can derive metadata from hidden text. Keep only what the visible header states.
      out.withheld = true
      var header = raw.slice(0, frontmatter(raw))
      var stated = {}
      Object.keys(meta).forEach(function(key) {
        if (("\n" + header).includes("\n" + key + ":")) stated[key] = meta[key]
      })
      meta = stated
    }
    var h1 = /^# +([^\r\n]{1,160})/m.exec(raw)
    var code = isString(meta.source_language) && meta.source_language.length > 0
    var title = isString(meta.title) && meta.title.trim() ? meta.title.trim() : h1 ? clean(h1[1]) : page.path.replace(/\.md$/i, "")
    out.doc.t = title.slice(0, 160)
    if (isString(meta.description) && meta.description.trim()) out.doc.d = clean(meta.description).slice(0, 300)
    if (isString(meta.type) && /^[a-z][a-z -]{1,30}$/i.test(meta.type)) out.doc.k = meta.type.toLowerCase()
    if (code) out.doc.k = "source file"
    if (isString(meta.source) && meta.source.length <= 200) out.doc.s = meta.source
    var tags = isArray(meta.tags) ? meta.tags : isString(meta.tags) ? meta.tags.split(",") : []
    tags = tags.map(t => String(t).trim()).filter(t => /^[\w][\w .-]{0,40}$/.test(t)).slice(0, 20)
    if (tags.length) out.doc.g = tags
    if (raw.length > limits.chars) {
      out.truncated = true
      return out
    }
    var body = frontmatter(raw)

    // A converted structured source is one complete JSON fence below the title.
    var fence = /^# [^\n]+\n+```json\n/.exec(raw.slice(body))
    if (fence && isDef(meta.ingest_source_key) && /\n```\s*$/.test(raw)) {
      var base = body + fence[0].length
      var last = raw.lastIndexOf("\n```")
      if (last > base && last - base <= limits.json && raw.slice(base, last).indexOf("\n```") < 0) {
        var root
        try {
          root = parseJson(raw.slice(base, last), base)
        } catch (ignore) {
          out.invalid = true
          return out
        }
        // OpenAPI operations have their own validated reader.
        if (!field(root, ["openapi"])) schema(root, out)
        else if (helpers && helpers.structured) helpers.structured(raw, page).forEach(row => typed(row, out))
        return out
      }
      out.truncated = true
      return out
    }
    if (code) {
      if (helpers && helpers.symbols) helpers.symbols(raw, page).forEach(row => typed(row, out))
      return out
    }
    var lang = language(raw.slice(body), meta)
    if (lang) out.lang = lang
    if (helpers && helpers.rfc) helpers.rfc(raw, page).forEach(row => typed(row, out))
    prose(raw, body, page, out)
    return out
  }

  // Convert rows of the validated source readers to the same item format.
  function typed(row, out) {
    if (out.items.length >= limits.items || out.relations.length >= limits.items) {
      out.truncated = true
      return
    }
    var name = row.subject.includes("#") ? row.subject.slice(row.subject.indexOf("#") + 1) : row.subject
    var operation = /^(?:GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD|TRACE) \//.test(row.subject)
    if (row.predicate === "type") {
      var cls = classKey(row.object)
      out.items.push({ n: name, c: cls, o: "", p: {}, s: "code", a: row.start, b: row.end })
    } else if (row.predicate === "mapsTo" && row.subject.includes("#")) {
      out.items.push({ n: name, o: "", p: { value: row.object }, s: "code", a: row.start, b: row.end })
    } else if (row.predicate === "hasTitle" && /^RFC\d+$/.test(row.subject)) {
      out.items.push({ n: row.subject, c: "RFC", p: { title: row.object }, s: "schema", a: row.start, b: row.end })
    } else if (row.predicate === "hasPath") {
      out.items.push({ n: row.subject, c: "API operation", o: "", p: { path: row.object }, s: "schema", a: row.start, b: row.end })
    } else if (row.predicate === "implementsOperation") {
      out.items.push({ n: row.object, c: "API operation", o: "", al: [row.subject], p: {}, s: "schema", a: row.start, b: row.end })
    } else if (/^(?:defines[A-Z]\w+|(?:request|response)Directive)$/.test(row.predicate)) {
      // Definition sections of standards name both the member and its class.
      out.items.push({ n: row.object, c: classKey(row.predicate.replace(/^defines/, "")), p: {}, s: "schema", a: row.start, b: row.end })
      out.relations.push({ s: row.subject, p: row.predicate.startsWith("defines") ? "defines" : row.predicate, o: row.object, a: row.start, b: row.end })
    } else if (row.predicate === "statusClass") {
      out.items.push({ n: row.subject, c: "status code", p: { statusClass: row.object }, s: "schema", a: row.start, b: row.end })
    } else if (/^(?:requestSchema|responseSchema|referencesSchema)$/.test(row.predicate)) {
      var from = operation ? row.subject.replace(/ \d+$/, "").replace(/ default$/, "") : row.subject
      if (!operation) out.items.push({ n: row.subject, c: "API schema", o: "", p: {}, s: "schema", a: row.start, b: row.end })
      out.items.push({ n: row.object, c: "API schema", o: "", p: {}, s: "schema", a: row.start, b: row.end })
      out.relations.push({ s: from, p: row.predicate, o: row.object, a: row.start, b: row.end })
    } else if (/^(?:obsoletes|updates|normativelyReferences|informativelyReferences)$/.test(row.predicate)) {
      out.items.push({ n: row.object, c: "RFC", p: {}, s: "schema", a: row.start, b: row.end })
      out.relations.push({ s: row.subject, p: row.predicate, o: row.object, a: row.start, b: row.end })
    } else if (row.predicate === "requires") {
      out.relations.push({ s: __, p: "requires", o: row.object, a: row.start, b: row.end })
    }
  }

  // Walk visible Markdown once. Fences, comments and hidden HTML never contribute.
  function prose(raw, body, page, out) {
    var lines = raw.split("\n")
    var offset = 0
    var fence
    var hidden = false
    var headings = []
    var table
    var paragraph
    var seen = new Set()
    var linked = new Set()
    var called = new Set()
    var leads = 0
    var tables = 0
    var members = []
    var local = languages[out.lang]

    function heading() {
      return headings.length ? headings[headings.length - 1] : { text: out.doc.t, level: 0 }
    }

    // The nearest heading in the plural names the class of the entries below it.
    // A page title describes the page, so only sections qualify.
    function headingClass() {
      if (heading().level > 1) return className(heading().text, true, out.lang)
    }

    // Owner names come only from a heading that starts with an identifier.
    function owner() {
      var text = heading().text
      var m = /^`([^`]+)`/.exec(text) || /^([A-Za-z$][\w$]*(?:[._-][\w$]+)+)(?=$|\s)/.exec(clean(text))
      if (m && validName(identifier(m[1]))) return identifier(m[1])
    }

    function push(item) {
      if (item.c && glossaryHeads.has(item.c)) {
        item.g = 1
        delete item.c
      }
      if (out.items.length >= limits.items) out.truncated = true
      else out.items.push(item)
    }

    function closeTable() {
      var t = table
      table = __
      if (!t || !t.rows.length) return
      var head = className(t.head[0], false, out.lang)
      // Rows below an empty corner cell are aspects of a comparison.
      if (!clean(t.head[0])) return
      var named = t.rows.map(row => cellNames(row.cells[0] || ""))
      var places = t.head.map(function(label) {
        var column = orgColumns.find(c => c[0].test(clean(label).normalize("NFC")))
        return column && column[1]
      })
      // A manager, or a role next to a team or address, means that the rows are people.
      var staff = (places.includes("reportsTo") || places.includes("role") && (places.includes("memberOf") || places.includes("email"))) &&
        named.every(n => !n.length || n.length === 1 && personName(n[0]))
      // A short page does not reveal its language, so these three words for "name" always count here.
      if (!head || genericHeads.has(head) || local && local.heads.has(head) || staff && /^(?:nome|nombre|nom)$/.test(head)) {
        head = headingClass()
        if (staff && !(head && personHeads.test(head))) head = "person"
      }
      if (!head || t.head.length < 2) return
      var people = personHeads.test(head) && named.every(n => !n.length || n.length === 1 && personName(n[0]))
      var teams = teamHeads.test(head)
      if (named.filter(n => n.length).length * 2 < t.rows.length) return
      // Benchmark tables report measurements. Their rows are not members of a class.
      var known = t.head.map(label => (local ? local.columns : []).concat(columns).find(c => c[0].test(clean(label).normalize("NFC"))))
      if (!known.slice(1).some(k => k)) {
        var numeric = t.head.filter(function(label, n) {
          var values = n ? t.rows.map(row => clean(row.cells[n] || "")).filter(v => !blank(v)) : []
          // A time of day is a schedule, not a measurement.
          return values.length && values.filter(v => !/^\d{1,2}:\d{2}\b/.test(v) && /^[~≈<>+-]*\s*[$€]?\d/.test(v)).length / values.length > 0.6
        }).length
        if (numeric * 2 >= t.head.length - 1) return
      }
      // Only the complete model knows whether a value is an entry of the class its column names.
      var pointers = t.head.map(function(label, n) {
        if (!n || known[n] || people && ["reportsTo", "memberOf"].includes(places[n])) return
        if (teams && leadColumn.test(clean(label))) return
        var predicate = relationHeads[clean(label).toLowerCase()]
        if (predicate) return { predicate: predicate }
        var cls = className(label, false, out.lang)
        return cls && property(label) ? { predicate: property(label), cls: cls } : __
      })
      var member = isMember(head)
      var scope = member ? owner() : __
      tables++
      t.rows.forEach(function(row, i) {
        named[i].forEach(function(name) {
          var item = { n: name, c: head, p: {}, s: "table", a: row.a, b: row.b, headerStart: t.a, headerEnd: t.b }
          if (scope) {
            item.o = scope
            item.ownerStart = heading().start
            item.ownerEnd = heading().end
          }
          t.head.forEach(function(label, n) {
            if (!n || !row.cells[n]) return
            var kind = known[n] ? known[n][1] : property(label)
            var value = row.cells[n]
            // A row for several names lists one default for each of them or none that can be attributed.
            if (kind === "default" && named[i].length > 1) {
              var each = clean(value).split(/\s*[\/,]\s*/)
              if (each.length !== named[i].length) return
              value = each[named[i].indexOf(name)]
            }
            if (kind) describe(item, kind, value)
            if (pointers[n]) cellLinks(row.cells[n]).forEach(function(to) {
              if (!item.r) item.r = []
              item.r.push([pointers[n].predicate, to].concat(pointers[n].cls || []))
            })
          })
          if (member && !scope) members.push({ item: item, table: tables, heading: clean(heading().text).slice(0, 64) })
          if (named[i].length > 1 && !member) item.al = named[i].filter(other => other !== name)
          if (people || teams) seat(name, row, t, places, people)
          push(item)
        })
      })
    }

    // Turn the columns of a table about people or teams into directed links.
    function seat(name, row, t, places, people) {
      var span = { a: row.a, b: row.b, firm: 1 }
      if (chartless()) return
      t.head.forEach(function(label, n) {
        if (!n || !row.cells[n]) return
        cellLinks(row.cells[n]).forEach(function(to) {
          if (out.relations.length >= limits.items) {
            out.truncated = true
            return
          }
          if (!people) {
            if (leadColumn.test(clean(label)) && personName(to)) {
              out.relations.push(Object.assign({ org: "leads", from: { n: to, c: "person" }, to: { n: teamName(name) || name, c: "team" } }, span))
            }
          } else if (places[n] === "reportsTo" && personName(to)) {
            out.relations.push(Object.assign({ org: "reportsTo", from: { n: name, c: "person" }, to: { n: to, c: "person" } }, span))
          } else if (places[n] === "memberOf") {
            out.relations.push(Object.assign({ org: "memberOf", from: { n: name, c: "person" }, to: { n: teamName(to) || to, c: "team" } }, span))
          }
        })
      })
    }

    // Former or planned organizations do not describe the present one.
    function chartless() {
      return [out.doc.t].concat(headings.map(h => h.text)).some(text => /\b(?:former|previous|past|old|history|proposed|planned|examples?|template)\b/i.test(text))
    }

    // An indented entry belongs below the previous entry with a smaller indentation.
    var chart = []
    function chartLine(line, at) {
      var m = /^(\s*)(?:[-*+]|\d+[.)])\s+(.+?)\s*$/.exec(line)
      if (!m) return
      var depth = m[1].replace(/\t/g, "    ").length
      while (chart.length && chart[chart.length - 1].depth >= depth) chart.pop()
      var texts = [out.doc.t].concat(headings.map(h => clean(h.text)))
      if (chartless() || !texts.some(text => orgContext.test(text))) return
      var entry = chartEntry(m[2])
      var parent = chart[chart.length - 1]
      chart.push({ depth: depth, entry: entry })
      if (!entry || out.relations.length >= limits.sentences) return
      var span = { q: 1, a: at, b: at + line.length }
      function link(from, predicate, to) {
        out.relations.push(Object.assign({ org: predicate, from: { n: from.n, c: from.c }, to: { n: to.n, c: to.c } }, span))
      }
      if (parent) {
        // A name below an unreadable entry has no known place.
        if (!parent.entry) return
        var above = parent.entry
        if (!above.c) return
        // Below a person, a plain full name is another person. Below a team it is a member.
        if (!entry.c) entry.c = "person"
        if (entry.c === "person") link(entry, above.c === "person" ? "reportsTo" : "memberOf", above)
        else link(above.c === "person" ? above : entry, above.c === "person" ? "leads" : "partOf", above.c === "person" ? entry : above)
        if (above.c === "team" && entry.lead) link(entry, "leads", above)
      } else if (entry.c === "person") {
        // A section named after a team lists its people. A section named after a class does not name a team.
        var title = clean(heading().text)
        var team = teamName(title)
        if (!team && heading().level > 1 && !orgContext.test(title) && !className(title, true, out.lang) && !notClasses.has(title.toLowerCase()) &&
            /^\p{Lu}[\p{L}\p{N} &-]{1,40}$/u.test(title) && !fullName(title)) team = title
        if (team) {
          link(entry, "memberOf", { n: team, c: "team" })
          if (entry.lead) link(entry, "leads", { n: team, c: "team" })
        }
      }
      if (entry.role) push({ n: entry.n, c: "person", p: { role: entry.role }, s: "list", q: 1, a: at, b: at + line.length })
    }

    // Sections about the past or about plans do not say who owns something or what a job does now.
    function statements(text, at) {
      if (/\b(?:former|previous|past|old|history|proposed|planned|examples?)\b/i.test(heading().text)) return
      ownership(text, at, out)
      placement(text, at, out)
      activity(text, at, out)
    }

    // A list entry can continue on the next line. Read it only when the sentence ends here.
    function bullet(line, at, following) {
      var mark = /^\s{0,3}(?:[-*+]|\d+[.)])\s+/.exec(line)
      if (!mark || !/[.;]\s*$/.test(line) && following && following.trim() && !/^\s*(?:[-*+]|\d+[.)]|#{1,6})\s/.test(following)) return
      statements(line.slice(mark[0].length), at + mark[0].length)
    }

    function closeParagraph() {
      var p = paragraph
      paragraph = __
      if (!p) return
      var text = raw.slice(p.a, p.b)
      statements(text, p.a)
      // Read a definition only from the first paragraph below a heading.
      if (p.first && leads < 40) {
        leads++
        definition(text, heading().text, p.a, p.b, out)
      }
      // "commands such as `a`, `b`" explicitly classifies its members.
      var hearst = /\b([A-Za-z]+s)\s+(?:such as|including)\s+((?:`[^`\n]{1,60}`(?:,?\s+(?:and|or)\s+|,\s*)?){2,})/g
      var m
      while ((m = hearst.exec(text))) {
        var cls = className(m[1], true)
        if (!cls) continue
        m[2].match(/`[^`]+`/g).map(s => identifier(s.slice(1, -1))).filter(validName).forEach(function(name) {
          push({ n: name, c: cls, p: {}, s: "list", a: p.a + m.index, b: p.a + m.index + m[0].trimEnd().length })
        })
      }
    }

    // Record where full names appear. The complete model keeps only the ones that belong to a known person.
    function appearances(line, at) {
      var m
      var words = /\p{Lu}[\p{L}'’-]{1,24}(?: (?:d[aeo]s?|van|von|del|la|e|y|\p{Lu}[\p{L}'’-]{1,24})){1,4}/gu
      while (m = words.exec(line)) {
        if (!fullName(m[0]) || called.has(m[0])) continue
        if (called.size >= limits.names) {
          out.trimmed = true
          return
        }
        called.add(m[0])
        if (!out.names) out.names = []
        out.names.push([m[0], at + m.index])
      }
    }

    // Record names and links for later resolution against the complete vocabulary.
    function references(line, at) {
      var m
      var span = /`([^`\n]{2,64})`/g
      while ((m = span.exec(line))) {
        var name = identifier(m[1])
        if (!validName(name) || seen.has(nameKey(name))) continue
        if (out.mentions.length >= limits.mentions) {
          out.trimmed = true
          break
        }
        seen.add(nameKey(name))
        out.mentions.push([name, at + m.index])
      }
      var link = /\[[^\]\n]*\]\(([^)\s]+)[^)]*\)/g
      while ((m = link.exec(line))) {
        var path = target(page.path, m[1])
        if (!path || path === page.path || linked.has(path)) continue
        if (out.links.length >= limits.links) {
          out.trimmed = true
          break
        }
        linked.add(path)
        out.links.push([path, at + m.index, at + m.index + m[0].length])
      }
    }

    lines.forEach(function(value, i) {
      var at = offset
      offset += value.length + 1
      if (at < body) return
      var line = value.replace(/\r$/, "")
      var mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)
      if (fence) {
        if (mark && mark[1].startsWith(fence) && !line.slice(mark[0].length).trim()) fence = __
        return
      }
      if (mark && !hidden) {
        closeTable()
        closeParagraph()
        fence = mark[1]
        return
      }

      // Skip whole lines of comments and raw HTML blocks, including their boundaries.
      var opens = /<!--|<(?:pre|script|style|template|textarea)\b|<[a-z][^>]{0,512}\s(?:hidden|style\s*=|aria-hidden)/i.test(line)
      if (hidden || opens) {
        closeTable()
        closeParagraph()
        hidden = !/-->|<\/(?:pre|script|style|template|textarea)>/i.test(line) && (hidden || /<!--|<(?:pre|script|style|template|textarea)\b/i.test(line))
        return
      }
      var title = /^(#{1,6})\s+(.{1,160})$/.exec(line)
      if (title) {
        closeTable()
        closeParagraph()
        chart = []
        appearances(line, at)
        var level = title[1].length
        while (headings.length && headings[headings.length - 1].level >= level) headings.pop()
        var parent = headings.length ? className(headings[headings.length - 1].text, true, out.lang) : __
        var named = /^`([^`]+)`/.exec(title[2])
        if (parent && named && level > 2) {
          var id = identifier(named[1])
          if (validName(id)) push({ n: id, c: parent, p: {}, s: "heading", a: at, b: at + line.length })
        }
        headings.push({ text: title[2].replace(/\s+#+\s*$/, ""), level: level, fresh: true, start: at, end: at + line.length })
        return
      }
      references(line, at)
      appearances(line, at)
      if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) chartLine(line, at)
      else if (line.trim()) chart = []
      if (/^\s*\|?.*\|/.test(line) && (table || /^\s*\|?\s*:?-{2,}:?\s*\|[-:| ]*\r?$/.test(lines[i + 1] || ""))) {
        closeParagraph()
        if (!table) table = { head: cells(line), rows: [], a: at, b: at + line.length }
        else if (!/^\s*\|?\s*:?-{2,}:?\s*(?:\||$)[-:| ]*$/.test(line)) {
          table.rows.push({ cells: cells(line), a: at, b: at + line.length })
        }
        return
      }
      closeTable()
      if (!line.trim()) {
        closeParagraph()
        return
      }

      // A bold, linked or code term followed by a separator is a definition list entry.
      var entry = /^\s{0,3}[-*+]\s+(?:\*\*([^*]{1,80})\*\*|`([^`]{1,80})`|\[([^\]]{1,80})\]\([^)]*\))\s*(?:\(([^)]{1,60})\)\s*)?(:|—|–|-)?\s*(.*)$/.exec(line)
      if (entry) {
        closeParagraph()
        if (!entry[5]) bullet(line, at, lines[i + 1])
        var strong = entry[1] && /:$/.test(entry[1].trim())
        var label = (entry[1] || entry[2] || entry[3]).trim().replace(/:$/, "")
        var names = cellNames(entry[2] ? "`" + label + "`" : label)
        if (names.length && (entry[5] || strong) && entry[6].trim()) {
          var cls = headingClass()
          var item = { n: names[0], p: {}, s: "list", a: at, b: at + line.length }
          if (cls) item.c = cls
          if (cls && isMember(cls) && owner()) item.o = owner()
          // Emphasis alone is weak evidence of membership. An identifier or a link is explicit.
          if (cls && !entry[2] && !entry[3] && !/`/.test(entry[1])) item.q = 1
          describe(item, "definition", entry[6])
          // Without a class only an explicit identifier can enrich a known instance.
          if (cls || entry[2] || /`/.test(entry[1] || "")) push(item)
        }
        heading().fresh = false
        return
      }
      if (/^\s*(?:[-*+>]|\d+[.)])\s|^\s{4,}/.test(line)) {
        closeParagraph()
        bullet(line, at, lines[i + 1])
        heading().fresh = false
        return
      }
      if (!paragraph) {
        paragraph = { a: at, first: heading().fresh === true }
        heading().fresh = false
      }
      paragraph.b = at + line.length
    })
    closeTable()
    closeParagraph()

    // The same short name in several tables usually belongs to different operations.
    var repeated = new Map()
    members.forEach(function(entry) {
      var key = nameKey(entry.item.n)
      if (!repeated.has(key)) repeated.set(key, [])
      repeated.get(key).push(entry)
    })
    repeated.forEach(function(group, key) {
      if (new Set(group.map(e => e.table)).size < 2 || new Set(group.map(e => e.heading)).size < 2) return
      var differs = ["datatype", "default", "mandatory"].some(name =>
        new Set(group.map(e => e.item.p[name]).filter(isDef)).size > 1)
      if (key.length < 8 || differs) group.forEach(e => e.item.o = e.heading)
    })
  }

  return { version: version, extract: extract, classKey: classKey, className: className, nameKey: nameKey,
    isMember: isMember, personName: personName, fullName: fullName, personHeads: personHeads, teamHeads: teamHeads, singular: singular, validName: validName, datatype: datatype, notClasses: notClasses }
})()
