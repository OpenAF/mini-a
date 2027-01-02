(function() {
  global.__mini_a_ingest_lib_mode = true
  global.__mini_a_dreams_lib_mode = true
  load('js/core/mini-a-common.js')
  load('js/wiki/mini-a-wiki.js')
  load('js/wiki/mini-a-wiki-knowledge.js')
  load('js/wiki/mini-a-ingest.js')
  load('js/memory/mini-a-dreams.js')
  var assert = function(actual, expected, message) { ow.test.assert(actual, expected, message) }
  var fixture = function(fn) {
    var src = String(io.createTempDir('reconcile_src_')), wiki = String(io.createTempDir('reconcile_wiki_'))
    var f = { src: src, wiki: wiki, prompts: [] }
    f.write = function(name, body) { io.writeFileString(src + '/' + name, body) }
    f.state = function() { return af.fromJson(io.readFileString(wiki + '/.mini-a-wiki-state/manifest.json')) }
    f.save = function(s) { io.writeFileString(wiki + '/.mini-a-wiki-state/manifest.json', stringify(s)) }
    f.runner = function(extra) {
      var options = {}; Object.keys(extra || {}).forEach(function(k) { if (k !== 'wikimanager') options[k] = extra[k] })
      var args = merge({ usewiki: true, wikiaccess: 'rw', wikiroot: wiki, ingestsource: src, ingestsection: 'docs', ingestmode: 'normalize', ingestconcurrency: 1 }, options)
      if (extra && extra.wikimanager) args.wikimanager = extra.wikimanager
      var r = new MiniAIngest(args, function() {})
      r._setLlm({ promptJSONWithStats: function(p) {
        f.prompts.push(p)
        return { response: { title: 'Complete source', description: 'Complete source', type: 'reference', tags: [], body: '# Complete source\n\n' + p.split('## Content\n')[1] } }
      } })
      return r
    }
    f.run = function(extra) { return f.runner(extra).run() }
    f.body = function(path) { return io.readFileString(wiki + '/' + path) }
    f.initial = function() { f.write('a.md', '# A\n\n## One\n\nFIRST\n\n## Two\n\nSECOND\n\n## Three\n\nTHIRD'); f.write('b.md', '# B\n\nB remains'); return f.run() }
    try { fn(f) } finally { io.rm(src); io.rm(wiki) }
  }
  exports.testSourceIndexLandingPage = function() { fixture(function(f) {
    io.mkdir(f.src + "/manual")
    io.mkdir(f.src + "/ordinary")
    f.write("index.md", "# Welcome\n\nRead the [manual](manual/index.md).\n")
    f.write("manual/index.md", "---\ntitle: Guide\ntags: [manual]\ncustom: keep\n---\n# Manual\n\n[Page](My%20Page.md)\n")
    f.write("manual/My Page.md", "# Page\n\nFull documentation.")
    f.write("ordinary/page.md", "# Ordinary\n\nGenerate this catalog.")
    var result = f.run()
    assert(result.ok, true, "source indexes import: " + stringify(result))
    assert(f.body("docs/index.md").indexOf("[manual](manual/index.md)") >= 0, true, "root adopts source body")
    assert(f.body("docs/manual/index.md").indexOf("[Page](My%20Page.md)") >= 0, true, "authored links stay verbatim")
    assert(result.index_link_warnings.some(function(w) {
      return w.link === "My%20Page.md" && w.destination === "my-page.md"
    }), true, "warn when a preserved link would need remapping")
    assert(f.body("docs/manual/index.md").indexOf("custom: keep") >= 0, true, "authored metadata kept")
    assert(f.body("docs/ordinary/index.md").indexOf("| Page | Updated | Summary |") >= 0, true, "missing source index generated")
    var original = f.body("docs/manual/index.md")
    f.write("manual/extra.md", "# Extra\n\nDo not add this to the authored index.")
    assert(f.run().ok, true, "re-ingestion succeeds")
    var dream = new MiniADreams({ usewiki: true, wikiaccess: "rw", wikiroot: f.wiki, dreammode: "wiki", dreamwikimode: "indexes" }, function() {})
    assert(dream.dreamWiki().ok, true, "Dream index refresh succeeds")
    assert(f.body("docs/manual/index.md"), original, "ingestion and Dream preserve the index")
    var edited = original + "\nLocally curated navigation.\n"
    io.writeFileString(f.wiki + "/docs/manual/index.md", edited)
    f.write("manual/neighbor.md", "# Neighbor\n\nA new source page.")
    var sibling = f.run()
    assert(sibling.ok, true, "unrelated source changes still ingest")
    assert(sibling.index_replacements.length, 0, "unchanged source index does not prompt")
    assert(sibling.written.indexOf("docs/manual/neighbor.md") >= 0, true, "neighbor was written")
    assert(f.body("docs/manual/index.md"), edited, "local edits stay byte-identical")
    f.write("manual/index.md", "# Revised upstream index\n\nNew editorial text.")
    var preview = f.run({ ingestdryrun: true })
    assert(preview.index_replacements.length, 1, "an actual upstream edit requests replacement")
    assert(f.run().reason, "index-replacement-required", "unapproved replacement still blocks")
    assert(f.body("docs/manual/index.md"), edited, "blocked replacement preserves edits")
    assert(f.run({ ingestreplaceindex: preview.index_replacements[0].replacement_id }).ok, true, "approved replacement succeeds")
  }) }

  exports.testManagedIndexPolicy = function() { fixture(function(f) {
    f.write("index.md", "# Authored contents\n\nKeep this as ordinary content.")
    f.write("page.md", "# Page\n\nShow this in the generated navigation.")
    var result = f.run({ ingestindexpolicy: "manage" })
    assert(result.ok, true, stringify(result))
    assert(result.index_policy, "manage", "explicit manage selected")
    assert(f.body("docs/index.md").indexOf("| Page | Updated | Summary |") >= 0, true, "generated landing page")
    var ordinary = result.written.filter(function(p) { return /^docs\/index-[a-f0-9]+\.md$/.test(p) })[0]
    assert(isString(ordinary), true, "source index imported as an ordinary page")
    assert(f.body(ordinary).indexOf("Keep this as ordinary content.") >= 0, true, "text stays available")
    var preserve = f.run({ ingestdryrun: true })
    assert(preserve.index_replacements.length, 1, "switching to preserve does not replace the catalog without approval")
    var token = preserve.index_replacements[0].replacement_id
    assert(f.run({ ingestindexpolicy: "manage", ingestreplaceindex: token }).reason, "stale-index-preview", "cannot reuse preserve approval in manage mode")
    assert(f.run({ ingestreplaceindex: token }).ok, true, "approved switch to preserve")
    var protectedIndex = f.body("docs/index.md")
    f.write("index.md", "# New upstream navigation")
    f.write("other.md", "# Other\n\nA new sibling.")
    var changed = f.run({ ingestindexpolicy: "manage" })
    assert(changed.ok, true, stringify(changed))
    assert(changed.retained_managed_indexes[0], "docs/index.md", "manage reports existing protected index")
    assert(f.body("docs/index.md"), protectedIndex, "manage does not convert an existing authored landing page")
    assert(f.run({ ingestindexpolicy: "unexpected" }).ok, false, "invalid index policy rejected")
  }) }

  exports.testPreservedIndexNeverRepairsOrDistillsLinks = function() { fixture(function(f) {
    var body = "# Author index\r\n\r\n[Missing](My%20Page.md)  \r\n"
    f.write("index.md", "---\r\ntitle: Keep my title\r\ncustom: keep\r\n---\r\n" + body)
    var args = { ingestmode: "distill", wikimaxprompttokens: 1 }
    var preview = f.run(merge(args, { ingestdryrun: true }))
    assert(preview.index_link_warnings[0].link, "My%20Page.md", "preview flags missing target")
    assert(preview.llm_candidates, 0, "initial index never enters model queue")
    var first = f.run(args)
    assert(first.ok, true, stringify(first))
    var imported = f.body("docs/index.md")
    assert(imported.slice(-body.length), body, "preserve CRLF, link spelling and trailing spaces")
    assert(imported.indexOf("title: Keep my title") >= 0 && imported.indexOf("custom: keep") >= 0, true, "authored metadata survives")
    f.write("My Page.md", "# New target\n\nAn ordinary page can still need the model.")
    var later = f.run(merge(args, { ingestdryrun: true }))
    assert(later.llm_candidates, 1, "only the ordinary page is sent for estimation")
    assert(later.planned_writes.indexOf("docs/index.md"), -1, "link-only change does not schedule an index write")
    assert(later.index_link_warnings[0].destination, "my-page.md", "warn about the renamed link target")
    assert(f.body("docs/index.md"), imported, "preview never touches the index")
    var applied = f.run({ ingestmode: "normalize" })
    assert(applied.ok, true, stringify(applied))
    assert(f.body("docs/index.md"), imported, "later ingestion and mode change do not rewrite the authored index")
  }) }

  exports.testSourceIndexReplacePreview = function() { fixture(function(f) {
    f.write("page.md", "# Page\n\nInitial page.")
    assert(f.run().ok, true, "initial import generates a catalog")
    var catalog = f.body("docs/index.md")
    f.write("index.md", "# Author index\n\nAuthor text.")
    var preview = f.run({ ingestdryrun: true })
    assert(preview.ok, true, "an approvable conflict is a usable preview")
    assert(preview.index_replacements.length, 1, "preview identifies one collision")
    var replacement = preview.index_replacements[0].replacement_id
    assert(f.run({ ingestforce: true }).reason, "index-replacement-required", "ordinary force cannot replace")
    assert(f.body("docs/index.md"), catalog, "declining keeps the catalog")
    var changed = catalog + "\nManual edit.\n"
    io.writeFileString(f.wiki + "/docs/index.md", changed)
    assert(f.run({ ingestreplaceindex: replacement }).reason, "stale-index-preview", "old approval cannot replace an edited index")
    assert(f.body("docs/index.md"), changed, "stale approval keeps the edit")
    preview = f.run({ ingestdryrun: true })
    var applied = f.run({ ingestreplaceindex: preview.index_replacements[0].replacement_id })
    assert(applied.ok, true, "explicit approval replaces the one index: " + stringify(applied))
    assert(f.body("docs/index.md").indexOf("Author text.") >= 0, true, "source becomes landing page")
    var backup = af.fromJson(f.body(".mini-a-wiki-ingest/index-backups/" + applied.index_backups[0].id + ".json"))
    assert(backup.content, changed, "backup preserves exact prior index")
  }) }

  exports.testNonModelDescriptions = function() { fixture(function(f) {
    f.write("authored.md", "---\ndescription: Authored description.\n---\n# Title\n\nSomething else.")
    f.write("prose.md", "# Title\n\n## Heading\n\n- Item\n\n~~~js\nignored()\n~~~\n\nFirst prose sentence. Second prose sentence.")
    f.write("outline.md", "# Title\n\n## Heading\n\n- Item")
    f.write("chinese.md", "# 标题\n\n这是第一句。这是第二句。")
    f.write("arabic.md", "# عنوان\n\nهذه الجملة الأولى. هذه الجملة الثانية.")
    f.write("table.md", "# Title\n\nName | Value\n--- | ---\nA | B\n\nReal prose follows.")
    f.write("list.md", "# Title\n\n- Item\n  continuation is still a list.\nA lazy continuation is also part of it.\n\nReal prose follows.")
    var result = f.run()
    assert(result.ok, true, "deterministic text import succeeds")
    var wm = new MiniAWikiManager({ backend: "fs", root: f.wiki, access: "ro" }, function() {})
    try {
      assert(wm.read("docs/authored.md").meta.description, "Authored description.", "existing description is retained")
      assert(wm.read("docs/prose.md").meta.description, "First prose sentence.", "extract short prose only")
      assert(wm.read("docs/outline.md").meta.description || "", "", "outline has no prose")
      assert(wm.read("docs/chinese.md").meta.description, "这是第一句。", "keep uncased Chinese prose")
      assert(wm.read("docs/arabic.md").meta.description, "هذه الجملة الأولى.", "keep uncased Arabic prose")
      assert(wm.read("docs/table.md").meta.description, "Real prose follows.", "skip tables without a leading pipe")
      assert(wm.read("docs/list.md").meta.description, "Real prose follows.", "skip multiline list items")
    } finally { wm.close() }
  }) }
  // JSON object property order is not part of persisted ownership identity.
  var reverseJsonKeys = function(value) {
    if (isArray(value)) return value.map(reverseJsonKeys)
    if (!isMap(value)) return value
    var out = {}
    Object.keys(value).reverse().forEach(function(k) { out[k] = reverseJsonKeys(value[k]) })
    return out
  }
  exports.testOwnershipSerializationOrder = function() { fixture(function(f) {
    io.mkdir(f.src + '/Cloud & Common team/AIP')
    f.write('Cloud & Common team/AIP/20260827.md', '# AIP\n\n## Status\n\nReady\n\n## Next\n\nShip')
    f.write('empty.md', '')
    var options = { wikiretrievalv2: true, usewikigraph: true, wikilexical: { language: 'english', ngrams: true, shingles: true, queryExpansion: true, pseudoRelevanceFeedback: true } }
    var runner = f.runner(options), finish = runner._finishJournal
    runner._finishJournal = function(wm, journal, path, result) {
      var state = f.state(), key = Object.keys(state.sources)[0]
      state.sources[key] = reverseJsonKeys(state.sources[key])
      f.save(state)
      return finish.call(this, wm, journal, path, result)
    }
    var result = runner.run()
    assert(result.error, __, 'equivalent ownership must not prevent finalization: ' + stringify(result.error))
    assert(result.failed.length, 1, 'empty source remains a separate failure')
    assert(result.failed[0].source, 'empty.md', 'empty source is identified')
    assert(result.progress.local_serving_verified, true, 'nonempty sources publish despite empty source')
    assert(f.runner(options).manageRecovery('list').recoveries.length, 0, 'successful finalization clears journal')
    f.write('empty.md', '# Filled\n\nReady')
    assert(f.run(options).ok, true, 'repeat can ingest previously empty source')
    assert(f.run(options).status, 'noop', 'repeat stays idempotent')
  }) }
  exports.testOwnershipSerializationRecovery = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n## One\n\nFirst\n\n## Two\n\nSecond')
    var runner = f.runner({ wikiretrievalv2: true })
    runner._finishJournal = function() { throw new Error('injected interruption after manifest') }
    assert(runner.run().ok, false, 'pending finalization is retained')
    var state = f.state(), key = Object.keys(state.sources)[0]
    state.sources[key] = reverseJsonKeys(state.sources[key]); f.save(state)
    var result = f.run({ wikiretrievalv2: true })
    assert(result.ok, true, 'resume accepts equivalent persisted ownership: ' + stringify(result.error))
    assert(result.progress.local_serving_verified, true, 'resume verifies current serving generation')
  }) }
  exports.testOwnershipChangesStillConflict = function() {
    [
      { field: 'sourceHash', change: function(s) { s.sourceHash = 'changed' } },
      { field: 'active', change: function(s) { s.active = 'true' } },
      { field: 'signature', change: function(s) { delete s.signature } },
      { field: 'chunks[0]', change: function(s) { s.chunks.reverse() } },
      { field: 'chunks.length', change: function(s) { s.chunks.pop() } }
    ].forEach(function(test) { fixture(function(f) {
      f.write('a.md', '# A\n\n## One\n\nFirst\n\n## Two\n\nSecond')
      var runner = f.runner()
      runner._finishJournal = function() { throw new Error('injected interruption after manifest') }
      assert(runner.run().ok, false, 'pending journal created')
      var state = f.state(), key = Object.keys(state.sources)[0]
      test.change(state.sources[key]); f.save(state)
      var result = f.run()
      assert(String(result.error).indexOf('ingest-conflict: recovered ownership differs:'), 0, 'real changes remain blocked')
      assert(String(result.error).indexOf(test.field) >= 0, true, 'diagnostic names differing field ' + test.field)
      assert(f.runner().manageRecovery('list').recoveries.length, 1, 'conflict preserves recovery authority')
    }) })
  }
  exports.testLegacyContextProvenance = function() { fixture(function(f) {
    f.write('a.md','# Original source\nSOURCE_ONLY_PARAMETER is original transformation input.')
    var runner=f.runner({ingestmode:'distill'})
    runner._setLlm({promptJSONWithStats:function(){return {response:{title:'Distilled page',description:'Distilled page',type:'reference',tags:[],body:'# Distilled\nDISTILLED_ONLY_PARAMETER is the wiki answer.'}}}})
    assert(runner.run().ok,true,'simulated distillation publishes an owned complete-source page')
    var wm=new MiniAWikiManager({backend:'fs',root:f.wiki,access:'ro',wikiretrievalv2:false},function(){})
    try {
      wm.assembleContext=wm._assembleContextPlaceholder
      global.__miniAWikiKnowledge.install(wm)
      assert(wm.assembleContext!==wm._assembleContextPlaceholder,true,'explicit installer replaces a core placeholder across module scopes')
      var installedAssembly=wm.assembleContext, customAssembly=function(){return {custom:true}}
      wm.assembleContext=customAssembly;global.__miniAWikiKnowledge.install(wm)
      assert(wm.assembleContext===customAssembly,true,'installer preserves custom context implementations')
      wm.assembleContext=installedAssembly
      wm.search=function(){return [{path:'docs/a.md',score:1}]}
      var context=wm.assembleContext('DISTILLED_ONLY_PARAMETER'), chunk=context.chunks[0], page=wm.read('docs/a.md')
      assert(context.chunks.length,1,'legacy context keeps existing source-input selection')
      assert(chunk.text.indexOf('SOURCE_ONLY_PARAMETER')>=0,true,'source chunk differs from distilled wiki answer')
      assert(page.raw.indexOf('SOURCE_ONLY_PARAMETER')<0,true,'source text does not occupy wiki citation positions')
      assert(chunk.origin,'original-source','owned ingestion input has explicit source origin')
      assert(chunk.evidenceRole,'ingestion-input','source input is not advertised as wiki passage evidence')
      assert(chunk.quotationStatus,'not-a-verbatim-wiki-quotation','legacy mapping does not impersonate a wiki quotation')
      assert(chunk.sourceLocatorStatus,'unverified','legacy records do not invent a valid original-source locator')
      assert(chunk.wikiPath,'docs/a.md','destination path is retained for navigation compatibility')
      assert(chunk.scoreOrigin,'parent-wiki-page','legacy chunk score is explicitly inherited from its parent')
      assert(isDef(chunk.lineStart)||isDef(chunk.revision)||isDef(chunk.citation),false,'source input inherits no wiki positions revisions or citations')
      wm.search=function(){return {error:'invalid-query',outcome:'invalid-query'}}
      var invalid=wm.assembleContext('title:(')
      assert(invalid.ok,false,'legacy context propagates explicit search failure')
      assert(invalid.error,'invalid-query','query failure is not flattened to empty successful context')
      assert(invalid.chunks.length,0,'failure retains compatible empty chunk envelope')
      wm.search=function(){return []}
      assert(wm.assembleContext('unanswerable').chunks.length,0,'healthy legacy zero remains a successful empty context')
    } finally {wm.close()}
  }) }
  exports.testFullDistillation = function() { fixture(function(f) {
    f.initial(); f.write('a.md', '# A\n\n## One\n\nFIRST\n\n## Two\n\nCHANGED\n\n## Three\n\nTHIRD')
    var r = f.run({ ingestmode: 'distill' })
    assert(r.ok, true, stringify(r)); assert(f.prompts[0].indexOf('FIRST') >= 0 && f.prompts[0].indexOf('THIRD') >= 0, true, 'complete distill input')
    f.write('a.md', '# A\n\n## One\n\nFIRST\n\n## Three\n\nTHIRD')
    r = f.run({ ingestmode: 'distill' }); assert(r.ok, true, stringify(r))
    assert(f.body('docs/a.md').indexOf('CHANGED') < 0, true, 'removed section cannot survive'); assert(f.body('docs/a.md').indexOf('THIRD') >= 0, true, 'remaining section preserved')
    r = f.run({ ingestmode: 'distill', ingestforce: true }); assert(r.ok, true, stringify(r)); assert(f.prompts[f.prompts.length - 2].indexOf('FIRST') >= 0, true, 'force uses complete input')
    assert(f.state().sources[Object.keys(f.state().sources)[0]].chunks.length > 0, true, 'complete manifest')
  }) }
  exports.testDeterministicModes = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n## One\n\nFIRST\n\n## Two\n\nSECOND')
    ;['normalize', 'raw', 'auto'].forEach(function(mode) {
      var runner = f.runner({ ingestmode: mode, ingestforce: true }); runner._buildLlm = function() { throw new Error('LLM forbidden') }
      assert(runner.run().ok, true, mode + ' deterministic')
    })
    f.write('a.md', '# A\n\n## One\n\nFIRST'); assert(f.run({ ingestmode: 'raw' }).ok, true, 'raw deletion-only update')
    assert(f.body('docs/a.md').indexOf('SECOND') < 0, true, 'raw removes deleted content')
  }) }
  exports.testValidPageTextDoesNotSignalOverflow = function() {
    var runner = new MiniAIngest({}, function() {})
    var page = { title: 'Model limits', body: '# Limits\nThe maximum context length and context window depend on the model.' }
    ;[page, stringify(page), '```json\n' + stringify(page) + '\n```'].forEach(function(value) {
      var result = runner._distill({ promptWithStats: function() { return { response: value } } }, { rel: 'a.md' }, [], [], 'test')
      assert(result.ok, true, 'valid object, JSON string and fenced page accepted')
      assert(result.page.body, page.body, 'page content preserved')
    })
  }
  exports.testOpenAFRecoveryRequestsAreIsolated = function() {
    ow.loadAI()
    ;[false, true].forEach(function(injected) { fixture(function(f) {
      f.write('a.md', '# A\n\n## One\n\nFIRST_DETAIL\n\n## Two\n\nSECOND_DETAIL')
      f.write('b.md', '# B\n\n## One\n\nFIRST_DETAIL\n\n## Two\n\nSECOND_DETAIL')
      var realFactory = $llm, requests = new java.util.concurrent.ConcurrentLinkedQueue(), shared, original
      var makeProvider = function(config) {
        var provider = realFactory(config)
        provider.getGPT().model._request = function(route, body) {
          var users = body.messages.filter(function(m) { return m.role === 'user' })
          requests.add(stringify(users))
          var prompt = String(users[users.length - 1].content)
          if (prompt.indexOf('You are distilling') === 0) throw new Error('maximum context length exceeded')
          var markers = ['FIRST_DETAIL', 'SECOND_DETAIL'].filter(function(marker) { return prompt.indexOf(marker) >= 0 }).join(' ')
          var page = { title: 'Combined', description: 'Facts', tags: [], type: 'reference', body: '# Combined\n\n' + markers }
          return { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: stringify(page) } }] }
        }
        return provider
      }
      var runner = f.runner({ ingestmode: 'distill', ingestconcurrency: 2, model: '(type: openai, model: fixture, key: fixture)' })
      try {
        if (injected) {
          shared = makeProvider({ type: 'openai', model: 'fixture', key: 'fixture' })
          original = [{ role: 'system', content: 'Configured policy' }, { role: 'user', content: 'Unrelated prior history' }]
          shared.getGPT().setConversation(clone(original)); original = clone(shared.getGPT().getConversation()); runner._setLlm(shared)
        } else {
          runner._setLlm(__)
          runner._buildLlm = function() {
            this._distillLlmFactory = function() { return makeProvider({ type: 'openai', model: 'fixture', key: 'fixture' }) }
            return this._distillLlmFactory()
          }
        }
        var result = runner.run()
        assert(result.ok, true, stringify(result))
        assert(result.llm_calls, 8, 'each source rejects once, maps two parts and synthesizes')
        var entries = requests.iterator(), count = 0
        while (entries.hasNext()) {
          var users = af.fromJson(String(entries.next())); count++
          assert(users.length, 1, 'outgoing request contains only its own user prompt')
          assert(String(users[0].content).indexOf('Unrelated prior history') < 0, true, 'prior history excluded')
        }
        assert(count, 8, 'real adapter requests observed without network')
        if (injected) assert(stringify(shared.getGPT().getConversation()), stringify(original), 'injected conversation restored after failures and successes')
      } finally { $llm = realFactory }
    }) })
  }
  exports.testCachedTransformationNeedsNoTokenBudget = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nCached complete source')
    var runner = f.runner({ ingestmode: 'distill' }), atomic = runner._atomicJson
    runner._atomicJson = function(path, value) { if (/\/journal\.json$/.test(path)) throw new Error('injected journal failure'); return atomic.call(this, path, value) }
    assert(runner.run().ok, false, 'transformation cached before journal failure')
    var resumed = f.run({ ingestmode: 'distill', wikiingestbudget: 0 })
    assert(resumed.ok, true, stringify(resumed))
    assert(resumed.llm_calls, 0, 'no model call needed for cached output')
    assert(resumed.budget.estimated_input_tokens, 0, 'cache reuse reserves no model tokens')
    assert(f.prompts.length, 1, 'provider not called again')
    assert(f.body('docs/a.md').indexOf('Cached complete source') >= 0, true, 'cached result published')
  }) }
  exports.testContextOverflowSplitsAndSynthesizes = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n## One\n\nFIRST_DETAIL\n\n## Two\n\nSECOND_DETAIL')
    var runner = f.runner({ ingestmode: 'distill' }), prompts = []
    runner._setLlm({ promptJSONWithStats: function(prompt) {
      prompts.push(prompt)
      if (prompt.indexOf('This is one ordered part') !== 0 && prompt.indexOf('These are ordered distilled notes') !== 0) {
        var overflow = new Error('maximum context length exceeded'); overflow.code = 'context_length_exceeded'; throw overflow
      }
      var body = ['FIRST_DETAIL', 'SECOND_DETAIL'].filter(function(marker) { return prompt.indexOf(marker) >= 0 }).join(' ')
      return { response: { title: 'Combined', description: 'Combined facts', tags: [], type: 'reference', body: '# Combined\n\n' + body } }
    } })
    var r = runner.run()
    assert(r.ok, true, stringify(r)); assert(r.llm_calls, 4, 'one rejection, two parts, one synthesis')
    assert(f.body('docs/a.md').indexOf('FIRST_DETAIL') >= 0, true, 'first detail retained')
    assert(f.body('docs/a.md').indexOf('SECOND_DETAIL') >= 0, true, 'last detail retained')
    assert(r.recovery[0].strategy, 'split-and-synthesize', 'recovery reported')
    assert(prompts.length, 4, 'each provider attempt counted')
  }) }
  exports.testContextOverflowDefersSafely = function() { fixture(function(f) {
    f.initial(); var prior = f.body('docs/a.md'), state = stringify(f.state())
    f.write('a.md', '# A\n\n## One\n\nNEW_FIRST\n\n## Two\n\nNEW_LAST')
    ;[{ wikiingestmaxcalls: 0 }, { wikimaxprompttokens: 10000 }].forEach(function(options) {
      var calls = 0, runner = f.runner(merge({ ingestmode: 'distill', ingestinclude: 'a.md' }, options))
      runner._setLlm({ promptJSONWithStats: function() { calls++; var error = new Error('maximum context length exceeded'); error.code = 'context_length_exceeded'; throw error } })
      var r = runner.run()
      assert(r.ok, false, 'overflow is deferred'); assert(r.deferred.length > 0, true, 'deferral is reported')
      assert(calls, 1, 'no split call when recovery disabled or positive cap')
      assert(f.body('docs/a.md'), prior, 'previous page preserved')
      assert(stringify(f.state()), state, 'manifest unchanged')
    })
  }) }
  exports.testOverflowCallLimitAndPartCheckpoint = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n## One\n\nFIRST_DETAIL\n\n## Two\n\nSECOND_DETAIL')
    var makeProvider = function(counter) { return { promptJSONWithStats: function(prompt) {
      counter.calls++
      if (prompt.indexOf('This is one ordered part') !== 0 && prompt.indexOf('These are ordered distilled notes') !== 0) {
        var overflow = new Error('maximum context length exceeded'); overflow.code = 'context_length_exceeded'; throw overflow
      }
      var body = ['FIRST_DETAIL', 'SECOND_DETAIL'].filter(function(marker) { return prompt.indexOf(marker) >= 0 }).join(' ')
      return { response: { title: 'Combined', description: 'Combined facts', tags: [], type: 'reference', body: '# Combined\n\n' + body } }
    } } }
    var firstCalls = { calls: 0 }, first = f.runner({ ingestmode: 'distill', wikiingestmaxcalls: 2 })
    first._setLlm(makeProvider(firstCalls))
    var blocked = first.run()
    assert(blocked.ok, false, 'call limit safely defers source')
    assert(firstCalls.calls, 2, 'original attempt and first part consume allowance')
    assert(blocked.deferred.length > 0, true, 'limit reason reported')
    assert(io.fileExists(f.wiki + '/docs/a.md'), false, 'no partial page')
    var resumedCalls = { calls: 0 }, resumed = f.runner({ ingestmode: 'distill', wikiingestmaxcalls: 4 })
    resumed._setLlm(makeProvider(resumedCalls))
    var complete = resumed.run()
    assert(complete.ok, true, stringify(complete))
    assert(resumedCalls.calls, 3, 'successful first part reused on retry')
    assert(complete.recovery[0].cache_hits >= 1, true, 'checkpoint reuse reported')
    assert(f.body('docs/a.md').indexOf('SECOND_DETAIL') >= 0, true, 'full page published')
  }) }
  exports.testSynthesisOverflowReducesNotes = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n## One\n\nFIRST_DETAIL\n\n## Two\n\nSECOND_DETAIL')
    var calls = 0, synthesis = 0, runner = f.runner({ ingestmode: 'distill' })
    runner._setLlm({ promptJSONWithStats: function(prompt) {
      calls++
      var isPart = prompt.indexOf('This is one ordered part') === 0
      var isSynthesis = prompt.indexOf('These are ordered distilled notes') === 0
      if (!isPart && !isSynthesis || isSynthesis && ++synthesis === 1) {
        var overflow = new Error('maximum context length exceeded'); overflow.code = 'context_length_exceeded'; throw overflow
      }
      var markers = ['FIRST_DETAIL', 'SECOND_DETAIL'].filter(function(marker) { return prompt.indexOf(marker) >= 0 }).join(' ')
      var filler = isPart ? repeat(20, 'part detail ') : ''
      return { response: { title: 'Combined', description: 'Facts', tags: [], type: 'reference', body: '# Combined\n\n' + markers + filler } }
    } })
    var r = runner.run()
    assert(r.ok, true, stringify(r))
    assert(synthesis >= 4, true, 'synthesis overflow led to smaller reductions and final synthesis')
    assert(calls <= 32, true, 'bounded call allowance respected')
    assert(f.body('docs/a.md').indexOf('FIRST_DETAIL') >= 0, true, 'first source part retained')
    assert(f.body('docs/a.md').indexOf('SECOND_DETAIL') >= 0, true, 'second source part retained')
  }) }
  exports.testOverflowBudgetAcrossParallelSources = function() {
    var root = String(io.createTempDir('ingest_budget_'))
    try {
      var runner = new MiniAIngest({}, function() {}), sources = [
        { src: { rel: 'a.md' }, key: 'a', hash: 'a', content: '# Same\n\nContent' },
        { src: { rel: 'b.md' }, key: 'b', hash: 'b', content: '# Same\n\nContent' }
      ]
      var estimate = Math.ceil(runner._distillPrompt(sources[0].src, [sources[0].content], []).length / 4)
      var limit = Math.floor((estimate + Math.ceil(estimate / 5)) * 1.5)
      runner._transformContext = { root: root, fingerprint: 'test', budget: new global.__miniAWikiKnowledge.Budget({ wikiingestbudget: limit }, 'ingest'),
        budgetLock: new java.util.concurrent.locks.ReentrantLock(), calls: new java.util.concurrent.atomic.AtomicInteger(0), paths: new java.util.concurrent.ConcurrentLinkedQueue() }
      var provider = { promptJSONWithStats: function() { java.lang.Thread.sleep(30); return { response: { title: 'Same', body: '# Same\n\nContent' } } } }
      var results = parallel4Array(sources, function(p) { return runner._distillRecover(provider, p, [p.content], []) })
      assert(results.filter(function(r) { return r.ok }).length, 1, 'only one request fits shared budget')
      assert(results.filter(function(r) { return r.deferred }).length, 1, 'other source deferred')
      assert(Number(runner._transformContext.calls.get()), 1, 'only reserved call reaches provider')
    } finally { io.rm(root) }
  }
  exports.testRecoverySplitKeepsSurrogatePair = function() {
    var runner = new MiniAIngest({}, function() {})
    var source = 'abc😀def', parts = runner._recoverySplit(source)
    assert(parts.join(''), source, 'all Unicode content retained')
    assert(/^[\uDC00-\uDFFF]/.test(parts[1]), false, 'right part never begins with low surrogate')
  }
  exports.testStructuredContextOverflowResponse = function() {
    var runner = new MiniAIngest({}, function() {})
    var response = runner._distill({ promptJSONWithStats: function() { return { response: { error: { code: 'context_length_exceeded', message: 'maximum context length exceeded' } } } } }, { rel: 'a.md' }, ['# A'], [])
    assert(response.contextOverflow, true, 'structured provider error is classified before page validation')
  }
  exports.testOtherModelErrorsNeverSplit = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n## One\n\nFIRST\n\n## Two\n\nSECOND')
    var calls = 0, runner = f.runner({ ingestmode: 'distill' })
    runner._setLlm({ promptJSONWithStats: function() { calls++; throw new Error('authentication failed') } })
    var r = runner.run()
    assert(r.ok, false, 'model failure blocks source'); assert(calls, 1, 'no split on unrelated error')
    assert(r.failed.length > 0, true, 'ordinary failure reported')
  }) }
  exports.testBudgetDeferral = function() { fixture(function(f) {
    f.initial(); var before = f.body('docs/a.md'), state = stringify(f.state())
    f.write('a.md', '# A\n\n' + repeat(10000, 'oversized '))
    var r = f.run({ ingestmode: 'distill', wikimaxprompttokens: 100 })
    assert(r.ok, false, 'budget blocks success'); assert(r.deferred.length > 0, true, 'full prompt deferred'); assert(r.llm_calls, 0, 'no partial call')
    assert(f.body('docs/a.md'), before, 'last applied page retained'); assert(stringify(f.state()), state, 'applied hash unchanged')
  }) }
  exports.testMissingPageAndFingerprintRepair = function() { fixture(function(f) {
    f.initial(); assert(f.run().status, 'noop', 'second run no-op')
    io.rm(f.wiki + '/docs/a.md'); var r = f.run(); assert(r.written.length, 1, 'missing page repaired')
    r = f.run({ ingestmode: 'raw' }); assert(r.written.length, 2, 'mode invalidates hash skip')
    r = f.run({ ingestsection: 'elsewhere' }); assert(r.written.length, 2, 'new destination scope')
  }) }
  exports.testPruneAndRemovalFinalization = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/b.md'); var r = f.run()
    assert(r.ok, true, 'upsert succeeds'); assert(r.missing_sources.length, 1, 'missing source reported'); assert(r.sync_complete, false, 'upsert is not mirror'); assert(io.fileExists(f.wiki + '/docs/b.md'), true, 'default preserves')
    r = f.run({ ingestprune: true }); assert(r.ok, true, stringify(r)); assert(r.removed.length, 1, 'prune removed page'); assert(r.written.length, 0, 'removal only'); assert(r.finalize.reindexed, true, 'removal finalizes'); assert(r.sync_complete, true, 'scope synchronized')
    assert(Object.keys(f.state().chunks).some(function(k) { return f.state().chunks[k].page === 'docs/b.md' }), false, 'exclusive chunks retired')
    assert(f.body('docs/index.md').indexOf('b.md') < 0, true, 'generated index no stale reference')
  }) }
  exports.testEmptyOriginAuthorization = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/a.md'); io.rm(f.src + '/b.md')
    var r = f.run({ ingestprune: true }); assert(r.ok, false, 'empty origin blocked'); assert(r.removed.length, 0, 'no empty prune')
    r = f.run({ ingestprune: true, ingestallowemptyprune: true }); assert(r.ok, true, stringify(r)); assert(r.removed.length, 2, 'explicit empty prune')
  }) }
  exports.testMissingOriginNeverPrunes = function() { fixture(function(f) {
    f.initial(); var r = f.run({ ingestsource: f.src + '/missing', ingestprune: true, ingestallowemptyprune: true })
    assert(r.ok, false, 'missing origin fails'); assert(io.fileExists(f.wiki + '/docs/a.md'), true, 'missing origin preserves wiki')
  }) }
  exports.testIncompleteDiscoveryBlocksPrune = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/b.md'); var runner = f.runner({ ingestprune: true }), discover = runner._discover
    runner._discover = function(r) { var v = discover.call(this, r); v.complete = false; v.errors = ['fault: listing']; return v }
    var r = runner.run(); assert(r.ok, false, 'incomplete discovery fails'); assert(r.prune_blocked.length > 0, true, 'prune blocked'); assert(r.removed.length, 0, 'no deletion')
  }) }
  exports.testPresentIneligibleSources = function() { fixture(function(f) {
    f.initial(); f.write('b.md', ''); var r = f.run({ ingestprune: true }); assert(r.missing_sources.length, 0, 'empty is present'); assert(io.fileExists(f.wiki + '/docs/b.md'), true, 'empty preserves')
    f.write('b.md', repeat(2000, 'x')); r = f.run({ ingestprune: true, ingestmaxfilekb: 1 }); assert(r.missing_sources.length, 0, 'oversized is present')
    r = f.run({ ingestprune: true, ingestexclude: 'b.md' }); assert(r.missing_sources.length, 0, 'excluded is present')
    var runner = f.runner({ ingestprune: true }), read = runner._readSource; runner._readSource = function(s) { return s.id === 'b.md' ? __ : read.call(this, s) }
    r = runner.run(); assert(r.missing_sources.length, 0, 'unreadable is present'); assert(r.ok, false, 'unreadable unresolved')
  }) }
  exports.testChangedFiltersBlockPrune = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/b.md'); var r = f.run({ ingestprune: true, ingestinclude: 'a.md' })
    assert(r.prune_blocked.length, 1, 'incompatible selection blocks deletion'); assert(io.fileExists(f.wiki + '/docs/b.md'), true, 'filtered scope preserved')
  }) }
  exports.testUrlPruneRejected = function() { fixture(function(f) {
    var r = f.run({ ingestsource: 'https://example.invalid/a', ingesttype: 'url', ingestprune: true })
    assert(r.ok, false, 'URL prune rejected'); assert(r.reason.indexOf('complete site inventory') >= 0, true, 'explicit explanation')
  }) }
  exports.testRenameReconciliation = function() { fixture(function(f) {
    f.initial(); io.writeFileString(f.src + '/renamed.md', io.readFileString(f.src + '/b.md')); io.rm(f.src + '/b.md')
    var r = f.run({ ingestprune: true }); assert(r.ok, true, stringify(r)); assert(r.written.length, 1, 'new source creates'); assert(r.removed.length, 1, 'old source removed')
  }) }
  exports.testChunkIdentityAndRetrieval = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n## Examples\n\nOLD\n\n## Examples\n\nKEEP'); f.run()
    var s = f.state(), ids = Object.keys(s.chunks); assert(ids.length, 3, 'repeated headings distinct')
    f.write('a.md', '# A\n\n## Examples\n\nKEEP'); f.run(); s = f.state(); assert(Object.keys(s.chunks).length, 2, 'removed chunks collected')
    var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'ro' }, function() {})
    Object.keys(global.__miniAWikiKnowledge.methods).forEach(function(k) { wm[k] = global.__miniAWikiKnowledge.methods[k] })
    wm.search = function() { return [{ path: 'docs/a.md', score: 1 }] }
    var stale = { id: 'stale', page: 'docs/a.md', sourceKey: Object.keys(s.sources)[0], generation: 'old', hash: 'old', normalizedHash: 'old', text: 'OLD', estimatedTokens: 1 }; s.chunks.stale = stale; f.save(s)
    assert(wm.assembleContext('A').chunks.some(function(c) { return c.text.indexOf('OLD') >= 0 }), false, 'stale generation excluded')
    wm.close(); f.run({ ingestforce: true }); assert(Object.keys(f.state().chunks).length, 2, 'explicitly owned orphan retired')
  }) }
  exports.testOriginNamespacesAndNaming = function() { fixture(function(f) {
    f.write('api.md', '# API\n\nFirst'); f.write('index.md', '# Reserved\n\nSafe'); f.write('a b.md', '# Space\n\nSafe'); f.write('a-b.md', '# Dash\n\nSafe'); f.write('世界.md', '# Unicode\n\nSafe')
    var r = f.run(); assert(r.ok, true, stringify(r)); assert(r.written.length, 5, 'unique mappings')
    assert(r.written.indexOf('docs/index.md') >= 0, true, 'source index owns its destination')
    var initial = f.state(); var ids = Object.keys(initial.chunks); var indexChunks = Object.keys(initial.sources).map(function(k) { return initial.sources[k] }).filter(function(entry) { return entry.source === 'index.md' })[0].chunks.length; r = f.run({ ingestsourceid: 'second-origin' }); assert(r.reason, 'index-replacement-required', 'other origin cannot replace an owned index'); io.rm(f.src + '/index.md'); r = f.run({ ingestsourceid: 'second-origin' }); assert(r.ok, true, stringify(r)); assert(r.written.length, 4, 'other origin receives new non-index mappings')
    assert(Object.keys(f.state().chunks).length, ids.length * 2 - indexChunks, 'equal relative paths across origins cannot collide')
  }) }
  exports.testDreamRepairOwnership = function() { fixture(function(f) {
    loadLib(__miniAPath('js/memory/mini-a-dreams.js'))
    f.write('a.md', '# A\n\n# Second\n\nOriginal')
    assert(f.run().ok, true, 'initial ingestion')
    var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' })
    var dreams = new MiniADreams({}, function() {})
    try {
      dreams._repairWikiLint(wm, { issues: [{ type: 'multiple_h1', page: 'docs/a.md' }] })
      assert(wm.read('docs/a.md').body.indexOf('## Second') >= 0, true, 'Dream repairs headings')
    } finally { wm.close() }
    assert(f.run().skipped_unchanged, 1, 'repaired page skipped')
    f.write('a.md', '# A\n\nChanged source')
    assert(f.run().ok, true, 'changed source replaces managed repair')
    io.writeFileString(f.wiki + '/docs/a.md', f.body('docs/a.md') + '\n# Manual')
    var before = f.body('docs/a.md')
    assert(f.run().skipped_unchanged, 1, 'unchanged source preserves manual edit')
    assert(f.body('docs/a.md'), before, 'skip leaves page untouched')
    wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' })
    try { dreams._repairWikiLint(wm, { issues: [{ type: 'multiple_h1', page: 'docs/a.md' }] }) } finally { wm.close() }
    f.write('a.md', '# A\n\nAnother source change')
    assert(f.run().conflicts.length, 1, 'Dream does not adopt manual edits')
  }) }
  exports.testManualEditConflicts = function() { fixture(function(f) {
    f.initial(); io.writeFileString(f.wiki + '/docs/a.md', f.body('docs/a.md') + '\nMANUAL EDIT'); f.write('a.md', '# A\n\nNew source'); io.rm(f.src + '/b.md')
    var r = f.run({ ingestforce: true, ingestprune: true }); assert(r.ok, false, 'force does not bypass conflict'); assert(r.conflicts.length, 1, 'edit reported'); assert(r.removed.length, 0, 'conflict blocks destructive phase'); assert(f.body('docs/a.md').indexOf('MANUAL EDIT') >= 0, true, 'manual edit preserved')
  }) }
  exports.testManualUnownedPage = function() { fixture(function(f) {
    io.mkdir(f.wiki + '/docs'); io.writeFileString(f.wiki + '/docs/a.md', '# Manual\n\nPreserve'); f.write('a.md', '# Source\n\nNew')
    var r = f.run(); assert(r.ok, true, stringify(r)); assert(r.written[0] !== 'docs/a.md', true, 'unowned page not claimed'); assert(f.body('docs/a.md').indexOf('Preserve') >= 0, true, 'manual page retained')
  }) }
  exports.testSharedChunksAndDerivativeInvalidation = function() { fixture(function(f) {
    f.initial(); var s = f.state(), keys = Object.keys(s.sources), removed = keys.filter(function(k) { return s.sources[k].source === 'b.md' })[0], keep = keys.filter(function(k) { return k !== removed })[0]
    var shared = s.sources[removed].chunks[0]; s.sources.sharedProducer = { scopeId: 'other', page: 'manual.md', chunks: [shared], active: true }
    s.facts.shared = { sources: [removed, keep], text: 'derived' }; s.dependencies['docs/b.md'] = ['derived']; s.summaries.sections.derived = { text: 'old' }; f.save(s)
    io.rm(f.src + '/b.md'); var r = f.run({ ingestprune: true }); assert(r.ok, true, stringify(r)); s = f.state()
    assert(isDef(s.chunks[shared.id]), true, 'referenced chunk preserved'); assert(s.facts.shared.invalidated, true, 'multi-source fact invalidated'); assert(s.facts.shared.sources.indexOf(keep) >= 0, true, 'valid contributor retained'); assert(isDef(s.summaries.sections.derived), false, 'dependent summary invalidated')
  }) }
  exports.testCorruptManifestBlocksPrune = function() { fixture(function(f) {
    f.initial(); io.writeFileString(f.wiki + '/.mini-a-wiki-state/manifest.json', '{broken'); io.rm(f.src + '/b.md')
    var r = f.run({ ingestprune: true }); assert(r.ok, false, 'corrupt manifest fails closed'); assert(io.fileExists(f.wiki + '/docs/b.md'), true, 'corrupt state never authorizes deletion')
  }) }
  exports.testLegacyMigration = function() { fixture(function(f) {
    f.initial(); io.mkdir(f.src + '/nested'); f.write('nested/setup.md', '# Setup\n\nLegacy nested source'); f.run({ ingestlayout: 'flat' }); var s = f.state(), old = {}, root = String(new java.io.File(f.src).getCanonicalPath())
    // A v1 ledger predates the prose rule: reproduce its old flattened description.
    var oldPage = f.body('docs/a.md').replace(/^description: FIRST$/m, 'description: "## One FIRST ## Two SECOND ## Three THIRD"')
    io.writeFileString(f.wiki + '/docs/a.md', oldPage)
    Object.keys(s.sources).forEach(function(k) { var v = s.sources[k], key = sha1('markdown|' + root + '|' + v.source); old[key] = { source: v.source, sourceHash: v.sourceHash, page: v.page, chunks: v.chunks.slice(0, 1) } })
    s.version = 1; s.sources = old; f.save(s)
    var r = f.run({ ingestlayout: 'source' }); assert(r.ok, true, stringify(r)); assert(r.migrated.length, 3, 'validated records reassociated'); assert(io.fileExists(f.wiki + '/.mini-a-wiki-ingest/pre-migration.json'), true, 'migration backup')
    assert(io.fileExists(f.wiki + '/docs/nested-setup.md'), true, 'legacy flat binding retained under source layout'); assert(io.fileExists(f.wiki + '/docs/nested/setup.md'), false, 'legacy source layout creates no duplicate')
    assert(f.run().status, 'noop', 'migration idempotent'); assert(Object.keys(f.state().chunks).length, 6, 'full chunks repaired')
  }) }
  exports.testAmbiguousLegacyPreserved = function() { fixture(function(f) {
    f.initial(); var s = f.state(), k = Object.keys(s.sources).filter(function(k) { return s.sources[k].source === 'b.md' })[0]
    delete s.sources[k].scopeId; f.save(s); io.rm(f.src + '/b.md'); var r = f.run({ ingestprune: true })
    assert(r.unresolved.length > 0, true, 'unknown ownership reported'); assert(r.sync_complete, false, 'unresolved is not synchronized'); assert(io.fileExists(f.wiki + '/docs/b.md'), true, 'ambiguous legacy preserved')
  }) }
  exports.testLlmFailureKeepsAppliedVersion = function() { fixture(function(f) {
    f.initial(); var before = f.body('docs/a.md'); f.write('a.md', '# A\n\nNew'); io.rm(f.src + '/b.md')
    var runner = f.runner({ ingestmode: 'distill', ingestprune: true }); runner._setLlm({ prompt: function() { throw new Error('fault: LLM') } })
    var r = runner.run(); assert(r.ok, false, 'LLM failure fails'); assert(r.removed.length, 0, 'failed distill blocks prune'); assert(f.body('docs/a.md'), before, 'old page retained')
    assert(f.run({ ingestmode: 'distill', ingestprune: true }).ok, true, 'retry eligible')
  }) }
  exports.testIndependentPreparedRecovery = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nOriginal scope content')
    var runner = f.runner(), apply = runner._applyJournal
    runner._applyJournal = function() { throw new Error('injected pause before pages') }
    assert(runner.run().ok, false, 'prepared journal remains')
    var journalPath = f.wiki + '/.mini-a-wiki-ingest/journal.json', original = io.readFileString(journalPath)
    var separate = f.src + '/Other Docs'; io.mkdir(separate); io.writeFileString(separate + '/b.md', '# B\n\nIndependent scope content')
    var independent = f.run({ ingestsource: separate, ingestsection: 'other', ingestindependent: true })
    assert(independent.ok, true, stringify(independent))
    assert(io.readFileString(journalPath), original, 'independent run preserves original journal bytes')
    var beforeSources = Object.keys(f.state().sources)
    assert(beforeSources.length, 1, 'only the independent scope is committed')
    var listing = f.runner().manageRecovery('list')
    assert(listing.ok, true, stringify(listing))
    assert(listing.recoveries.length, 1, 'original recovery remains discoverable')
    assert(listing.recoveries[0].resume_command.indexOf('/ingest recovery resume ') === 0, true, 'exact executable resume command')
    var recovered = f.runner().manageRecovery('resume', listing.recoveries[0].id)
    assert(recovered.ok, true, stringify(recovered))
    assert(Object.keys(f.state().sources).length, 2, 'resumed snapshot preserves independent source records')
    assert(isMap(f.state().sources[beforeSources[0]]), true, 'independent metadata retained')
    assert(f.body('other/b.md').indexOf('Independent scope content') >= 0, true, 'independent page retained')
    assert(f.body('docs/a.md').indexOf('Original scope content') >= 0, true, 'original page resumed')
    assert(f.runner().manageRecovery('list').recoveries.length, 0, 'all completed journals removed')
  }) }
  exports.testMultipleRecoveryAndDiscard = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nOriginal pending page')
    var first = f.runner(); first._finalize = function() { return { ok: false } }
    assert(first.run().ok, false, 'first finalization pending')
    var second = f.runner({ ingestsection: 'other', ingestindependent: true }); second._finalize = first._finalize
    assert(second.run().ok, false, 'second scope finalization pending')
    var entries = f.runner().manageRecovery('list').recoveries
    assert(entries.length, 2, 'both pending scopes listed')
    var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'ro', wikiretrievalv2: true }, function() {})
    try {
      global.__miniAWikiKnowledge.install(wm)
      assert(wm._knowledgeJournalPending(), true, 'derivative guard sees all journals')
      var pending = (wm._retrievalV2 || wm._legacyRetrievalV2)._pending()
      assert(pending['docs/a.md'], true, 'original pending page suppressed')
      assert(pending['other/a.md'], true, 'independent pending page suppressed')
    } finally { wm.close() }
    var target = entries.filter(function(e) { return e.scope.section === 'other' })[0]
    var path = target.journal, original = io.readFileString(path)
    assert(f.runner().manageRecovery('discard', target.id).ok, false, 'discard requires explicit confirmation')
    assert(f.runner({ wikiaccess: 'ro' }).manageRecovery('discard', target.id, true).ok, false, 'read-only discard blocked')
    assert(f.runner({ ingestdryrun: true }).manageRecovery('discard', target.id, true).ok, false, 'dry-run discard blocked')
    assert(io.readFileString(path), original, 'blocked choices preserve journal')
    var lockFile = new java.io.RandomAccessFile(f.wiki + '/.mini-a-wiki-ingest/writer.lock', 'rw'), lockChannel = lockFile.getChannel(), lock = lockChannel.lock()
    try { assert(f.runner().manageRecovery('discard', target.id, true).ok, false, 'discard respects the active writer lock') }
    finally { lock.release(); lockChannel.close(); lockFile.close() }
    var discarded = f.runner().manageRecovery('discard', target.id, true)
    assert(discarded.ok, true, stringify(discarded))
    assert(io.readFileString(discarded.archive), original, 'discard archives exact bytes')
    assert(io.fileExists(f.wiki + '/other/a.md'), true, 'discard does not roll back pages')
    assert(f.runner().manageRecovery('list').recoveries.length, 1, 'only selected journal discarded')
    io.rm(f.src)
    var resumed = f.runner().manageRecovery('resume', entries.filter(function(e) { return e.id !== target.id })[0].id)
    assert(resumed.ok, true, stringify(resumed))
    assert(resumed.status, 'recovered', 'finalization can resume without original source')
  }) }
  exports.testIndependentOverlapAndLegacy = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nSource')
    var runner = f.runner(); runner._applyJournal = function() { throw new Error('pause') }; runner.run()
    var path = f.wiki + '/.mini-a-wiki-ingest/journal.json', original = io.readFileString(path)
    var overlap = f.run({ ingestsourceid: 'different origin', ingestindependent: true })
    assert(overlap.ok, false, 'same destination page cannot be independently ingested')
    assert(overlap.reason, 'pending-recovery-page-conflict', stringify(overlap))
    assert(io.fileExists(f.wiki + '/docs/a.md'), false, 'overlap is blocked before page writes')
    assert(io.readFileString(path), original, 'overlap leaves recovery untouched')
    var old = af.fromJson(original); delete old.scope; delete old.baseState; old.version = 1
    io.writeFileString(path, stringify(old))
    var listing = f.runner().manageRecovery('list')
    assert(listing.recoveries[0].scope.unknown, true, 'old journals report unavailable scope rather than inventing one')
    var legacyBytes = io.readFileString(path)
    var separate = f.src + '/Other'; io.mkdir(separate); io.writeFileString(separate + '/b.md', '# B\n\nOther source')
    var independent = f.run({ ingestsource: separate, ingestsection: 'other', ingestindependent: true })
    assert(independent.ok, true, stringify(independent))
    assert(io.readFileString(path), legacyBytes, 'legacy journal preserved byte for byte during independent ingestion')
    var resumed = f.runner().manageRecovery('resume', listing.recoveries[0].id)
    assert(resumed.ok, true, stringify(resumed))
    assert(Object.keys(f.state().sources).length, 2, 'legacy resume preserves the independent source')
    assert(f.body('docs/a.md').indexOf('Source') >= 0, true, 'legacy recovery resumes saved operations by ID')
  }) }
  exports.testRecoveryRebaseConflict = function() { fixture(function(f) {
    f.initial(); f.write('a.md', '# A\n\nNew original content')
    var runner = f.runner(); runner._applyJournal = function() { throw new Error('pause') }; runner.run()
    var before = f.body('docs/a.md'), state = f.state(), key = Object.keys(state.sources).filter(function(k) { return state.sources[k].source === 'a.md' })[0]
    state.sources[key].sourceHash = 'concurrent-edit'; f.save(state)
    var entries = f.runner().manageRecovery('list').recoveries
    var resumed = f.runner().manageRecovery('resume', entries[0].id)
    assert(resumed.ok, false, 'conflicting manifest record blocks rebase')
    assert(resumed.error.indexOf('recovery manifest conflict') >= 0, true, stringify(resumed))
    assert(f.body('docs/a.md'), before, 'rebase conflict detected before page writes')
    assert(f.state().sources[key].sourceHash, 'concurrent-edit', 'concurrent state preserved')
  }) }
  exports.testSpacedPathsAndRecoveryScope = function() { fixture(function(f) {
    var source = f.src + '/Source  Docs'
    io.mkdir(source)
    io.writeFileString(source + '/a file.md', '# Spaced source\n\nContent with spaces.')
    var args = { ingestsource: source, ingestsection: 'Team Docs / Reference', ingestsourceid: 'Logical Origin' }
    var runner = f.runner(args)
    runner._finalize = function() { return { ok: false, reindexed: false } }
    assert(runner.run().ok, false, 'leave a real pending finalization')
    var journalPath = f.wiki + '/.mini-a-wiki-ingest/journal.json'
    var before = io.readFileString(journalPath)
    var blocked = f.run({ ingestsource: source, ingestsection: 'Other', ingestforce: true })
    assert(blocked.status, 'blocked', 'different scope is explicitly blocked even with force')
    assert(blocked.reason, 'recovery-scope-mismatch', 'stable recovery reason')
    assert(blocked.recovery.scope.source, source, 'original spaced source is reported')
    assert(blocked.recovery.scope.sourceid, 'Logical Origin', 'logical origin is reported')
    assert(io.readFileString(journalPath), before, 'mismatch leaves journal untouched')
    var resumed = f.run(args)
    assert(resumed.ok, true, stringify(resumed))
    assert(resumed.recovered, true, 'normalized section identity resumes original journal')
    assert(f.run(args).status, 'noop', 'space-containing source filename is idempotent')
  }) }
  exports.testRetrievalGenerationFinalize = function() { fixture(function(f) {
    var options = { wikiretrievalv2: true, wikilexical: { language: 'english', ngrams: true } }
    f.write('a.md', '# A\n\nOriginal content')
    assert(f.run(options).ok, true, 'initial v2 ingest succeeds')
    f.write('a.md', '# A\n\nUpdated content')
    assert(f.run(options).ok, true, 'fresh manager with identical configuration can update')
    var serving = f.wiki + '/.mini-a-wiki-serving/'
    var manifest = function() { return af.fromJson(io.readFileString(serving + af.fromJson(io.readFileString(serving + 'current.json')).generation + '/manifest.json')) }
    assert(manifest().catalogue.depth > 0, true, 'compatible finalization remains incremental')
    options.wikilexical.ngrams = false
    f.write('a.md', '# A\n\nChanged contract content')
    assert(f.run(options).ok, true, 'normal ingest rebuilds an incompatible generation')
    assert(manifest().catalogue.depth, 0, 'incompatible finalization publishes a full base')
    var runner = f.runner(options)
    f.write('a.md', '# A\n\nRecoveryneedle content')
    runner._finalize = function() { return { ok: false, reindexed: false } }
    assert(runner.run().ok, false, 'leave applied pages pending finalization')
    options.wikilexical.ngrams = true
    var recovered = f.run(options)
    assert(recovered.ok, true, stringify(recovered))
    assert(recovered.recovered, true, 'incompatible serving generation can recover finalization')
    assert(recovered.llm_calls, 0, 'recovery does not repeat distillation')
    var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'ro', wikiretrievalv2: true, wikilexical: options.wikilexical }, function() {})
    try {
      var hits = wm.agenticSearch('recoveryneedle', { limit: 5 })
      assert(hits.ok, true, stringify(hits))
      assert(hits.results.length > 0, true, 'rebuilt generation serves the updated page')
    } finally { wm.close() }
    assert(f.run(options).status, 'noop', 'recovered ingest is idempotent')
  }) }
  exports.testBundleExportRecovery = function() { [false, true].forEach(function(explicit) { fixture(function(f) {
    var wm = new MiniAWikiManager({backend:'fs', root:f.wiki, access:'rw', wikiretrievalv2:true}, function() {})
    try {
      assert(wm.reindex().ok, true, 'publish initial serving generation')
      var engine = wm._retrievalV2, original = engine.exportBundle
      engine.config.bundlePath = f.wiki + '/serving.zip'
      engine.exportBundle = function() { return {ok:false, error:'injected-export-failure'} }
      f.write('a.md', '# A\n\nexportrecoveryneedle')
      var runner = f.runner({wikimanager:wm}), failed = runner.run()
      assert(failed.ok, false, 'bundle export failure must fail ingestion')
      var entries = runner.manageRecovery('list').recoveries
      assert(entries.length, 1, 'export failure keeps a retryable journal')
      var generation = io.readFileString(engine.root + '/current.json')
      engine.exportBundle = original
      var recovered = explicit ? runner.manageRecovery('resume', entries[0].id) : runner.run()
      assert(recovered.ok, true, stringify(recovered))
      assert(io.fileExists(engine.config.bundlePath), true, 'recovery publishes the configured bundle')
      assert(io.readFileString(engine.root + '/current.json'), generation, 'export retry does not rebuild committed pages')
      assert(runner.manageRecovery('list').recoveries.length, 0, 'successful export clears journal')
      assert(wm.agenticSearch('exportrecoveryneedle').results.length, 1, 'local search remains available')
    } finally { wm.close() }
  }) }) }
  exports.testFinalizeRecovery = function() { fixture(function(f) {
    var runner = f.runner(); f.write('a.md', '# A\n\nSource'); runner._finalize = function() { return { ok: false, reindexed: false } }
    var r = runner.run(); assert(r.ok, false, 'finalize failure partial'); assert(r.status, 'partial', 'partial result'); assert(io.fileExists(f.wiki + '/.mini-a-wiki-ingest/journal.json'), true, 'pending journal retained')
    r = f.run(); assert(r.ok, true, stringify(r)); assert(r.recovered, true, 'pending finalization recovered'); assert(r.llm_calls, 0, 'no redistillation'); assert(f.run().status, 'noop', 'recovery idempotent')
  }) }
  exports.testDryRunNoDestinationMutation = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/b.md'); f.write('a.md', '# A\n\nChanged')
    var snapshot = function(dir) { var out = {}; var walk = function(d) { io.listFiles(d).files.forEach(function(x) { if (x.isDirectory) walk(x.canonicalPath); else out[String(x.canonicalPath)] = [sha1(io.readFileString(x.canonicalPath)), String(new java.io.File(x.canonicalPath).lastModified())] }) }; walk(dir); return stringify(out) }
    var before = snapshot(f.wiki), r = f.run({ ingestdryrun: true, ingestprune: true, ingestmode: 'distill' })
    assert(r.status, 'planned', 'dry-run planned'); assert(r.planned_writes.length, 1, 'same destination identity plans current changed source'); assert(r.planned_removals.length, 1, 'canonical destination identity preserves dry prune scope'); assert(r.written.length, 0, 'no applied writes'); assert(r.removed.length, 0, 'no applied deletes'); assert(f.prompts.length, 0, 'no dry-run LLM'); assert(snapshot(f.wiki), before, 'all destination bytes and timestamps unchanged')
    var nonexistent = f.wiki + '/nonexistent'; r = f.run({ ingestdryrun: true, wikiroot: nonexistent }); assert(r.ok, true, stringify(r)); assert(io.fileExists(nonexistent), false, 'no destination initialization')
  }) }
  exports.testBorrowedRemoteContractsAndFailures = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nSource'); f.write('b.md', '# B\n\nSource')
    var pages = {}, versions = {}, state, closed = 0, conflictPath
    var saveFails = false, deleteFails = false, writeFails = false
    var wm = Object.create(MiniAWikiManager.prototype)
    wm._access = 'rw'; wm._backendType = 'es'; wm._config = { esurl: 'mock://es', esindex: 'wiki', indexdir: f.wiki }; wm._logFn = function() {}
    // Model a remote store that accepts writes only for the observed version.
    wm._backend = {
      root: f.wiki,
      read: function(path) { return pages[path] },
      observe: function(path) {
        return isDef(pages[path]) ? { raw: pages[path], token: versions[path] } : { raw: null }
      },
      mutate: function(path, raw, observed) {
        if (conflictPath === path) {
          pages[path] += '\n\nConcurrent manual edit.'
          versions[path]++
          conflictPath = __
        }
        if (this.observe(path).token !== observed.token) return false
        if (raw === null) {
          if (deleteFails) throw new Error('fault: delete')
          delete pages[path]
        } else {
          if (writeFails) throw new Error('fault: write')
          pages[path] = raw
        }
        versions[path] = (versions[path] || 0) + 1
        return true
      }
    }
    wm.close = function() { closed++ }; wm.knowledgeLoadState = function() { return state ? af.fromJson(stringify(state)) : wm._knowledgeEmptyState() }
    wm.knowledgeSaveState = function(s) { if (saveFails) return false; state = af.fromJson(stringify(s)); return true }
    wm.write = function(path, meta, body, options) {
      var raw = wm._serializeFrontmatter(meta, body)
      try {
        this._commitMutation(path, raw, options.observed)
        options.capture.raw = raw
        return { ok: true }
      } catch(e) { return __miniAWikiMutationResult(e) }
    }
    wm.delete = function(path, options) {
      try {
        this._commitMutation(path, null, options.observed)
        return { ok: true }
      } catch(e) { return __miniAWikiMutationResult(e) }
    }
    var run = function(extra) { var params = merge({}, extra || {}); params.wikimanager = wm; var runner = f.runner(params); runner._finalize = function() { return { ok: true, reindexed: true } }; return runner.run() }
    var initial = run(); assert(initial.ok, true, 'simulated remote write: ' + stringify(initial)); assert(closed, 0, 'borrowed manager never closed')
    f.write('a.md', '# A\n\nChanged'); saveFails = true; var r = run(); assert(r.ok, false, 'state persistence failure reported'); saveFails = false
    r = run(); assert(r.ok, true, stringify(r)); assert(r.recovered, true, 'page-before-manifest interruption recovered')
    io.rm(f.src + '/b.md'); deleteFails = true; r = run({ ingestprune: true }); assert(r.ok, false, 'delete failure reported'); deleteFails = false
    r = run({ ingestprune: true }); assert(r.ok, true, stringify(r)); assert(isDef(pages['docs/b.md']), false, 'recovered delete')
    f.write('a.md', '# A\n\nAnother'); writeFails = true; r = run(); assert(r.ok, false, 'write failure reported'); writeFails = false; assert(run().ok, true, 'write recovery succeeds')
    var priorState = stringify(state)
    f.write('a.md', '# A\n\nNew source content')
    conflictPath = 'docs/a.md'
    r = run()
    assert(r.ok, false, 'ingestion refuses a stale observation')
    assert(r.error.indexOf('stale-revision') >= 0, true, 'reports the remote conflict')
    assert(r.recovery_pending, true, 'retains the unresolved ingestion journal')
    assert(r.written.length, 0, 'a refused write is not reported as applied')
    assert(pages['docs/a.md'].indexOf('Concurrent manual edit.') >= 0, true, 'preserves the winning page')
    assert(stringify(state), priorState, 'losing ingestion does not advance ownership')
    assert(closed, 0, 'all borrowed-manager paths preserve ownership')
  }) }
  exports.testConcurrentManifestChange = function() { fixture(function(f) {
    f.initial(); f.write('a.md', '# A\n\nChanged')
    var runner = f.runner({ ingestmode: 'distill' }); runner._setLlm({ promptJSONWithStats: function(p) {
      var s = f.state(); s.telemetry.concurrent = true; f.save(s)
      return { response: { title: 'A', body: '# A\n\nChanged' } }
    } })
    var r = runner.run(); assert(r.ok, false, 'concurrent state rejected'); assert(r.error.indexOf('concurrently') >= 0, true, 'concurrency reason'); assert(f.state().telemetry.concurrent, true, 'concurrent update preserved'); assert(f.body('docs/a.md').indexOf('FIRST') >= 0, true, 'no lost-update write')
  }) }
  exports.testSourceChangesBlockPrune = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/b.md'); var runner = f.runner({ ingestprune: true }), discover = runner._discover, n = 0
    runner._discover = function(r) { n++; if (n === 2) f.write('b.md', '# B\n\nReappeared'); return discover.call(this, r) }
    var r = runner.run(); assert(r.ok, false, 'source race blocks sync'); assert(r.removed.length, 0, 'reappeared source preserved')
  }) }
  exports.testReorderingAndRepeatedCycles = function() { fixture(function(f) {
    f.initial()
    for (var i = 0; i < 3; i++) {
      f.write('a.md', '# A\n\n## Three\n\nTHIRD\n\n## One\n\nFIRST' + i)
      var r = f.run({ ingestmode: 'distill' }); assert(r.ok, true, stringify(r))
      var prompt = f.prompts.filter(function(p) { return p.indexOf('## Source\na.md\n') >= 0 }).pop(); assert(prompt.indexOf('THIRD') < prompt.indexOf('FIRST'), true, 'current section order')
      assert(Object.keys(f.state().chunks).length, 4, 'repeated cycles do not accumulate chunks')
    }
  }) }
  exports.testStructuralMoveInterruptedWritesAndPublication = function() {
    fixture(function(f) {
      f.write('a.md', '# A\n\n[Other](b.md)'); f.write('b.md', '# B\n\n[Back](a.md)'); f.run()
      var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {}), write = wm._backend.write
      wm._backend.write = function(path, raw) { if (path === 'docs/b.md') throw new Error('injected page failure'); return write.call(this, path, raw) }
      assert(wm.move('docs/a.md', 'topics/a.md').ok, false, 'partial page failure reported')
      assert(wm.knowledgeMovePending(), true, 'partial operation retained for replay'); wm._backend.write = write; wm.close()
      var r = f.run(); assert(r.ok, true, stringify(r)); assert(f.body('docs/b.md').indexOf('../topics/a.md') >= 0, true, 'replay finishes incoming link repair')
      wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {})
      var build = wm._retrievalV2.build; wm._retrievalV2.build = function() { return { ok: false, error: 'injected publication failure' } }
      assert(wm.move('topics/a.md', 'topics/setup/a.md').ok, false, 'publication failure reported')
      assert(wm.knowledgeMovePending(), true, 'publication failure retains journal'); wm._retrievalV2.build = build
      assert(wm.move('topics/a.md', 'topics/setup/a.md').ok, true, 'same manager can recover despite its earlier failed publication')
      wm._retrievalV2.build = function() { return { ok: false, error: 'injected restart publication failure' } }
      assert(wm.move('topics/setup/a.md', 'topics/recovered/a.md').ok, false, 'prepare publication failure before restart'); wm._retrievalV2.build = build; wm.close()
      r = f.run(); assert(r.ok, true, stringify(r)); assert(io.fileExists(f.wiki + '/topics/a.md'), false, 'recovered publication retains only current path')
      var reader = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'ro' }, function() {})
      assert(reader.retrieve('Other').evidence.some(function(e) { return e.path === 'topics/recovered/a.md' }), true, 'fresh retrieval sees recovered destination'); reader.close()
    })
    fixture(function(f) {
      f.write('a.md', '# A\n\n[Other](b.md)'); f.write('b.md', '# B\n\n[Back](a.md)'); f.run()
      var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {}), write = wm._backend.write
      wm._backend.write = function(path, raw) {
        var result = write.call(this, path, raw)
        if (path === 'topics/a.md') io.writeFileString(f.wiki + '/docs/b.md', f.body('docs/b.md') + '\nCONCURRENT EDIT')
        return result
      }
      assert(wm.move('docs/a.md', 'topics/a.md').ok, false, 'external edit between preflight and write blocks move')
      assert(f.body('docs/b.md').indexOf('CONCURRENT EDIT') >= 0, true, 'concurrent edit is never overwritten')
      wm._backend.write = write; wm.close()
    })
    fixture(function(f) {
      f.initial(); var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {}), save = wm.knowledgeSaveState
      wm.knowledgeSaveState = function() { return false }; assert(wm.move('docs/a.md', 'topics/a.md').ok, false, 'prepare interrupted state'); wm.knowledgeSaveState = save; wm.close()
      var external = f.body('topics/a.md') + '\nEXTERNAL EDIT'; io.writeFileString(f.wiki + '/topics/a.md', external)
      var r = f.run(); assert(r.ok, false, 'external edit prevents replay'); assert(r.recovery_pending, true, 'structural recovery remains visible')
      assert(f.body('topics/a.md'), external, 'replay never overwrites conflicting content')
    })
  }
  exports.testIncrementalSourceLinkResolution = function() { fixture(function(f) {
    f.write('entry.md', '# Entry\n\n[Target](<Target File.md>#details)')
    var r = f.run(); assert(r.ok, true, stringify(r))
    assert(f.body('docs/entry.md').indexOf('Target File.md') >= 0, true, 'missing destination remains unresolved')
    f.write('Target File.md', '# Target\n\n## Details\n\nAvailable later')
    r = f.run(); assert(r.ok, true, stringify(r))
    assert(r.written.length, 2, 'new target also regenerates unchanged referring source')
    assert(f.body('docs/entry.md').indexOf('[Target](<target-file.md>#details)') >= 0, true, 'incremental ingestion resolves newly available target')
    assert(f.run().status, 'noop', 'stable bindings need no repeated writes')
    f.write('unrelated.md', '# Unrelated\n\nIndependent source')
    r = f.run(); assert(r.ok, true, stringify(r)); assert(r.written.length, 1, 'unrelated new source does not regenerate existing pages')
    var state = f.state(); Object.keys(state.sources).forEach(function(key) { delete state.sources[key].sourceLinksHash }); f.save(state)
    r = f.run(); assert(r.ok, true, stringify(r)); assert(r.written.length, 1, 'legacy migration refreshes resolved links without rewriting sources that have no links')
    assert(f.run().status, 'noop', 'legacy link tracking is established once')
    var edited = f.body('docs/entry.md') + '\nManual note\n'
    io.writeFileString(f.wiki + '/docs/entry.md', edited)
    state = f.state(); Object.keys(state.sources).forEach(function(key) { delete state.sources[key].sourceLinksHash }); f.save(state)
    r = f.run(); assert(r.conflicts.length > 0, true, 'legacy dependency migration preserves local edit conflict')
    assert(f.body('docs/entry.md'), edited, 'link repair never overwrites manual edits')
  }) }
  exports.testSourceLayoutCollisionsAndLinkForms = function() { fixture(function(f) {
    f.write('a b.md', '# First\n\nFirst page'); f.write('a+b.md', '# Second\n\nSecond page')
    f.write('entry.md', '# Entry\n\n[First](<a b.md>)\n[`Second`](a%2Bb.md#section)\n`[Literal](a%20b.md)`\n[Reference][ref]\n\n[ref]: <a b.md> "Title"\n[Outside](../a%20b.md)')
    var r = f.run({ ingestlayout: 'source' }); assert(r.ok, true, stringify(r))
    var paths = {}, state = f.state(); Object.keys(state.sources).forEach(function(key) { paths[state.sources[key].source] = state.sources[key].page.replace(/^docs\//, '') })
    assert(paths['a b.md'] !== paths['a+b.md'], true, 'sanitized collisions get different destinations')
    var body = f.body('docs/entry.md')
    assert(body.indexOf('[First](<' + paths['a b.md'] + '>)') >= 0, true, 'angle-delimited link resolves spaces')
    assert(body.indexOf('[`Second`](' + paths['a+b.md'] + '#section)') >= 0, true, 'code in a link label does not disable rewriting')
    assert(body.indexOf('`[Literal](a%20b.md)`') >= 0, true, 'inline code remains literal')
    assert(body.indexOf('[ref]: <' + paths['a b.md'] + '> "Title"') >= 0, true, 'reference definition keeps title')
    assert(body.indexOf('[Outside](../a%20b.md)') >= 0, true, 'out-of-root page link is not rebound inside the source')
    assert(r.unresolved_links.length, 1, 'out-of-root page link reported')
    assert(f.runner({ ingestlayout: 'source' })._wikiPathFor('docs', { rel: 'https://example.com/a', url: 'https://example.com/a' }).substring(5).indexOf('/'), -1, 'URL sources do not acquire artificial folders')
  }) }
  exports.testSourceFolderLayoutAndLinks = function() { fixture(function(f) {
    io.mkdir(f.src + '/Guide'); io.mkdir(f.src + '/api')
    f.write('Guide/Setup.md', '# Setup\n\n[Auth](../api/auth.md#token)\n[External](https://example.com/a.md)\n[Missing](missing.md)\n\n```md\n[Literal](../api/auth.md)\n```')
    f.write('api/auth.md', '# Auth\n\n## Token\n\n[Setup](../Guide/Setup.md)')
    f.write('api/index.md', '# Source index\n\nContent')
    f.write('api-auth.md', '# Distinct\n\nDifferent source')
    var preview = f.run({ ingestlayout: 'source', ingestdryrun: true })
    assert(preview.ok, true, stringify(preview)); assert(io.fileExists(f.wiki + '/docs/guide/setup.md'), false, 'preview writes no pages')
    assert(preview.planned_writes.indexOf('docs/guide/setup.md') >= 0, true, 'preview exposes nested destination')
    var r = f.run({ ingestlayout: 'source' }); assert(r.ok, true, stringify(r))
    assert(f.body('docs/guide/setup.md').indexOf('[Auth](../api/auth.md#token)') >= 0, true, 'parent link and anchor resolve')
    assert(f.body('docs/api/auth.md').indexOf('[Setup](../guide/setup.md)') >= 0, true, 'sanitized destination used')
    assert(f.body('docs/guide/setup.md').indexOf('[Literal](../api/auth.md)') >= 0, true, 'code fence preserved')
    assert(r.unresolved_links.length, 1, 'unresolved local page reported')
    assert(io.fileExists(f.wiki + '/docs/guide/index.md'), true, 'nested index generated')
    var state = f.state(), indexSource = Object.keys(state.sources).map(function(k) { return state.sources[k] }).filter(function(x) { return x.source === 'api/index.md' })[0]
    assert(indexSource.page, 'docs/api/index.md', 'source index is the landing page')
    assert(io.fileExists(f.wiki + '/docs/api-auth.md'), true, 'flat-looking leaf stays distinct')
    f.write('new.md', '# New\n\nNew page'); r = f.run({ ingestlayout: 'flat' })
    assert(r.ok, true, stringify(r)); assert(io.fileExists(f.wiki + '/docs/guide/setup.md'), true, 'changing layout keeps existing binding')
    assert(io.fileExists(f.wiki + '/docs/guide-setup.md'), false, 'no implicit migration')
    assert(f.run({ ingestlayout: 'invalid' }).ok, false, 'invalid layout rejected')
  }) }
  exports.testOrganizedMoveReingestionAndPrune = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n[Other](b.md#section)'); f.write('b.md', '# B\n\n## Section\n\n[Back](a.md)')
    assert(f.run().ok, true, 'initial ingestion')
    var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {})
    assert(wm.move('docs/a.md', 'topics/setup/a.md').ok, true, 'move publishes structural changes'); wm.close()
    assert(f.body('docs/b.md').indexOf('../topics/setup/a.md') >= 0, true, 'incoming link repaired')
    assert(f.body('topics/setup/a.md').indexOf('../../docs/b.md#section') >= 0, true, 'outgoing link rebased')
    var r = f.run(); assert(r.ok, true, stringify(r)); assert(r.written.length, 0, 'link-only changes are not source edits')
    f.write('a.md', '# A\n\nUpdated [Other](b.md#section)'); f.write('b.md', '# B\n\n## Section\n\nUpdated [Back](a.md)')
    r = f.run(); assert(r.ok, true, stringify(r)); assert(r.written.indexOf('topics/setup/a.md') >= 0, true, 'refresh stays at organized destination')
    assert(f.body('topics/setup/a.md').indexOf('../../docs/b.md#section') >= 0, true, 'refreshed outgoing link remains correct')
    assert(f.body('docs/b.md').indexOf('../topics/setup/a.md') >= 0, true, 'refreshed incoming link remains correct')
    assert(io.fileExists(f.wiki + '/docs/a.md'), false, 'old destination never recreated')
    var reader = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'ro' }, function() {})
    assert(reader.read('topics/setup/a.md').raw.indexOf('Updated') >= 0, true, 'fresh reader sees moved update'); reader.close()
    io.rm(f.src + '/a.md'); r = f.run({ ingestprune: true })
    assert(r.ok, true, stringify(r)); assert(r.removed.indexOf('topics/setup/a.md') >= 0, true, 'prune follows organized binding')
  }) }
  exports.testStructuralMoveRecoveryAndConflicts = function() { fixture(function(f) {
    f.write('a.md', '# A\n\n[Other](b.md)'); f.write('b.md', '# B\n\n[Back](a.md)'); f.run()
    var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {}), save = wm.knowledgeSaveState
    wm.knowledgeSaveState = function() { return false }
    var moved = wm.move('docs/a.md', 'topics/a.md')
    assert(moved.ok, false, 'manifest failure reported'); assert(wm.knowledgeMovePending(), true, 'journal retained')
    assert(wm.write('manual.md', { title: 'Manual' }, '# Manual').ok, false, 'unrelated writes blocked during recovery')
    wm.knowledgeSaveState = save; wm.close()
    assert(f.run({ ingestdryrun: true }).ok, false, 'dry run does not replay journal')
    var r = f.run(); assert(r.ok, true, stringify(r)); assert(io.fileExists(f.wiki + '/.mini-a-wiki-move/journal.json'), false, 'ingestion recovers move')
    wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {})
    var edited = wm.read('topics/a.md'); wm.write('topics/a.md', edited.meta, '# A\n\nMANUAL CHANGE')
    assert(wm.move('topics/a.md', 'topics/edited.md').ok, true, 'manual content may be relocated'); wm.close()
    r = f.run({ ingestforce: true }); assert(r.ok, false, 'move cannot adopt manual edits'); assert(r.conflicts.length > 0, true, 'manual edit ownership conflict retained')
    assert(f.body('topics/edited.md').indexOf('MANUAL CHANGE') >= 0, true, 'manual edit preserved')
  }) }
  exports.testExistingWikiMoveBinding = function() { fixture(function(f) {
    f.initial(); var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {})
    assert(wm.move('docs/a.md', 'docs/moved.md').ok, true, 'wiki tool move'); wm.close()
    var r = f.run(); assert(r.ok, true, stringify(r)); assert(io.fileExists(f.wiki + '/docs/a.md'), false, 'old path is not recreated'); assert(r.written.length, 0, 'verified structural move needs no source rewrite'); assert(r.skipped_unchanged, 2, 'unchanged sources skipped')
  }) }
  exports.testDryMigrationNoWrite = function() { fixture(function(f) {
    f.initial(); var s = f.state(), old = {}, root = String(new java.io.File(f.src).getCanonicalPath())
    Object.keys(s.sources).forEach(function(k) { var v = s.sources[k]; old[sha1('markdown|' + root + '|' + v.source)] = { source: v.source, sourceHash: v.sourceHash, page: v.page, chunks: v.chunks.slice(0, 1) } })
    s.version = 1
    s.sources = old
    f.save(s)
    var before = io.readFileString(f.wiki + '/.mini-a-wiki-state/manifest.json')
    var current = f.body('docs/a.md')
    // A v1 ledger cannot authenticate a newer description without a signature.
    var blocked = f.run({ ingestdryrun: true })
    assert(blocked.ok, false, 'unverified description blocks migration')
    assert(blocked.conflicts.some(c => c.source === 'a.md'), true, 'ownership conflict identified')
    assert(f.body('docs/a.md'), current, 'unverified page preserved')
    assert(io.readFileString(f.wiki + '/.mini-a-wiki-state/manifest.json'), before, 'conflict preserves manifest')
    var legacy = current.replace(/^description: FIRST$/m, 'description: "## One FIRST ## Two SECOND ## Three THIRD"')
    io.writeFileString(f.wiki + '/docs/a.md', legacy)
    var r = f.run({ ingestdryrun: true })
    assert(r.ok, true, stringify(r))
    assert(r.planned_migrations.length, 2, 'both legacy records verified')
    assert(f.body('docs/a.md'), legacy, 'dry migration changes no page')
    assert(io.readFileString(f.wiki + '/.mini-a-wiki-state/manifest.json'), before, 'dry migration changes no manifest')
    assert(io.fileExists(f.wiki + '/.mini-a-wiki-ingest/pre-migration.json'), false, 'no dry migration backup mutation')
  }) }
  exports.testReadOnlyEntryAndBorrowedManager = function() { fixture(function(f) {
    f.initial(); var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'rw' }, function() {}), closed = false, originalClose = wm.close
    wm.close = function() { closed = true }
    var r = f.runner({ wikimanager: wm, ingestforce: true }); assert(r._args.wikimanager === wm, true, 'original borrowed instance retained'); assert(r.run().ok, true, 'borrowed real writer reused'); assert(closed, false, 'borrowed writer is not closed')
    assert(f.run({ wikiaccess: 'ro', ingestforce: true }).ok, false, 'explicit ro refused'); originalClose.call(wm)
    var wrapper = io.readFileString('mini-a-ingest.yaml'); assert(wrapper.indexOf('isDef(args.wikiaccess) ? args.wikiaccess') >= 0, true, 'standalone preserves explicit access')
  }) }
  exports.testWikiWriterLock = function() { fixture(function(f) {
    f.initial(); var file = new java.io.RandomAccessFile(f.wiki + '/.mini-a-wiki-ingest/writer.lock', 'rw'), channel = file.getChannel(), lock = channel.lock()
    try { var r = f.run({ ingestforce: true }); assert(r.ok, false, 'concurrent ingestion rejected'); assert(r.written.length, 0, 'locked writer applies nothing') }
    finally { lock.release(); channel.close(); file.close() }
  }) }
  exports.testDeleteBeforeManifestRecovery = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/b.md'); var runner = f.runner({ ingestprune: true }), apply = runner._applyJournal
    runner._applyJournal = function(wm, journal, path, result) {
      var save = wm.knowledgeSaveState; wm.knowledgeSaveState = function() { return false }
      try { return apply.call(this, wm, journal, path, result) } finally { wm.knowledgeSaveState = save }
    }
    var r = runner.run(); assert(r.ok, false, 'delete-before-state failure reported'); assert(io.fileExists(f.wiki + '/docs/b.md'), false, 'page delete applied before interruption')
    r = f.run({ ingestprune: true }); assert(r.ok, true, stringify(r)); assert(r.recovered, true, 'already absent deletion recovered'); assert(f.run({ ingestprune: true }).status, 'noop', 'repeat recovery idempotent')
  }) }
  exports.testPendingJournalSuppressesRetrieval = function() { fixture(function(f) {
    f.initial(); f.write('a.md', '# A\n\nNew'); var runner = f.runner(); runner._finalize = function() { return { ok: false, reindexed: false } }; assert(runner.run().ok, false, 'pending finalize journal')
    var wm = new MiniAWikiManager({ backend: 'fs', root: f.wiki, access: 'ro' }, function() {})
    Object.keys(global.__miniAWikiKnowledge.methods).forEach(function(k) { wm[k] = global.__miniAWikiKnowledge.methods[k] }); wm.search = function() { return [{ path: 'docs/a.md' }] }
    assert(wm.assembleContext('A').chunks.length, 0, 'pending affected evidence suppressed'); wm.close()
  }) }
  exports.testCorruptLedgerBlocksApproximateMigration = function() { fixture(function(f) {
    f.initial(); io.writeFileString(f.wiki + '/.mini-a-wiki-ingest/ledger.json', '{corrupt'); io.rm(f.src + '/b.md')
    var r = f.run({ ingestprune: true }); assert(r.ok, false, 'unreadable ledger fails closed'); assert(io.fileExists(f.wiki + '/docs/b.md'), true, 'no approximate ownership prune')
  }) }
  exports.testAtomicJournalFailure = function() { fixture(function(f) {
    f.initial(); var before = f.body('docs/a.md'); f.write('a.md', '# A\n\nChanged')
    var runner = f.runner(); runner._atomicJson = function() { throw new Error('fault: atomic persistence unavailable') }
    var r = runner.run(); assert(r.ok, false, 'prepared journal must persist'); assert(f.body('docs/a.md'), before, 'no page writes without persisted journal')
  }) }
  exports.testSeparateUrlsDoNotPrune = function() { fixture(function(f) {
    var make = function(url) { var runner = f.runner({ ingestsource: url, ingesttype: 'url', ingestsection: 'web' }); runner._readSource = function() { return '# URL\n\n' + url }; return runner.run() }
    assert(make('https://example.invalid/a').ok, true, 'first individual URL'); var r = make('https://example.invalid/b'); assert(r.ok, true, stringify(r)); assert(Object.keys(f.state().sources).length, 2, 'other URL origin preserved')
  }) }
  exports.testLegacyEditsWithoutSignaturePreserved = function() { fixture(function(f) {
    f.initial(); var s = f.state(), old = {}, root = String(new java.io.File(f.src).getCanonicalPath())
    Object.keys(s.sources).forEach(function(k) { var v = s.sources[k]; old[sha1('markdown|' + root + '|' + v.source)] = { source: v.source, sourceHash: v.sourceHash, page: v.page, chunks: v.chunks } })
    s.sources = old; f.save(s); io.writeFileString(f.wiki + '/docs/a.md', f.body('docs/a.md') + '\nMANUAL LEGACY EDIT')
    var r = f.run(); assert(r.ok, false, 'legacy provenance is not last-write proof'); assert(f.body('docs/a.md').indexOf('MANUAL LEGACY EDIT') >= 0, true, 'legacy edit preserved')
    io.rm(f.wiki + '/docs/a.md'); r = f.run(); assert(r.ok, true, stringify(r)); assert(f.body('docs/a.md').indexOf('FIRST') >= 0, true, 'reviewed missing legacy destination rebuilt completely')
  }) }
  exports.testConcurrentChangesDuringApplication = function() { fixture(function(f) {
    f.initial(); f.write('a.md', '# A\n\nNew'); var runner = f.runner(), apply = runner._applyJournal
    runner._applyJournal = function(wm, journal, path, result) {
      var write = wm.write
      wm.write = function() {
        var written = write.apply(this, arguments), state = f.state()
        state.telemetry.concurrent = true
        f.save(state)
        return written
      }
      try { return apply.call(this, wm, journal, path, result) } finally { wm.write = write }
    }
    var r = runner.run(); assert(r.ok, false, 'commit refuses concurrent manifest change'); assert(f.state().telemetry.concurrent, true, 'concurrent namespace update retained'); assert(r.error.indexOf('concurrently during application') >= 0, true, 'explicit recovery review needed')
  }) }
  exports.testPreparedRecoveryWithIncompleteOrigin = function() { fixture(function(f) {
    f.initial(); io.rm(f.src + '/b.md'); var runner = f.runner({ ingestprune: true }); runner._applyJournal = function() { throw new Error('fault: interruption before pages') }
    assert(runner.run().ok, false, 'prepared journal left for recovery')
    runner = f.runner({ ingestprune: true }); var discover = runner._discover; runner._discover = function(r) { var v = discover.call(this, r); v.complete = false; return v }
    var r = runner.run(); assert(r.ok, false, 'incomplete recovery inventory blocked'); assert(io.fileExists(f.wiki + '/docs/b.md'), true, 'recovery never deletes on inaccessible inventory')
  }) }
  // Office recovery must read durable page payloads even after staging and source disappear.
  exports.testOfficePartRecovery = function() { fixture(function(f) {
    var source = f.src + "/sample.xlsx"
    java.nio.file.Files.copy(new java.io.File("tests/fixtures/documents/sample.xlsx").toPath(), new java.io.File(source).toPath())
    var options = { officeparts: "always" }, runner = f.runner(options)
    runner._applyJournal = function() { throw new Error("interrupted before applying Office pages") }
    assert(runner.run().ok, false, "Office journal remains prepared")
    var journal = io.readFileJSON(f.wiki + "/.mini-a-wiki-ingest/journal.json")
    assert(journal.operations.length > 1, true, "Office page and index prepared")
    assert(journal.operations.every(function(op) { return isString(op.bodyRef) && isUnDef(op.body) }), true, "Journal contains bounded payload references")
    io.rm(f.src)
    var recovered = f.run(options)
    assert(recovered.ok, true, "Office recovery completes without source: " + stringify(recovered.error))
    var state = f.state(), refs = Object.keys(state.chunks).map(function(id) { return state.chunks[id] })
    assert(refs.length > 0 && refs.every(function(chunk) { return isString(chunk.textRef) && isUnDef(chunk.text) }), true, "Source evidence is disk-backed")
    assert(io.fileExists(f.wiki + "/docs/sample.md"), true, "Office document index recovered")
  }) }
  // Office parser failures reach users as fixed messages keyed by Tika.extractParts error codes.
  exports.testOfficeParserErrorCodes = function() {
    loadLib(__miniAPath("js/wiki/mini-a-office-parts.js"))
    var coded = function(code, message) {
      var error = new Error(message)
      error.code = code
      return error
    }
    assert(__miniAOfficeParserError(coded("limit", "x")), "Office staging limit exceeded", "Limit code mapped")
    assert(__miniAOfficeParserError(coded("encrypted", "x")), "Office document is encrypted", "Encrypted code mapped")
    assert(__miniAOfficeParserError(coded("failed", "Parser exited with status 1")), "Cannot extract Office document (Parser exited with status 1)", "Unknown failures keep the Tika summary")
    assert(__miniAOfficeParserError(new Error("boom")), "Cannot extract Office document (boom)", "Uncoded errors handled")
  }

  exports.testDurableRecoveryBoundaries = function() {
    ['prepared', 'pages-applied', 'finalization-pending', 'finalized', 'verified', 'exported'].forEach(function(boundary) { fixture(function(f) {
      f.write('a.md', '# A\n\ncheckpointneedle')
      var options = { ingestmode: 'distill', wikiretrievalv2: true, wikiretrievalconfig: { bundlePath: f.wiki + '/serving.zip' } }
      var runner = f.runner(options), atomic = runner._atomicJson, injected = false
      runner._atomicJson = function(path, value) {
        atomic.call(this, path, value)
        var c = value.checkpoints || {}
        var at = boundary === 'finalized' ? c.finalized && !c.serving : boundary === 'verified' ? c.serving && !c.export : boundary === 'exported' ? c.export : value.phase === boundary
        if (!injected && /\/journal\.json$/.test(path) && at) { injected = true; throw new Error('injected crash at ' + boundary) }
      }
      var first = runner.run()
      assert(injected, true, 'injected ' + boundary)
      assert(first.ok, false, 'interruption is reported at ' + boundary)
      assert(f.prompts.length, 1, 'one durable transformation before ' + boundary)
      var second = f.run(options)
      assert(second.ok, true, 'fresh runner resumes ' + boundary + ': ' + stringify(second))
      assert(second.verification.current_only, true, 'current generation is proved at ' + boundary)
      assert(second.progress.bundle_exported, true, 'export completed at ' + boundary)
      assert(f.prompts.length, 1, 'resume does not repeat model calls at ' + boundary)
      assert(f.runner(options).manageRecovery('list').recoveries.length, 0, 'journal cleared at ' + boundary)
      assert(f.run(options).status, 'noop', 'repeat is idempotent at ' + boundary)
    }) })
  }
  exports.testRecoveryBeforeUnavailableSource = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nmissingoriginneedle')
    var runner = f.runner(), apply = runner._applyJournal
    runner._applyJournal = function() { throw new Error('injected before application') }
    assert(runner.run().ok, false, 'journal prepared')
    io.rm(f.src)
    var resumed = f.run()
    assert(resumed.ok, true, stringify(resumed))
    assert(resumed.recovery_only, true, 'unavailable source does not prevent recovery')
    assert(resumed.sync_complete, false, 'recovery alone does not claim fresh source synchronization')
    assert(resumed.verification.current_only, true, 'new publication verified')
    assert(f.body('docs/a.md').indexOf('missingoriginneedle') >= 0, true, 'stored page recovered')
  }) }
  exports.testTransformationCheckpointReuse = function() { fixture(function(f) {
    f.write('a.md', '# A\n\ntransformneedle')
    var runner = f.runner({ ingestmode: 'distill' }), atomic = runner._atomicJson
    runner._atomicJson = function(path, value) { if (/\/journal\.json$/.test(path)) throw new Error('injected journal failure'); return atomic.call(this, path, value) }
    assert(runner.run().ok, false, 'transformation completes before journal failure')
    assert(f.prompts.length, 1, 'model called once')
    var resumed = f.run({ ingestmode: 'distill' })
    assert(resumed.ok, true, stringify(resumed))
    assert(resumed.llm_calls, 0, 'exact cached transformation reused')
    assert(f.prompts.length, 1, 'no repeated model call')
    f.write('a.md', '# A\n\nchangedtransformneedle')
    assert(f.run({ ingestmode: 'distill' }).llm_calls, 1, 'changed source invalidates reuse')
  }) }
  exports.testParallelFailureDoesNotRepeatCompletedItems = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nFirst'); f.write('b.md', '# B\n\nSecond')
    var parallel = parallel4Array
    try {
      parallel4Array = function(batch, fn) { fn(batch[0]); throw new Error('injected scheduling failure') }
      var result = f.run({ ingestmode: 'distill', ingestconcurrency: 2 })
      assert(result.ok, true, stringify(result))
      assert(f.prompts.length, 2, 'each source transformed exactly once after batch failure')
      assert(result.llm_calls, 2, 'calls report excludes serial duplicates')
    } finally { parallel4Array = parallel }
  })
    fixture(function(f) {
      f.write('a.md', '# A\n\nFirst'); f.write('b.md', '# B\n\nSecond')
      var parallel = parallel4Array, runner = f.runner({ ingestmode: 'distill', ingestconcurrency: 2 })
      var distill = runner._distill, entered = new java.util.concurrent.CountDownLatch(1), calls = new java.util.concurrent.atomic.AtomicInteger(0), worker
      runner._distill = function() { calls.incrementAndGet(); entered.countDown(); java.lang.Thread.sleep(100); return distill.apply(this, arguments) }
      try {
        parallel4Array = function(batch, fn) {
          worker = new java.lang.Thread(function() { fn(batch[0]) }); worker.start()
          assert(entered.await(5, java.util.concurrent.TimeUnit.SECONDS), true, 'parallel item is in flight')
          throw new Error('injected scheduler failure with active worker')
        }
        var result = runner.run()
        assert(result.ok, true, stringify(result))
        assert(Number(calls.get()), 2, 'serial fallback waits for in-flight item instead of repeating it')
        assert(result.llm_calls, 2, 'in-flight calls counted once')
      } finally { parallel4Array = parallel; if (worker) worker.join(5000) }
    })
  }
  exports.testCorruptRecoveryListingPreservesValidEntries = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nOriginal')
    var runner = f.runner(); runner._applyJournal = function() { throw new Error('prepared') }; runner.run()
    io.mkdir(f.wiki + '/.mini-a-wiki-ingest/journals')
    var broken = f.wiki + '/.mini-a-wiki-ingest/journals/broken.json'
    io.writeFileString(broken, 'not json')
    var listing = f.runner().manageRecovery('list')
    assert(listing.ok, false, 'unknown scope blocks recovery')
    assert(listing.recoveries.length, 2, 'valid journal remains discoverable')
    assert(listing.recoveries.filter(function(e) { return e.invalid }).length, 1, 'corrupt entry identified individually')
    var result = f.run()
    assert(result.diagnostic.code, 'ingest-journal-corrupt', 'stable diagnosis')
    assert(io.readFileString(broken), 'not json', 'corrupt authority preserved')
    assert(io.fileExists(f.wiki + '/docs/a.md'), false, 'no partial replay behind unknown scope')
  }) }
  exports.testServingFailureDetails = function() { fixture(function(f) {
    f.write('a.md', '# A\nContent')
    var runner = f.runner({ wikiretrievalv2: true })
    var details = { target: 'missing.md', path: 'docs/a.md', differing_fields: ['stamp'], expected: 'old', actual: 'new' }
    runner._servingProof = function() { return { ok: false, error: 'invalid-backlink-postings', code: 'invalid-backlink-postings', details: details } }
    var result = runner.run()
    assert(result.error, 'serving-verification-failed: invalid-backlink-postings', 'stable ingestion error')
    assert(result.verification.details.target, 'missing.md', 'initial ingest exposes diagnostic')
    assert(result.progress.local_serving_verified, false, 'diagnostics never bypass verification')
    var pending = runner.manageRecovery('list').recoveries
    assert(pending.length, 1, 'failed verification preserves journal')
    result = runner.manageRecovery('resume', pending[0].id)
    assert(result.verification.details.actual, 'new', 'explicit resume preserves diagnostic')
    assert(result.status, 'blocked', 'resume remains blocked on failed proof')
  }) }
  exports.testServingProofRejectsFallbackAndStaleRecords = function() { fixture(function(f) {
    assert(f.initial().ok, true, 'initial ingest')
    var wm = new MiniAWikiManager({ root: f.wiki, access: 'rw', wikiretrievalv2: true }, function() {})
    try {
      assert(wm.reindex().ok, true, 'create healthy identical predecessor')
      var engine = wm._retrievalV2, current = engine.root + '/current.json'
      io.writeFileString(current, '{broken')
      assert(wm.verifyServing().code, 'invalid-generation-pointer', 'strict proof rejects fallback')
      var pin = engine.acquire()
      try { assert(pin.recoveredPointer, true, 'ordinary reader can serve predecessor') } finally { engine.release(pin) }
      assert(wm.recoverServing().ok, true, 'authoritative rebuild repairs malformed activation')
      io.rm(current)
      pin = engine.acquire()
      try { assert(pin.recoveredPointer, true, 'missing current still permits predecessor') } finally { engine.release(pin) }
      assert(wm.verifyServing().ok, false, 'missing current cannot satisfy maintenance')
      assert(wm.recoverServing().ok, true, 'missing current rebuilt')
      io.writeFileString(f.wiki + '/extra.md', '# Unexpected\nnew source')
      assert(wm.verifyServing().code, 'source-catalogue-count-mismatch', 'complete source inventory detects missing indexed page')
      assert(wm.recoverServing().ok, true, 'trusted sources repair stale catalogue')
      io.rm(f.wiki + '/extra.md')
      assert(wm.verifyServing().ok, false, 'unexpected stale live record detected')
      assert(wm.recoverServing().ok, true, 'restore fixture before unsupported schema test')
      var pointer = io.readFileJSON(current), manifestPath = engine.root + '/' + pointer.generation + '/manifest.json'
      var manifest = io.readFileJSON(manifestPath); manifest.schema = 99; manifest.merkle = MiniAWikiRetrievalV2.manifestMerkle(manifest)
      io.writeFileString(manifestPath, stringify(manifest, __, ''))
      pointer.checksum = MiniAWikiRetrievalV2.digest(manifestPath); io.writeFileString(current, stringify(pointer))
      var before = io.readFileString(current)
      assert(wm.verifyServing().code, 'unsupported-serving-schema', 'future checksummed schema is not corruption')
      assert(wm.recoverServing().ok, false, 'future schema requires migration')
      assert(io.readFileString(current), before, 'automatic repair never downgrades future contract')
    } finally { wm.close() }
  }) }
  exports.testExportPreflightPreservesAcceptedBundle = function() { fixture(function(f) {
    assert(f.initial().ok, true, 'initial ingest')
    var wm = new MiniAWikiManager({ root: f.wiki, access: 'rw', wikiretrievalv2: true }, function() {})
    try {
      var engine = wm._retrievalV2, destination = f.wiki + '/bundle.zip'
      assert(engine.exportBundle(destination).ok, true, 'accepted export')
      var digest = MiniAWikiRetrievalV2.digest(destination), verify = engine._verifyBundleFile
      engine._verifyBundleFile = function(path, expected) {
        var accepted = verify.call(this, path, expected)
        assert(accepted.ok, true, 'staged export has matching checksums')
        var zip = new java.util.zip.ZipFile(path), entries = zip.entries(), bytes = 0
        try { while (entries.hasMoreElements()) bytes += Number(entries.nextElement().getSize()) } finally { zip.close() }
        var budget = this.config.maxArtifactBytes
        try { this.config.maxArtifactBytes = bytes - 1; return verify.call(this, path, expected) } finally { this.config.maxArtifactBytes = budget }
      }
      var failed = engine.exportBundle(destination)
      assert(failed.code, 'bundle-artifact-budget', 'expanded byte budget preflight fails')
      assert(failed.expandedBytes > failed.limits.maxArtifactBytes, true, 'required and configured bytes reported')
      assert(MiniAWikiRetrievalV2.digest(destination), digest, 'last accepted bundle untouched')
    } finally { wm.close() }
  }) }
  exports.testUnchangedIngestRepairsServingAndPreservesExport = function() { fixture(function(f) {
    var options = { wikiretrievalv2: true, wikiretrievalconfig: { bundlePath: f.wiki + '/bundle.zip' } }
    f.write('a.md', '# A\n\nunchangedrepairneedle')
    assert(f.run(options).ok, true, 'initial publication')
    var current = f.wiki + '/.mini-a-wiki-serving/current.json', healthyPointer = io.readFileString(current)
    var bundle = f.wiki + '/bundle.zip', stamp = String(java.nio.file.Files.getLastModifiedTime(new java.io.File(bundle).toPath()))
    var healthy = f.run(options)
    assert(healthy.status, 'noop', 'unchanged source and healthy publication remain noop')
    assert(io.readFileString(current), healthyPointer, 'healthy publication not rebuilt')
    assert(String(java.nio.file.Files.getLastModifiedTime(new java.io.File(bundle).toPath())), stamp, 'accepted export not rewritten')
    io.writeFileString(current, '{broken')
    var repaired = f.run(options)
    assert(repaired.ok, true, stringify(repaired))
    assert(repaired.serving_recovered, true, 'unchanged sources still repair serving corruption')
    assert(repaired.written.length, 0, 'source pages not rewritten')
    assert(repaired.progress.bundle_exported, true, 'repaired generation exported')
    assert(repaired.verification.current_only, true, 'exact active publication verified')
  }) }
  exports.testJournalIntegrityBlocksPayloadCorruption = function() { fixture(function(f) {
    f.write('a.md', '# A\n\nOriginal')
    var runner = f.runner(); runner._applyJournal = function() { throw new Error('prepared') }; runner.run()
    var path = f.wiki + '/.mini-a-wiki-ingest/journal.json', journal = io.readFileJSON(path)
    journal.operations[0].body = '# Corrupted replacement'
    io.writeFileString(path, stringify(journal))
    var result = f.run()
    assert(result.diagnostic.code, 'ingest-journal-corrupt', 'new journal integrity failure classified')
    assert(io.fileExists(f.wiki + '/docs/a.md'), false, 'corrupt payload never applied')
    // Version-2 journals still receive payload validation before any page writes.
    journal.version = 2; delete journal.integrity
    io.writeFileString(path, stringify(journal))
    result = f.runner().manageRecovery('resume', f.runner().manageRecovery('list').recoveries[0].id)
    assert(result.ok, false, 'legacy corrupted replacement rejected')
    assert(io.fileExists(f.wiki + '/docs/a.md'), false, 'legacy corruption preserves destination')
  }) }
  exports.testExportRepairsCorruptPredecessor = function() { fixture(function(f) {
    assert(f.initial().ok, true, 'initial serving')
    assert(f.run({ ingestmode: 'distill' }).ok, true, 'establish distillation fingerprint')
    f.write('a.md', '# A\n\nnewexportneedle')
    var runner = f.runner({ ingestmode: 'distill', wikiretrievalconfig: { bundlePath: f.wiki + '/bundle.zip' } })
    var original = runner._exportCompletedServing, injected = false
    runner._exportCompletedServing = function(wm, result) {
      if (!injected) { injected = true; io.writeFileString(wm._retrievalV2.root + '/previous.json', '{broken') }
      return original.call(this, wm, result)
    }
    var result = runner.run()
    assert(result.ok, true, stringify(result))
    assert(result.verification.predecessor_rebuilt, true, 'one fresh base repairs fallback before export')
    assert(result.progress.bundle_exported, true, 'validated replacement exported')
    assert(result.llm_calls, 1, 'fallback repair does not repeat distillation')
    assert(result.written.length, 1, 'fallback repair does not replay page writes')
  }) }
})()
