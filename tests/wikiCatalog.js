(function() {
  load('js/core/mini-a-common.js')
  load('js/wiki/mini-a-wiki.js')
  load('js/wiki/mini-a-mcp-wiki.js')
  var makeDir = function() { var d = String(java.io.File.createTempFile('catalog-test-', '').getCanonicalPath()); io.rm(d); io.mkdir(d); return d }
  var primary = function(mounts, extra, root) { return __miniAWikiCreatePrimary(__miniAWikiPrimaryConfig(merge({ backend: 'fs', root: root || '.', access: 'rw' }, extra || {}), root, mounts)) }
  exports.testCatalog = function() {
    var a = makeDir(), b = makeDir(), wm
    try {
      io.writeFileString(a + '/index.md', '---\ntitle: Alpha\ndescription: First library\n---\n# Alpha\nneedle')
      io.writeFileString(a + '/topic.md', '# Alpha topic\nneedle')
      io.writeFileString(b + '/topic.md', '# Topic\nneedle')
      wm = primary([{ name: 'alpha', root: a, label: 'Alpha Library' }, { name: 'beta', root: b, description: 'Second library' }], { usegraph: true, wikiretrievalv2: true })
      ow.test.assert(wm._backendType, 'catalog', 'mounts-only primary uses memory')
      ow.test.assert(isUnDef(wm._graph) && isUnDef(wm._retrievalV2) && isUnDef(wm._legacyRetrievalV2), true, 'no primary graph or V2 initialization')
      var page = wm.read('index.md')
      ow.test.assert(page.body.indexOf('[Alpha Library](@alpha/index.md)') >= 0, true, 'indexed mount link and label')
      ow.test.assert(page.body.indexOf('[beta](@beta/)') >= 0, true, 'missing index links to browsable root')
      ow.test.assert(page.body.indexOf('First library') >= 0 && page.body.indexOf('Second library') >= 0, true, 'descriptions')
      ow.test.assert(wm.open('index.md').title, 'Wiki Mount Catalog', 'open catalog metadata')
      ow.test.assert(wm.list('', { withMeta: true }).some(function(x) { return x.path === 'index.md' }), true, 'list catalog')
      ow.test.assert(wm.tree('').index.exists, true, 'tree catalog')
      ow.test.assert(wm.browse('').nearest_index.exists, true, 'browse catalog')
      ow.test.assert(wm.browse('@beta/').direct_pages.length, 1, 'missing index root browsable')
      ow.test.assert(wm.context().wikis[0].generated, true, 'context identifies generated primary')
      ow.test.assert(wm.context().access, 'ro', 'rw cannot override catalog')
      ow.test.assert(isUnDef(wm.context().retrieval.fallbackReason), true, 'no primary reindex warning')
      ow.test.assert(wm.search('needle').length, 2, 'federation searches inherited unpublished V2 mounts')
      ow.test.assert(wm.search('needle', { wiki: 'beta' })[0].path, '@beta/topic.md', 'mount scoped search')
      ;[wm.write('test.md', {}, 'body'), wm.delete('index.md'), wm.move('index.md', 'other.md'), wm.init(), wm.reindex(), wm.compact(), wm.graph('build')].forEach(function(result) {
        ow.test.assert(result.ok, false, 'mutation rejected')
        ow.test.assert(result.error.indexOf('wikiroot') >= 0, true, 'actionable storage guidance')
      })
      ow.test.assert(isUnDef(wm.read('README.md')), true, 'cwd files inaccessible')
      ow.test.assert(wm.attach('alpha', { root: b + '/missing' }).ok, false, 'missing root cannot replace a working mount')
      ow.test.assert(wm.read('index.md').body.indexOf('@alpha/index.md') >= 0, true, 'failed replacement preserves catalog')
      ow.test.assert(wm.attach('alpha', { root: b }).ok, true, 'replace mount')
      ow.test.assert(wm.open('index.md').links.indexOf('@alpha/index.md') < 0, true, 'replacement invalidates navigation')
      ow.test.assert(wm.read('index.md').body.indexOf('First library') < 0, true, 'replacement invalidates content')
      wm.detach('alpha'); wm.detach('beta')
      ow.test.assert(wm.read('index.md').body.indexOf('No wikis') >= 0, true, 'empty catalog persists')
      ow.test.assert(wm._safeListPages('').join(','), 'index.md', 'empty catalog never falls back')
      ow.test.assert(wm.attach('missing-root', {}).ok, false, 'missing mount root cannot expose cwd')
      ow.test.assert(io.listFiles(a).files.length, 2, 'no primary or mount artifacts in first library')
      ow.test.assert(io.listFiles(b).files.length, 1, 'no primary or mount artifacts in second library')
    } finally { if (wm) wm.close(); io.rm(a); io.rm(b) }
  }
  exports.testGraphStats = function() {
    var a = makeDir(), b = makeDir(), writer, wm
    try {
      io.writeFileString(a + '/topic.md', '# Topic\n[Other](other.md)')
      io.writeFileString(a + '/other.md', '# Other')
      writer = new MiniAWikiManager({ root:a, access:'rw', usegraph:true })
      writer.graph('build')
      var expected = writer.graph('stats')
      writer.close(); writer = __
      var graphPath = a + '/.mini-a-wiki-graph/graph.json', before = io.readFileString(graphPath)
      wm = primary([{name:'alpha', root:a}, {name:'beta', root:a}, {name:'missing', root:b}, {name:'disabled', root:a, usegraph:false}], {usegraph:true})
      var stats = wm.graph('stats')
      ow.test.assert(stats.ok, true, 'catalog stats succeed without a primary graph')
      ow.test.assert(stats.scope, 'mounts', 'stats identify mounted scope')
      ow.test.assert(stats.nodes, expected.nodes * 2, 'totals count each mount separately')
      ow.test.assert(stats.edges, expected.edges * 2, 'edge totals')
      ow.test.assert(stats.communities, expected.communities * 2, 'community totals')
      ow.test.assert(stats.provenance.EXTRACTED, expected.provenance.EXTRACTED * 2, 'provenance totals')
      ow.test.assert(stats.available, 2, 'available graph count')
      ow.test.assert(stats.mounts.length, 4, 'missing and disabled mounts are reported')
      ow.test.assert(stats.mounts[2].error.indexOf('no graph is loaded') >= 0, true, 'missing graph distinguished from disabled')
      ow.test.assert(stats.mounts[3].error.indexOf('usewikigraph=true') >= 0, true, 'public flag in disabled diagnostic')
      ow.test.assert(wm.graph('query', {query:'topic'}).error.indexOf('catalog has no primary graph') >= 0, true, 'unsupported catalog operation has storage guidance')
      ow.test.assert(io.readFileString(graphPath), before, 'stats do not write mounted graph')
      ow.test.assert(io.listFiles(b).files.length, 0, 'stats do not create missing graph')
      wm.close(); wm = primary([{name:'alpha', root:a}])
      ow.test.assert(wm.graph('stats').error.indexOf('usewikigraph=true') >= 0, true, 'catalog graph remains opt-in')
      wm.close(); wm = primary([{name:'missing', root:b}], {usegraph:true})
      ow.test.assert(wm.graph('stats').available, 0, 'all-missing graphs remain visible')
      wm.detach('missing')
      ow.test.assert(wm.graph('stats').mounts.length, 0, 'empty catalog stats')
    } finally { if (writer) writer.close(); if (wm) wm.close(); io.rm(a); io.rm(b) }
  }
  exports.testSelection = function() {
    var a = makeDir(), wm, logs = []
    try {
      ;[__, '', [], '[]', '  '].forEach(function(m) { ow.test.assert(__miniAWikiPrimaryConfig({ backend: 'fs', root: '.' }, __, m).__catalog, false, 'empty mounts keep ordinary primary') })
      ow.test.assert(__miniAWikiPrimaryConfig({ backend: 'fs', root: '.' }, '.', [{name:'a'}]).__catalog, false, 'explicit dot wins')
      ;['s3', 's3fs', 'es', 'http', 'https'].forEach(function(b) { ow.test.assert(__miniAWikiPrimaryConfig({ backend:b }, __, [{name:'a'}]).__catalog, false, 'remote backend preserved') })
      ;['broken', '[{]', '[{}]', 42].forEach(function(m) { var error = ''; try { primary(m) } catch(e) { error = String(e) }; ow.test.assert(error.indexOf('wikimounts') >= 0, true, 'malformed configuration fails closed') })
      wm = __miniAWikiCreatePrimary(__miniAWikiPrimaryConfig({ access:'rw' }, __, [{ name:'bad', backend:'fs', root:a, wikilexical:{language:'invalid'} }]), function(level, msg) { logs.push(msg) })
      ow.test.assert(wm._catalog, true, 'failed attachments retain catalog')
      ow.test.assert(wm.mounts().length, 0, 'failed mount absent')
      ow.test.assert(logs.length > 0, true, 'attachment error reported')
      wm.close(); wm = primary([], {}, a)
      ow.test.assert(wm._catalog, false, 'empty list retains ordinary manager')
      wm.attach('later', { root:a })
      ow.test.assert(wm._catalog, false, 'interactive mount preserves primary')
      wm.close()
      io.writeFileString(a + '/synonyms.txt', 'boat,ship')
      wm = primary([{name:'relative', root:a}], { wikilexical:{ synonymsfile:'synonyms.txt' } })
      ow.test.assert(wm.mounts().length, 1, 'relative lexical resources resolved at mount root')
      ow.test.assert(wm._mounts[0].manager._lexicalConfig.synonyms[0][0], 'boat', 'mount inherits lexical rules')
    } finally { if (wm) wm.close(); io.rm(a) }
  }
  exports.testInitialization = function() {
    var dir = makeDir(), managers = [], savedManager = global.__wikiManager, savedTool = global.__wikiTool, savedMcp = global.__miniAMcpWiki
    var originalFs = MiniAWikiManager.prototype._makeFsBackend
    try {
      io.writeFileString(dir + '/topic.md', '---\ntitle: Needle page\ndescription: Needle content\n---\n# Needle\nneedle text')
      var mounts = [{ name: 'library', root: dir }], raw = JSON.stringify(mounts, null, 2)
      // Exercise the real initialization functions without constructing an LLM
      // or starting an interactive console. Reject any accidental cwd backend.
      MiniAWikiManager.prototype._makeFsBackend = function(cfg) {
        if (!cfg.root || cfg.root === '.') throw new Error('TEST: attempted cwd backend')
        return originalFs.call(this, cfg)
      }
      var source = io.readFileString('js/core/mini-a.js')
      var method = function(name, end) {
        var start = source.indexOf('MiniA.prototype.' + name + ' = ') + ('MiniA.prototype.' + name + ' = ').length
        return (new Function('return (' + source.substring(start, source.indexOf(end, start)).trim().replace(/;$/, '') + ')'))()
      }
      var agent = { fnI: function() {} }
      method('_initWiki', '// Virtual skill library').call(agent, { usewiki: true, wikiaccess: 'rw', wikimounts: raw })
      ow.test.assert(!!agent._wikiManager && agent._wikiManager._catalog, true, 'agent initialization selects catalog before fs')
      managers.push(agent._wikiManager)
      var initSkills = method('_initSkillWiki', 'MiniA.prototype._getDefaultMemoryWriteManager')
      initSkills.call(agent, { useskillswiki: true })
      ow.test.assert(agent._skillWikiManager === agent._wikiManager, true, 'shared skill library reuses catalog')
      initSkills.call(agent, { useskillswiki: true, skillwikimounts: mounts })
      ow.test.assert(!!agent._skillWikiManager && agent._skillWikiManager._catalog, true, 'dedicated skills array selects catalog')
      managers.push(agent._skillWikiManager)
      var consoleSource = io.readFileString('js/session/mini-a-session.js')
      var start = consoleSource.indexOf('  var webWikiManager, webSkillWikiManager'), end = consoleSource.indexOf('  function getWikiSubcommandCompletions()', start)
      var consoleInit = new Function('ensureAgentLoaded', 'adapter', 'sessionOptions', 'extraCLIArgs', 'activeAgent', consoleSource.substring(start, end) + '\nreturn [getConsoleWikiManager(), getConsoleSkillWikiManager()]')
      var consoleManagers = consoleInit(function() {}, __, { usewiki:true, usewikigraph:true, useskillswiki:true, skillwikimounts:raw }, { wikimounts:raw }, __)
      consoleManagers.forEach(function(wm) { ow.test.assert(!!wm && wm._catalog, true, 'console factory selects catalog'); managers.push(wm) })
      ow.test.assert(consoleManagers[0].graph('stats').scope, 'mounts', 'console public flag enables mounted graph stats')
      __miniAMcpWikiInit({ wikimounts: raw, wikiaccess:'rw' }, {})
      managers.push(global.__wikiManager)
      ow.test.assert(global.__wikiManager._catalog, true, 'MCP catalog')
      ow.test.assert(global.__wikiManager.mounts().length, 1, 'MCP pretty JSON mounts')
      __miniAMcpWikiInit({ wikimounts:raw, wikirestrict:true }, {})
      managers.push(global.__wikiManager)
      var result = __miniAMcpWikiRestrictedSearchImpl({ query:'needle' })
      ow.test.assert(JSON.stringify(result).indexOf('@library') < 0, true, 'restricted search hides mount paths')
      ow.test.assert(JSON.stringify(result).indexOf('ref') >= 0, true, 'restricted search issues opaque ref')
      var catalogResult = __miniAMcpWikiRestrictedSearchImpl({ query:'catalog' })
      ow.test.assert(JSON.stringify(catalogResult).indexOf('Wiki Mount Catalog') < 0, true, 'restricted search does not grant catalog navigation')
      ow.test.assert(io.listFiles(dir).files.length, 1, 'initialization creates no mount artifacts')
    } finally {
      MiniAWikiManager.prototype._makeFsBackend = originalFs
      managers.forEach(function(wm) { if (wm) wm.close() })
      global.__wikiManager = savedManager; global.__wikiTool = savedTool; global.__miniAMcpWiki = savedMcp
      io.rm(dir)
    }
  }
  exports.testPublishedRetrieval = function() {
    var dir = makeDir(), legacy = makeDir(), writer, wm
    try {
      io.writeFileString(dir + '/topic.md', '---\ntitle: Needle\n---\n# Needle\nneedle evidence')
      io.writeFileString(legacy + '/legacy.md', '# Legacy\nneedle legacy evidence')
      writer = new MiniAWikiManager({ root:dir, access:'rw', wikiretrievalv2:true })
      ow.test.assert(writer.reindex().ok, true, 'publish V2 fixture')
      writer.close(); writer = __
      wm = primary([{name:'v2', root:dir}, {name:'legacy', root:legacy, wikiretrievalv2:false}], { wikiretrievalv2:true })
      ow.test.assert(wm.search('needle').length, 2, 'mixed published V2 and legacy search')
      ow.test.assert(wm.search('needle', { wiki:'v2' })[0].path, '@v2/topic.md', 'published mount scoped search')
      ow.test.assert(wm.open('@v2/topic.md').path, '@v2/topic.md', 'mounted V2 open')
      ow.test.assert(wm.agenticRead('@v2/topic.md', { section:'needle' }).path, '@v2/topic.md', 'mounted V2 bounded read')
      var ptr = dir + '/.mini-a-wiki-serving/current.json'
      io.writeFileString(ptr, '{broken')
      ow.test.assert(isArray(wm.search('needle')), false, 'published mount failure is preserved')
      ow.test.assert(isString(wm.agenticRead('@v2/topic.md').error), true, 'bounded read preserves published mount failure')
    } finally { if (writer) writer.close(); if (wm) wm.close(); io.rm(dir); io.rm(legacy) }
  }
  // Create independent wikis with a published index and, optionally, saved statements.
  function publishOntology(root, name, body, reconcile) {
    var dir = root + '/' + name
    io.mkdir(dir)
    io.writeFileString(dir + '/Guide.md', body)
    var writer = new MiniAWikiManager({ root: dir, access: 'rw', wikiretrievalv2: true, wikiontology: true }, function() {})
    try {
      ow.test.assert(writer.reindex().ok, true, 'publish ' + name)
      if (reconcile !== false) ow.test.assert(writer.ontology('reconcile').ok, true, 'reconcile ' + name)
    } finally {
      writer.close()
    }
    return { name: name, root: dir }
  }

  exports.testOntologyMounts = function() {
    var root = makeDir()
    var flags = { wikiontology: true, wikiunifiedretrieval: true, wikiretrievalv2: true }
    var managers = []
    function open(mounts, extra, primaryRoot) {
      var wm = primary(mounts, merge(flags, extra || {}), primaryRoot)
      wm._setUsage(new MiniAWikiUsage())
      managers.push(wm)
      return wm
    }
    try {
      var sales = publishOntology(root, 'sales', '# Sales\n\nINV12 requires Payment\nSHARED requires Approval\nCLASH requires Alpha\n\n' +
        '| Command | Description |\n|---|---|\n| `sales sync` | Copies records after approval. |\n')
      var stock = publishOntology(root, 'stock', '# Stock\n\nBOX7 requires Label\nSHARED requires Approval\nCLASH requires Beta\n')
      var before = io.readFileString(sales.root + '/.mini-a-wiki-state/ontology.json')
      var wm = open([sales, stock])

      // The original defect: mounts without a primary recorded a failed answer for every goal.
      var proof = wm.agentAnswer('What does INV12 require?')
      ow.test.assert(proof.status, 'supported', 'a mounted ontology proves the answer')
      ow.test.assert(proof.answer.indexOf('INV12 requires Payment') >= 0, true, 'answer text')
      ow.test.assert(proof.claims[0].wiki, 'sales', 'claim names its wiki')
      ow.test.assert(proof.citations[0].page, '@sales/Guide.md', 'citation path can be opened')
      ow.test.assert(isObject(wm.read(proof.citations[0].page)), true, 'cited page opens from the catalog')
      ow.test.assert(proof.sources.length, 2, 'every wiki is reported')
      ow.test.assert(wm._usage.snapshot('ontology').ops_answer, 1, 'one logical call for all mounts')
      ow.test.assert(wm._usage.snapshot('ontology').ops_errors, 0, 'no error recorded')

      // Never join or choose between independent ontologies.
      ow.test.assert(wm.answer('What does SHARED require?').status, 'supported', 'matching proofs agree')
      var clash = wm.answer('What does CLASH require?')
      ow.test.assert(clash.status, 'ambiguous', 'different proofs are withheld')
      ow.test.assert(clash.answer, 'unknown', 'no answer picked by mount order')
      var chosen = wm.answer('What does CLASH require?', { wiki: 'stock' })
      ow.test.assert(chosen.claims[0].object.value, 'Beta', 'an explicit wiki resolves the ambiguity')

      // Scoped lookup never chooses a source by mount order.
      var lookup = { name: 'sales sync', kind: 'command' }
      var unscoped = wm.answer('Where is the command?', { ontologyLookup: lookup })
      ow.test.assert(unscoped.error, 'wiki_required', 'ontology lookup requires one wiki')
      var located = wm.answer('Where is the command?', { ontologyLookup: lookup, wiki: 'sales' }).ontologyLookup
      ow.test.assert(located.status, 'excerpts', 'named mount supplies an ontology excerpt')
      ow.test.assert(located.citations[0].page, '@sales/Guide.md', 'lookup citation opens the named mount')
      ow.test.assert(located.citations[0].passage.page, '@sales/Guide.md', 'lookup passage is qualified')
      var unrelated = wm.answer('Where is the command?', { ontologyLookup: lookup, wiki: 'stock' }).ontologyLookup
      ow.test.assert(unrelated.status, 'not_found', 'scoped lookup stays in the requested wiki')

      // Queries combine wikis. Views tied to one snapshot need a selected wiki.
      var edges = wm.ontology('query', { predicate: 'requires' }).edges
      ow.test.assert(edges.some(e => e.wiki === 'sales') && edges.some(e => e.wiki === 'stock'), true, 'query reads every mount')
      var page = wm.ontology('query', { predicate: 'requires', limit: 2 })
      ow.test.assert(page.edges.map(e => e.wiki).sort().join(), 'sales,stock', 'a short page includes both wikis')
      ow.test.assert(page.more, true, 'truncation is reported')
      ow.test.assert(wm.ontology('query', { browse: 'index' }).error, 'wiki_required', 'browse needs one wiki')
      ow.test.assert(wm.ontology('query', { browse: 'index', wiki: 'sales' }).ok, true, 'browse one mount')
      ow.test.assert(wm.ontology('status').wikis.length, 2, 'status of each mount')
      ow.test.assert(wm.ontology('query', { wiki: 'absent' }).error, 'unknown-wiki', 'unknown wiki rejected')
      ow.test.assert(wm.ontology('reconcile').error, 'wiki_read_only', 'mounts cannot be refreshed')
      ow.test.assert(wm.ontology('reconcile', { wiki: 'sales' }).error, 'wiki_read_only', 'selected mount cannot be refreshed')
      ow.test.assert(io.readFileString(sales.root + '/.mini-a-wiki-state/ontology.json'), before, 'reads leave the mounted state unchanged')

      // One broken wiki must not hide or fail the others.
      io.writeFileString(stock.root + '/.mini-a-wiki-state/ontology.json', '{broken')
      var partial = wm.answer('What does INV12 require?')
      ow.test.assert(partial.status, 'supported', 'healthy mount still answers')
      ow.test.assert(partial.partial, true, 'missing coverage is visible')

      // Mount settings win over inherited ones.
      var limited = open([sales, merge(stock, { wikiontology: false })])
      ow.test.assert(limited.ontologyTargets('query').targets.map(t => t.name).join(), 'sales', 'explicit mount setting wins')

      // An actual primary keeps its scope until the caller selects a mount.
      var main = publishOntology(root, 'main', '# Main\n\nMAIN1 requires Review\n')
      var both = open([sales], {}, main.root)
      ow.test.assert(both.answer('What does INV12 require?').claims.length, 0, 'primary scope is unchanged')
      ow.test.assert(both.answer('What does INV12 require?', { wiki: 'sales' }).status, 'supported', 'explicit mount beside a primary')

      // Comparison uses the same inherited settings and explicit overrides as a direct answer.
      var goal = 'Compare repositories: Main MAIN1 Review, @sales INV12 Payment.'
      var inherited = both.agentAnswer(goal)
      ow.test.assert(inherited.missing.length, 0, 'mount inherits unified retrieval')
      ow.test.assert(inherited.citations.some(c => c.page === '@sales/Guide.md'), true, 'inherited mount supplies evidence')
      var disabled = merge(sales, { wikiunifiedretrieval: false })
      var restricted = open([disabled], {}, main.root)
      ow.test.assert(restricted.ontologyTargets('answer', '*').targets.map(t => t.name).join(), 'primary', 'explicit opt-out wins')
      var compared = restricted.agentAnswer(goal)
      ow.test.assert(compared.missing.join(), 'sales', 'disabled mount is reported as missing')
      ow.test.assert(compared.citations.some(c => c.page === 'Guide.md'), true, 'primary still supplies evidence')
      ow.test.assert(compared.citations.some(c => c.page.startsWith('@')), false, 'disabled mount supplies no evidence')

      // Unavailable names must not be resolved to a different source with matching words.
      var catalog = open([main, disabled, merge(stock, { wikiunifiedretrieval: false })])
      var unavailable = catalog.agentAnswer('Compare wikis: sales MAIN1 Review, stock MAIN1 Review.')
      ow.test.assert(unavailable.missing.join(), 'sales,stock', 'report all unavailable sources')
      ow.test.assert(unavailable.citations.length, 0, 'do not search a different wiki when every requested mount is disabled')

      // Operators can use the same reads, but not writes.
      loadLib(__miniAPath('js/wiki/mini-a-wikiops.js'))
      var ops = new MiniAWikiOps(merge(flags, { wikimounts: [sales], wikiaccess: 'ro' }))
      var run = function(id, params) { return ops.execute(ops.spec(id, params), {}) }
      ow.test.assert(run('wiki.answer', { question: 'What does INV12 require?' }).ok, true, 'WikiOps answers from mounts')
      ow.test.assert(run('ontology.reconcile', {}).ok, false, 'WikiOps still refuses to refresh mounts')
    } finally {
      managers.forEach(function(manager) { manager.close() })
      io.rm(root)
    }
  }

  // Run real goals with a scripted model. Check the first prompt, statistics and warnings.
  exports.testOntologyGoalStart = function() {
    var root = makeDir()
    var agents = []
    load('mini-a.js')
    function goal(extra) {
      var agent = new MiniA()
      var seen = { prompt: '', warnings: [] }
      agents.push(agent)
      agent.fnI = function(level, message) {
        if (level === 'warn' && String(message).indexOf('has no effect') >= 0) seen.warnings.push(String(message))
      }
      var args = merge({ goal: 'What does INV12 require?', model: '(type: openai, model: fixture, key: fixture, url: "http://127.0.0.1:1")',
        usejsontool: true, usejsonschema: 'off', raw: true, maxsteps: 2, usememory: false, usestream: false, usedecide: false,
        useutils: false, usetools: false, homedir: root, usewiki: true, wikiaccess: 'ro', wikiretrievalv2: true }, extra)
      agent.init(args)
      agent._use_lc = false
      agent.llm.jsonSchemaPromptWithStats = agent.llm.promptJSONWithStats = agent.llm.promptWithStats = function(prompt) {
        if (!seen.prompt) seen.prompt = String(prompt)
        return { response: { action: 'final', answer: 'done' }, stats: {} }
      }
      agent.start(merge({}, args))
      seen.usage = agent._wikiUsage.snapshot('ontology')
      return seen
    }
    try {
      var sales = publishOntology(root, 'sales', '# Sales\n\nINV12 requires Payment\n')
      var on = goal({ wikimounts: [sales], wikiontology: true, wikiunifiedretrieval: true })
      ow.test.assert(on.usage.ops_answer, 1, 'mounted evidence is requested once')
      ow.test.assert(on.usage.ops_errors, 0, 'no error for a mounts-only goal')
      ow.test.assert(on.prompt.indexOf('@sales/Guide.md') >= 0, true, 'mounted evidence reaches the model')
      ow.test.assert(on.warnings.length, 0, 'no warning when a mount can answer')

      // No usable wiki: skip the call, record nothing and explain the unused settings once.
      var off = merge(sales, { wikiontology: false, wikiunifiedretrieval: false })
      var idle = goal({ wikimounts: [off], wikiontology: true, wikiunifiedretrieval: true })
      ow.test.assert(idle.usage.ops_total, 0, 'unavailable answer is skipped')
      ow.test.assert(idle.usage.ops_errors, 0, 'a skip is not an error')
      ow.test.assert(idle.warnings.length, 1, 'one startup warning')
      ow.test.assert(idle.warnings[0].indexOf('wikiunifiedretrieval') >= 0, true, 'warning names the setting')

      // Maintenance settings still need a writable primary.
      var writer = goal({ wikimounts: [sales], wikiontology: true, wikiontologydream: true })
      ow.test.assert(writer.warnings.length === 1 && writer.warnings[0].indexOf('wikiontologydream') >= 0, true, 'read-only maintenance warning')
    } finally {
      agents.forEach(function(agent) { agent._stopAgentResources() })
      io.rm(root)
    }
  }

  return exports
})()
