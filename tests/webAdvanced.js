// OpenAF integration checks for the real shared runtime, disk journal and async adapter.
// Run: oaf -f tests/webAdvanced.js (no model requests).
load('js/session/mini-a-session.js')
load('js/web/mini-a-web-attachments.js')
load('js/web/mini-a-advanced.js')
var testRoot = String(io.createTempFile('mini-a-advanced-tests-', '.dir'))
io.rm(testRoot); io.mkdir(testRoot)
testRoot = String(new java.io.File(testRoot).getCanonicalPath())
var originalHome = __gHDir
__gHDir = function() { return testRoot }
function check(value, message) { if (!value) throw new Error(message) }
var jobs = []
global.__busy = {}; global.__runTokens = {}; global.__conversations = {}; global.__lastActivity = {}
global._mini_a_web_isValidUuid = function(id) { return /^[a-z0-9-]+$/.test(id) }
global._mini_a_web_reserve = function(id) { if (global.__busy[id]) return __; global.__busy[id] = true; return global.__runTokens[id] = genUUID() }
global._mini_a_web_release = function(id, token) { if (global.__runTokens[id] === token) { delete global.__busy[id]; delete global.__runTokens[id] } }
global._mini_a_web_dispose = function(id) { delete global.__conversations[id] }
var webYaml = io.readFileString('mini-a-web.yaml')
global.__sessionLock = new java.util.concurrent.locks.ReentrantLock()
eval(webYaml.substring(webYaml.indexOf('    global._mini_a_web_transcript ='), webYaml.indexOf('    global._mini_a_web_outcome =')).replace(/^    /gm, ''))
var submitted=[]
var MiniAWebPrompt = function(req) { submitted.push(jsonParse(req.files.postData)) }
try {
  var commandsDir = testRoot + '/.openaf-mini-a/commands'
  io.mkdir(commandsDir)
  io.writeFileString(commandsDir + '/git-impact.md', '---\nname: git-impact\ndescription: Fixture command\n---\nReview the complete changes for {{arg1}}.')
  var advanced = new MiniAAdvanced({homedir:testRoot, webadvancedpath: testRoot, usehistory: false, fileallow: [testRoot], youare: 'Inherited persona', model: '(type: openai, model: fixture, key: TOP-SECRET)' })
  advanced.schedule = function(fn) { jobs.push(fn); return { catch: function() {} } }
  advanced.submitPrompt = function(req) { submitted.push(jsonParse(req.files.postData)) }
  var first=advanced.get('first'), second=advanced.get('second')
  check(first.runtime.options().conversation === testRoot + '/.openaf-mini-a/history/c-first.json', 'Advanced conversations use the console history directory: ' + first.runtime.options().conversation + ' expected ' + testRoot)
  check(advanced.request({uuid:'first',action:'stats'}).metrics === null, 'stats before first goal')
  var originalAgent = first.runtime.agent, originalMetrics = first.runtime.metrics
  first.runtime.agent = function() { return { getMetrics: function() { return { goals: { achieved: 2 }, advisor: { trace: ['private'] }, memory: { enabled: true, sections: [{name: 'notes', count: 2}] }, invalid: NaN } } } }
  first.runtime.metrics = function() { return first.runtime.agent().getMetrics() }
  var chartStats = advanced.request({uuid:'first',action:'stats'})
  check(chartStats.metrics.goals.achieved === 2, 'structured chart metrics')
  check(chartStats.details.memory.sections[0].name === 'notes' && chartStats.details.memory.enabled === true, 'structured statistics retain arrays and booleans')
  check(stringify(chartStats).indexOf('private') < 0, 'chart metrics omit text and traces')
  check(!global.__busy.first && jobs.length === 0, 'statistics read does not schedule a command')
  first.runtime.agent = originalAgent
  first.runtime.metrics = originalMetrics
  var previewId = "12345678-1234-1234-1234-123456789abc"
  var previewFile = testRoot + '/.openaf-mini-a/history/c-' + previewId + '.json'
  io.writeFileJSON(testRoot + '/' + previewId + '.json', { options: { goalprefix: 'PRIVATE PREFIX\n' } })
  io.writeFileJSON(previewFile, { c: [{ role: 'system', content: 'PRIVATE SYSTEM' }, { role: 'user', content: 'PRIVATE PREFIX\nPreview test topic' }, { role: 'assistant', content: 'Answer token=TOP-SECRET' }] })
  var preview = advanced.request({uuid:'first',action:'session-preview',session:previewId})
  check(preview.title === 'Preview test topic' && preview.messages.length === 2, 'preview title and role filtering')
  check(stringify(preview).indexOf('PRIVATE') < 0 && stringify(preview).indexOf('TOP-SECRET') < 0, 'preview strips prefix and redacts secrets')
  check(!advanced.sessions[previewId] && jobs.length === 0, 'preview does not restore target or schedule work')
  var listed = advanced.request({uuid:'first',action:'sessions',query:'Preview test',limit:50})
  check(listed.sessions.length === 1 && listed.sessions[0].title === 'Preview test topic', 'server history search finds content-derived title')
  var invalidPreview = false
  try { advanced.request({uuid:'first',action:'session-preview',session:'../../presets'}) } catch(e) { invalidPreview = true }
  check(invalidPreview, 'preview rejects path traversal')
  io.writeFileString(previewFile, 'invalid json')
  check(advanced.request({uuid:'first',action:'session-preview',session:previewId}).unavailable, 'corrupt archives degrade to unavailable preview')
  io.rm(previewFile); io.rm(testRoot + '/' + previewId + '.json')
  var snap=advanced.snapshot(first,0)
  check(snap.commands.indexOf('absorb')>=0,'broad command registry')
  var settingByName = {}
  snap.settings.forEach(function(setting) { settingByName[setting.name] = setting })
  check(settingByName.model.dataEditor === 'map', 'model editor metadata reaches browser')
  check(settingByName.wikimounts.dataEditor === 'array', 'array editor metadata reaches browser')
  check(isUnDef(settingByName.absorboutput.dataEditor) && isUnDef(settingByName.policyfile.dataEditor), 'path-only settings do not offer data editors')
  check(stringify(snap).indexOf('TOP-SECRET')<0,'model credentials redacted')
  check(settingByName.youare.inheritedValue === 'Inherited persona', 'workspace receives inherited server value')
  var literalKnowledge = '  "Quoted context"\n\n  Keep indentation.  \n'
  var literalRules = '[ "Keep  spaces", "Second rule" ]'
  advanced.request({uuid:'first',action:'settings',values:{knowledge:literalKnowledge,rules:literalRules,youare:'"""'},requestId:'prompt-text'});jobs.shift()()
  check(first.runtime.options().knowledge === literalKnowledge && first.runtime.options().youare === '"""', 'structured settings preserve literal quotes and multiline whitespace')
  var promptSnap = advanced.snapshot(first,0)
  check(promptSnap.settings.filter(function(s) { return s.name === 'rules' })[0].value === literalRules, 'structured rules retain exact source text in snapshots')
  check(second.runtime.options().knowledge !== literalKnowledge, 'prompt settings remain session-local')
  advanced.request({uuid:'first',action:'preset',op:'save',name:'PromptText',requestId:'prompt-save'});jobs.shift()()
  check(advanced.presets.presets.PromptText.knowledge === literalKnowledge && advanced.presets.presets.PromptText.rules === literalRules, 'presets preserve exact prompt source')
  var browserPreset = advanced.request({uuid:'first',action:'preset-export'}).values
  check(browserPreset.goalprefix === null && browserPreset.useshell === null, 'export includes unset options')
  check(stringify(browserPreset).indexOf('TOP-SECRET') < 0 && isUnDef(browserPreset.webadvancedpath), 'browser export omits credentials and server paths')
  advanced.request({uuid:'second',action:'settings',values:{goalprefix:'remove me',knowledge:'replace me'},requestId:'preset-modify'});jobs.shift()()
  advanced.request({uuid:'second',action:'preset',op:'apply',name:'Browser',values:browserPreset,requestId:'browser-apply'});jobs.shift()()
  check(second.runtime.options().knowledge === literalKnowledge && second.runtime.options().rules === literalRules, 'browser preset apply preserves literal prompt text')
  check(isUnDef(second.runtime.options().goalprefix), 'browser preset clears fields unset at save time')
  check(!Object.prototype.hasOwnProperty.call(advanced.presets.presets,'Browser'), 'browser apply does not write server preset library')
  check(!advanced.events(second,0,100).some(function(e) { return e.runId === 'browser-apply' && e.type === 'error' }), 'unset booleans do not cause parsing errors')
  check(second.runtime.options().model.indexOf('TOP-SECRET') >= 0, 'preset apply retains current model credentials')
  check(io.readFileJSON(second.file).options.goalprefix === null, 'unset markers persist across reloads')
  advanced.request({uuid:'second',action:'preset',op:'save',name:'Unset',requestId:'unset-save'});jobs.shift()()
  check(io.readFileJSON(advanced.presetPath).presets.Unset.goalprefix === null, 'saved preset retains unset markers on disk')
  advanced.presets.defaultPreset = 'Unset'
  check(isUnDef(advanced.get('unset-default').runtime.options().goalprefix), 'default presets resolve unset markers before runtime parsing')
  delete advanced.presets.defaultPreset


  advanced.request({uuid:'first',action:'settings',values:{},reset:['youare','knowledge','rules'],requestId:'prompt-reset'});jobs.shift()()
  check(first.runtime.options().youare === 'Inherited persona' && isUnDef(first.runtime.options().knowledge), 'reset restores inherited values including unset fields')
  check(!advanced.events(first,0,100).some(function(e) { return e.runId === 'prompt-reset' && e.type === 'command-result' }), 'reset does not emit an empty set command')
  check(!Object.prototype.hasOwnProperty.call(first.overrides,'youare'), 'reset removes the persisted override')
  advanced.presets.presets.PromptDefaults = {youare:'Default preset persona'}
  advanced.presets.defaultPreset = 'PromptDefaults'
  advanced.request({uuid:'first',action:'settings',values:{},reset:['youare'],requestId:'prompt-preset-reset'});jobs.shift()()
  check(first.runtime.options().youare === 'Default preset persona', 'reset respects the current default preset')
  delete advanced.presets.defaultPreset;delete advanced.presets.presets.PromptDefaults
  advanced.request({uuid:'first',action:'settings',values:{youare:'Must not apply'},reset:['onport'],requestId:'prompt-invalid-reset'});jobs.shift()()
  check(first.runtime.options().youare === 'Default preset persona', 'invalid reset is rejected before applying any values')
  advanced.request({uuid:'first',action:'settings',values:{},reset:['youare'],requestId:'prompt-restore-base'});jobs.shift()()
  var promptRecovered = new MiniAAdvanced(advanced.args).get('first')
  check(promptRecovered.runtime.options().youare === 'Inherited persona' && isUnDef(promptRecovered.runtime.options().knowledge), 'reset survives reloading persisted session settings')
  promptRecovered.runtime.dispose()
  jobs = []
  var change={uuid:'first',action:'command',command:'/set useshell true',requestId:'change-1'}
  var received = advanced.request(change); check(jobs.length===1,'command scheduled: jobs=' + jobs.length + ' receipt=' + stringify(received))
  advanced.request(change); check(jobs.length===1,'duplicate request not rescheduled')
  check(advanced.request({uuid:'first',action:'command',command:'/help',requestId:'busy-1'}).busy,'overlap rejected')
  jobs.shift()()
  check(first.runtime.options().useshell===true,'shared setting applied')
  check(second.runtime.options().useshell!==true,'settings isolated')
  check(!global.__busy.first,'reservation released')
  advanced.request({uuid:'first',action:'settings',values:{fileallow:'["/"]'},requestId:'blocked-files'}); jobs.shift()()
  check(first.runtime.options().fileallow[0] === testRoot, 'browser cannot widen fileallow')
  check(advanced.mergeOptions(advanced.args,{fileallow:null}).fileallow[0] === testRoot, 'restored options cannot remove fileallow')

  advanced.request({uuid:'first',action:'command',command:'/set onport 1234',requestId:'blocked-1'});jobs.shift()()
  check(advanced.events(first,0,100).some(function(e){return e.type==='error'}),'server options rejected')
  advanced.request({uuid:'first',action:'preset',op:'save',name:'Personal',requestId:'preset-1'});jobs.shift()()
  check(io.readFileString(advanced.presetPath).indexOf('TOP-SECRET')<0,'presets omit secrets')
  advanced.request({uuid:'first',action:'command',command:'Hello',requestId:'goal-1'});jobs.shift()()
  check(submitted.length===1 && submitted[0].prompt==='Hello','goals use shared prompt route')
  advanced.request({uuid:'first',action:'command',command:'/git-impact main',requestId:'custom-goal'});jobs.shift()()
  check(submitted[1].prompt.trim() === 'Review the complete changes for main.', 'custom command still submits its expanded prompt and arguments')
  check(submitted[1].displayPrompt === '/git-impact', 'custom command submits only its name for display')
  advanced.request({uuid:'first',action:'command',command:'Follow up',requestId:'plain-goal'});jobs.shift()()
  check(submitted[2].prompt === 'Follow up' && isUnDef(submitted[2].displayPrompt), 'ordinary prompts do not inherit command labels')
  global.__useattach = true
  var binary = [{name: 'report.pdf', base64: 'JVBERi0='}]
  advanced.request({uuid:'first',action:'command',command:'Read the report',attachments:binary,requestId:'binary-goal'});jobs.shift()()
  check(submitted[3].attachments[0].base64 === binary[0].base64, 'Advanced forwards separate attachments')
  check(stringify(advanced.events(first,0,1000)).indexOf(binary[0].base64) < 0, 'Advanced journal omits binary data')
  advanced.request({uuid:'first',action:'command',command:'Read the report',attachments:binary,requestId:'binary-goal'})
  check(jobs.length === 0, 'Accepted request retry does not process attachments twice')
  var rejected = false
  try { advanced.request({uuid:'first',action:'command',command:'/stats',attachments:binary,requestId:'binary-slash'}) } catch(e) { rejected = /ordinary goal/.test(String(e)) }
  check(rejected && jobs.length === 0 && !global.__busy.first, 'Slash attachment rejected before scheduling')
  rejected = false
  try { advanced.request({uuid:'first',action:'command',command:'$missing',attachments:binary,requestId:'binary-skill'}) } catch(e) { rejected = /ordinary goal/.test(String(e)) }
  check(rejected && jobs.length === 0, 'Skill command attachment rejected before scheduling')
  var recovered=new MiniAAdvanced({homedir:testRoot,webadvancedpath:testRoot,usehistory:false}).get('first')
  check(recovered.runtime.options().useshell===true,'settings recovered')
  check(recovered.sequence===first.sequence,'journal recovered')
  var events=advanced.events(first,1,2)
  check(events.length===2 && events[0].sequence===2,'cursor pagination')
  advanced.emit(first,'output','Unicode café 漢字')
  check(advanced.events(first,first.sequence-1,1)[0].value==='Unicode café 漢字','UTF-8 journal')
  check(advanced.safe(42,'absorbmaxtokens')===42,'token budgets remain visible')
  check(advanced.safe({parameter:'secpass',value:'private'}).value==='[redacted]','setting table credentials redacted')
  check(advanced.safe('/set model {"type":"openai","key":"JSON-CREDENTIAL"}').indexOf('JSON-CREDENTIAL') < 0, 'quoted JSON credentials in command text are redacted')
  check(advanced.safe("/set model (type: openai, 'key': 'SLON-CREDENTIAL')").indexOf('SLON-CREDENTIAL') < 0, 'quoted SLON credentials in command text are redacted')
  check(advanced.safe('/set model ' + stringify({key:'Escaped-"-CREDENTIAL'}, __, '')).indexOf('CREDENTIAL') < 0, 'escaped quotes cannot leave credential suffixes in command text')
  advanced.request({uuid:'first',action:'settings',values:{model:'{"type":"openai","model":"changed","key":"[redacted]"}'},requestId:'masked-1'});jobs.shift()()
  var model=af.fromJSSLON(first.runtime.options().model)
  check(model.model==='changed' && model.key==='TOP-SECRET','masked editing preserves credentials')
  advanced.emit(first,'output',new Array(12002).join('x'))
  check(advanced.events(first,first.sequence-1,1)[0].truncated===true,'large events summarized')
  check(advanced.request({uuid:'first',action:'event',sequence:first.sequence}).value.length===12001,'large payload fetched on demand')
  first.pending={id:'choice-1',type:'choice',choices:['No','Yes']}
  advanced.request({uuid:'first',action:'reply',id:'choice-1',answer:1})
  check(first.pending===null,'pending interaction answered')
  first.pending={id:'choice-2',type:'choice',choices:['No','Yes']}
  advanced.request({uuid:'first',action:'stop'})
  check(first.cancelled && first.pending===null,'stop unblocks pending interaction')
  var sink=first.runtime.beginTrace('fixture')
  sink('tool_call',{name:'fixture',model:'lc',arguments:{text:'hello'}})
  var traces=first.runtime.tracePage(0,100,'calls')
  check(traces.events.length===1,'shared trace classification')
  check(traces.events[0].model==='lc','shared trace index carries the originating model')
  check(first.runtime.tracePage(0,100,'all',1).payload.name==='fixture','trace details')
  var traceJournalSequence = first.sequence
  var longTraceText = new Array(15002).join('x') + '<script>café 漢字</script>'
  sink('tool_result',{nested:{items:[{text:longTraceText}]}})
  sink('event',{event:'warn',message:'fixture warning'})
  sink('llm_prompt',{label:'SYSTEM_INSTRUCTION',content:'system fixture'})
  var tracePage = advanced.request({uuid:'first',action:'trace',after:0,category:'all'})
  check(tracePage.filters[1].label === 'MCP and tool calls' && tracePage.filters[8].label === 'Warnings and errors', 'console debug labels reach browser')
  check(tracePage.filters[1].category === 'calls', 'filter names survive API redaction')
  check(tracePage.events.map(function(e) { return e.sequence }).join(',') === '1,2,3,4', 'trace index is chronological')
  check(tracePage.events[1].summary === 'tool_result' && tracePage.events[2].summary === 'warn: fixture warning', 'compact fallback retains readable summaries')
  check(isUnDef(tracePage.events[1].payload) && isUnDef(tracePage.events[1].offset), 'trace pages contain only public index metadata')
  var traceDetail = advanced.request({uuid:'first',action:'trace',sequence:2})
  check(traceDetail.payload.nested.items[0].text === longTraceText, 'selected record retains complete nested long UTF-8 strings')
  check(first.runtime.tracePage(0,1,'all').hasMore && !first.runtime.tracePage(3,1,'all').hasMore, 'trace page continuation')
  check(first.runtime.tracePage(1,1,'all').events[0].sequence === 2, 'trace cursor continuation')
  check(first.runtime.tracePage(0,1,'problems').events[0].sequence === 3 && !first.runtime.tracePage(0,1,'problems').hasMore, 'filtered trace continuation')
  check(first.runtime.tracePage(0,100,'thinking').events.length === 0, 'empty trace category')
  check(Object.keys(advanced.request({uuid:'first',action:'trace',sequence:999})).length === 0, 'missing trace record')
  check(advanced.request({uuid:'second',action:'trace'}).total === 0, 'empty trace metadata')
  check(first.sequence === traceJournalSequence && jobs.length === 0, 'debug inspection emits no activity or commands')
  var confirmationAgent = new MiniA(), confirmationCount = 0
  confirmationAgent.setInteractionFn(function() {})
  confirmationAgent.setConfirmFn(function(label, choices) { confirmationCount++; check(choices[0] === 'Deny', 'confirmation defaults to refusal'); return 0 })
  var denied = confirmationAgent._runCommand({command:'echo fixture',checkall:true})
  check(confirmationCount === 1 && denied.output.indexOf('[blocked]') === 0, 'browser callback controls shell approval')
  confirmationAgent._shellBatch = true
  confirmationAgent._runCommand({command:'echo fixture',checkall:true})
  check(confirmationCount === 1, 'batch mode remains noninteractive and denies')
  // Restore two uses of the same number from the disk journal without sharing a lookup.
  var cited = advanced.get("cited")
  ;["first.md", "second.md"].forEach(function(page) {
    advanced.emit(cited, "answer", "Read [2]", {
      mode: "auto", turn: genUUID(), citations: [{ number: 2, cited: true, page: page, excerpt: "Saved " + page }]
    })
  })
  advanced.persist(cited, true)
  cited.runtime.dispose()
  delete global.__res.cited
  var replay = new MiniAAdvanced({ homedir: testRoot, webadvancedpath: testRoot, usehistory: false }).get("cited")
  check(global.__res.cited.length === 2, "Both cited answers restored")
  check(global.__res.cited[0].sources.citations[0].page === "first.md", "First reference restored")
  check(global.__res.cited[1].sources.citations[0].excerpt === "Saved second.md", "Second excerpt restored")
  replay.runtime.dispose()

  global.__res.first = [{event:'final',message:'old'}]
  advanced.request({uuid:'first',action:'command',command:'/clear',requestId:'clear-history'});jobs.shift()()
  check(global.__res.first.length === 0, 'clear updates the shared web transcript')
  delete global.__res.first
  var cleared = new MiniAAdvanced({homedir:testRoot,webadvancedpath:testRoot,usehistory:false}).get('first')
  check(global.__res.first.length === 0, 'cleared transcript remains cleared after reload')
  cleared.runtime.dispose()
  var originalSchedule = advanced.schedule
  advanced.schedule = function() { throw new Error('scheduler unavailable') }
  try { advanced.request({uuid:'second',action:'command',command:'/help',requestId:'retry-schedule'}) } catch(expected) {}
  check(!global.__busy.second && !second.receipts['retry-schedule'], 'scheduler failure releases reservation for retry')
  advanced.schedule = originalSchedule
  first.runtime.dispose();second.runtime.dispose();recovered.runtime.dispose()
  var statsState = advanced.get('statistics')
  statsState.runtime.sync({ getMetrics: function() { return { goals: { achieved: 1 }, per_tool_usage: {} } } })
  ;['/stats', '/stats detailed', '/stats tools', '/stats memory', '/stats wiki'].forEach(function(command) {
    statsState.runtime.execute(command)
    check(advanced.snapshot(statsState, 0).events.length > 0, command + ' output can be polled, including blank lines')
  })
  advanced.emit(statsState, 'output', __)
  advanced.emit(statsState, 'output', null)
  advanced.emit(statsState, 'output', 0)
  var emptyRecords = advanced.events(statsState, statsState.sequence - 3, 3)
  check(emptyRecords.length === 3 && emptyRecords[2].value === 0, 'missing and null payloads do not break journal pagination')
  var restoredStats = new MiniAAdvanced({homedir:testRoot,webadvancedpath:testRoot,usehistory:false}).get('statistics')
  check(advanced.snapshot(restoredStats, 0).events.length > 0, 'existing journals with blank outputs remain readable')
  statsState.runtime.dispose(); restoredStats.runtime.dispose()
  // Wiki commands should update Advanced statistics before a model goal runs.
  var statsWikiRoot = testRoot + "/stats-wiki"
  io.mkdir(statsWikiRoot)
  io.writeFileString(statsWikiRoot + "/guide.md", "# Guide\nquartzmarker")
  var statsWriter = new MiniAWikiManager({ root: statsWikiRoot, access: "rw", wikiretrievalv2: true, usegraph: true })
  try { check(statsWriter.reindex().ok, "publish the Advanced statistics fixture") }
  finally { statsWriter.close() }
  var wikiAdvanced = new MiniAAdvanced({ homedir: testRoot, webadvancedpath: testRoot, usehistory: false,
    fileallow: [testRoot], usewiki: true, wikiroot: statsWikiRoot, wikiaccess: "rw",
    wikiretrievalv2: true, usewikigraph: true, wikiontology: true })
  var wikiStatsState = wikiAdvanced.get("wiki-statistics")
  wikiStatsState.runtime.execute("/wiki search quartzmarker")
  wikiStatsState.runtime.execute("/wiki read missing.md")
  wikiStatsState.runtime.execute("/graph stats")
  wikiStatsState.runtime.execute("/wiki ontology")
  var wikiStats = wikiAdvanced.request({ uuid: "wiki-statistics", action: "stats" })
  check(wikiStats.metrics.wiki.ops_total === 3 && wikiStats.metrics.wiki.ops_errors === 1, "Advanced wiki counts before a goal " + stringify(wikiStats.metrics.wiki))
  check(wikiStats.metrics.wiki.index.passage_queries > 0, "Advanced exposes live Lucene counts")
  check(wikiStats.metrics.wiki.graph.ops_stats === 1, "Advanced exposes graph operations")
  check(wikiStats.metrics.wiki.ontology.ops_query === 1 && wikiStats.metrics.wiki.ontology.ops_errors === 0, "Advanced exposes ontology queries")
  check(wikiAdvanced.request({ uuid: "wiki-statistics-other", action: "stats" }).metrics === null, "another Advanced session has no wiki usage")
  wikiStatsState.runtime.attach(new MiniA())
  check(wikiAdvanced.request({ uuid: "wiki-statistics", action: "stats" }).metrics.wiki.ops_total === 3, "attaching a goal agent preserves command counters")
  wikiStatsState.runtime.dispose()
  wikiAdvanced.get("wiki-statistics-other").runtime.dispose()

  var historyDir = testRoot + '/.openaf-mini-a/history'
  var oldStamp = new Date(Date.now() - 120000)
  io.writeFileJSON(historyDir + '/c-expired.json', {c:[],updated_at:oldStamp,u:oldStamp})
  io.mkdir(historyDir + '/c-expired.json.historyvm')
  io.writeFileString(historyDir + '/c-expired.json.historyvm/fixture', 'old')
  io.writeFileJSON(testRoot + '/expired.json', {options:{}})
  io.writeFileString(testRoot + '/expired.ndjson', '')
  var retention = new MiniAAdvanced({homedir:testRoot,webadvancedpath:testRoot, historykeepperiod:1})
  var retained = retention.get('retained')
  check(!io.fileExists(historyDir + '/c-expired.json'), 'shared period retention prunes expired history')
  check(!io.fileExists(historyDir + '/c-expired.json.historyvm'), 'retention removes history VM sidecars')
  check(!io.fileExists(testRoot + '/expired.json') && !io.fileExists(testRoot + '/expired.ndjson'), 'retention removes matching Advanced metadata and journals')
  io.writeFileJSON(testRoot + '/c-legacy.json', {c:[],u:new Date()})
  var legacy = retention.get('legacy')
  check(legacy.runtime.options().conversation === testRoot + '/c-legacy.json', 'existing Advanced conversations remain readable')
  io.writeFileJSON(historyDir + '/c-protected.json', {c:[],updated_at:oldStamp,u:oldStamp})
  var protectedSession = retention.get('protected')
  global.__busy.protected = true
  retention.pruneHistory()
  check(io.fileExists(historyDir + '/c-protected.json'), 'busy conversations survive housekeeping')
  delete global.__busy.protected
  retention.pruneHistory()
  check(!io.fileExists(historyDir + '/c-protected.json'), 'idle expired conversation is pruned')
  check(!global.__busy.protected, 'housekeeping releases its session reservation')
  io.writeFileJSON(historyDir + '/c-count-old.json', {c:[],u:oldStamp,updated_at:oldStamp})
  io.writeFileJSON(historyDir + '/c-count-new.json', {c:[],u:new Date(),updated_at:new Date()})
  var countStore = new MiniAAdvanced({homedir:testRoot,webadvancedpath:testRoot,historykeepcount:1})
  var countSession = countStore.get('count-current')
  check(!io.fileExists(historyDir + '/c-count-old.json') && io.fileExists(historyDir + '/c-count-new.json'), 'shared count retention keeps newest conversations')
  countSession.runtime.sync({llm:{getGPT:function() { return {getConversation:function() { return [{role:'user',content:'saved fixture'}] }} }}})
  countSession.runtime.saveConversation()
  check(io.readFileJSON(countSession.runtime.options().conversation).c[0].content === 'saved fixture', 'shared console writer saves Advanced history')
  var stablePath = countSession.runtime.options().conversation
  countSession.runtime.execute('/clear')
  check(countSession.runtime.options().conversation === stablePath, 'clear retains the UUID history path for subsequent resume')
  countSession.runtime.dispose()
  retained.runtime.dispose(); legacy.runtime.dispose(); protectedSession.runtime.dispose()
  var inputState = advanced.get('input-fixture'), inputFn, inputDone = false, inputResult
  var inputAgent={ setUserInputFn:function(fn) { inputFn=fn }, setHookFn:function(){}, setConfirmFn:function(){} }
  inputState.runtime.attach(inputAgent)
  global.__runTokens['input-fixture'] = 'input-run'
  function waitInput(test) { var until = Date.now() + 5000; while (!test() && Date.now() < until) sleep(20); check(test(), 'input fixture finished within timeout') }
  $doV(function() { inputResult = inputFn({fields:[{type:'text',label:'Name',choices:[]},{type:'multiple',label:'Many',choices:['a','b']}]}); inputDone=true })
  waitInput(function(){return !!inputState.pending})
  var pendingId=inputState.pending.id
  check(advanced.snapshot(inputState,0).pending.id===pendingId,'reload snapshot retains pending input')
  var invalidReply=false
  try { advanced.request({uuid:'input-fixture',action:'reply',id:pendingId,answer:['Name',[0,0]]}) } catch(e) { invalidReply=true }
  check(invalidReply && inputState.pending.id===pendingId,'invalid reply retains dialog')
  advanced.request({uuid:'input-fixture',action:'reply',id:pendingId,answer:['Name',[0,1]]})
  waitInput(function(){return inputDone})
  check(inputResult[0]==='Name' && inputResult[1].length===2,'reply resumes waiting input')
  var duplicateRejected=false
  try { advanced.request({uuid:'input-fixture',action:'reply',id:pendingId,answer:[]}) } catch(e) { duplicateRejected=true }
  check(duplicateRejected,'duplicate reply rejected')
  inputDone=false
  $doV(function() { try { inputFn({fields:[{type:'password',label:'Secret',choices:[]}]}) } catch(e) { inputResult=String(e) }; inputDone=true })
  waitInput(function(){return !!inputState.pending})
  advanced.request({uuid:'input-fixture',action:'stop'})
  waitInput(function(){return inputDone})
  check(String(inputResult).indexOf('cancelled')>=0 && !inputState.pending,'Stop releases input wait')
  inputState.cancelled=false; inputDone=false; global.__runTokens['input-fixture']='replacement-run'
  $doV(function() { try { inputFn({fields:[{type:'text',label:'Run',choices:[]}]}) } catch(e) { inputResult=String(e) }; inputDone=true })
  waitInput(function(){return !!inputState.pending})
  global.__runTokens['input-fixture']='different-run'
  waitInput(function(){return inputDone})
  check(!inputState.pending,'run replacement releases stale input wait')
  global.__runTokens['input-fixture']='queue-run'; inputDone=false
  var queuedDone=false, queuedResult, firstQueuedId
  $doV(function(){inputResult=inputFn({fields:[{type:'text',label:'First',choices:[]}]});inputDone=true})
  waitInput(function(){return !!inputState.pending}); firstQueuedId=inputState.pending.id
  $doV(function(){queuedResult=inputFn({fields:[{type:'text',label:'Second',choices:[]}]});queuedDone=true})
  sleep(100)
  check(inputState.pending.id===firstQueuedId,'queued input does not replace visible request')
  advanced.request({uuid:'input-fixture',action:'reply',id:firstQueuedId,answer:['first']})
  waitInput(function(){return inputDone && !!inputState.pending && inputState.pending.id!==firstQueuedId})
  advanced.request({uuid:'input-fixture',action:'reply',id:inputState.pending.id,answer:['second']})
  waitInput(function(){return queuedDone})
  check(inputResult[0]==='first' && queuedResult[0]==='second','concurrent requests retain their own answers')
  inputDone=false
  $doV(function(){inputResult=inputFn({fields:[{type:'password',label:'Secret',choices:[]}]});inputDone=true})
  waitInput(function(){return !!inputState.pending})
  var secretDescriptor=inputState.pending
  advanced.request({uuid:'input-fixture',action:'reply',id:secretDescriptor.id,answer:['transport-secret-fixture']})
  waitInput(function(){return inputDone})
  check(isUnDef(secretDescriptor.answer),'public request descriptor never holds plaintext replies')
  check(io.readFileString(inputState.journal).indexOf('transport-secret-fixture')<0,'plaintext replies never enter interaction journal')
  // MCP prompt details are available only from the owning live session.
  inputDone=false
  var privateLabel = 'private-mcp-review'
  $doV(function() { inputResult=inputFn({private:true,label:privateLabel,choices:['Continue','Cancel'],url:'https://example.test/authorize'});inputDone=true })
  waitInput(function(){return !!inputState.pending})
  var privatePrompt = advanced.snapshot(inputState,0).pending
  check(privatePrompt.label===privateLabel && privatePrompt.value.url==='https://example.test/authorize','owning session can render the private MCP link')
  check(io.readFileString(inputState.journal).indexOf(privateLabel)<0,'private MCP prompt is absent from the interaction journal')
  var crossSessionReply = false
  try { advanced.request({uuid:'input-other',action:'reply',id:privatePrompt.id,answer:0}) } catch(e) { crossSessionReply=true }
  check(crossSessionReply && !inputDone,'another session cannot answer the MCP prompt')
  advanced.request({uuid:'input-fixture',action:'reply',id:privatePrompt.id,answer:0})
  waitInput(function(){return inputDone})
  check(inputResult===0,'the owning session can continue the MCP prompt')
  inputDone=false
  $doV(function(){try { inputFn({fields:[{type:'text',label:'Stop from Simple',choices:[]}]}) } catch(e) {inputResult=String(e)};inputDone=true})
  waitInput(function(){return !!inputState.pending})
  inputAgent._stopRequested=true
  waitInput(function(){return inputDone})
  check(!inputState.pending && String(inputResult).indexOf('cancelled')>=0,'agent stop releases pending input independently of Advanced stop route')
  inputState.runtime.dispose()

  // Resume a saved session before resetting: restored overrides must never become
  // the inherited values shown by the prompt editor or used by its reset action.
  var restoreArgs = {homedir:testRoot,webadvancedpath:testRoot + '/restore',usehistory:false}
  var restore = new MiniAAdvanced(restoreArgs)
  restore.schedule = function(fn) { jobs.push(fn); return {catch:function(){}} }
  var promptNames = ['knowledge','rules','goalprefix','youare','chatyouare'], promptValues = {}
  promptNames.forEach(function(key) { promptValues[key] = 'Saved override for ' + key })
  restore.request({uuid:'prompt-reload',action:'settings',values:promptValues,requestId:'saved-prompts'});jobs.shift()()
  restore.get('prompt-reload').runtime.dispose()
  restore = new MiniAAdvanced(restoreArgs)
  restore.schedule = function(fn) { jobs.push(fn); return {catch:function(){}} }
  var resumed = restore.get('prompt-reload')
  var resumedSnapshot = restore.snapshot(resumed,0)
  promptNames.forEach(function(key) {
    check(resumed.runtime.options()[key] === promptValues[key], key + ' override survives resume')
    check(isUnDef(resumedSnapshot.settings.filter(function(setting) { return setting.name === key })[0].inheritedValue), key + ' inherited value excludes saved override')
  })
  restore.request({uuid:'prompt-reload',action:'settings',values:{},reset:promptNames,requestId:'reset-resumed-prompts'});jobs.shift()()
  promptNames.forEach(function(key) {
    check(isUnDef(resumed.runtime.options()[key]), key + ' resets to unset after resume')
    check(!Object.prototype.hasOwnProperty.call(resumed.overrides,key), key + ' reset removes saved override')
  })
  resumed.runtime.dispose()
  var resetReload = new MiniAAdvanced(restoreArgs).get('prompt-reload')
  promptNames.forEach(function(key) { check(isUnDef(resetReload.runtime.options()[key]), key + ' remains unset on next resume') })
  resetReload.runtime.dispose()

  loadLib(__miniAPath('js/web/mini-a-web-embed.js'))
  MiniAWebEmbed.init({webembed:true,webembedorigins:'https://app.example',webembedfields:{customerId:{type:'string',required:true}}})
  var embedData = {version:1,revision:1,context:{customerId:'EXPANSION_RECORD'}}
  jobs = []
  advanced.request({uuid:'embedded-expansion',action:'command',command:'/git-impact app',requestId:'embed-command',embed:embedData})
  embedData.context.customerId = 'CHANGED_AFTER_ADMISSION'
  jobs.shift()()
  check(submitted[submitted.length-1].embed.context.customerId === 'EXPANSION_RECORD', 'expanded goal retains the admitted snapshot')
  check(submitted[submitted.length-1].prompt.indexOf('Review the complete changes') >= 0, 'custom command still expands')
  check(stringify(advanced.snapshot(advanced.get('embedded-expansion'),0).settings).indexOf('EXPANSION_RECORD') < 0, 'context is not a setting')
  check(io.readFileString(advanced.get('embedded-expansion').file).indexOf('EXPANSION_RECORD') < 0, 'context is not persisted in options or receipts')
  var invalidEmbed = false
  try { advanced.request({uuid:'embedded-expansion',action:'command',command:'goal',requestId:'embed-invalid',embed:{version:1,revision:2,context:null}}) } catch(e) { invalidEmbed = true }
  check(invalidEmbed && jobs.length === 0, 'invalid context rejected before command execution')
  advanced.get('embedded-expansion').runtime.dispose()
  // Restart preserves final summaries while marking unfinished workers uncertain.
  var progressState = advanced.get('progress-restart')
  progressState.subagentProgress = [{ id: 'worker', taskId: 'research', title: 'Research', status: 'running', label: 'running' }]
  progressState.operation = 'interrupted-run'
  advanced.persist(progressState)
  progressState.runtime.dispose()
  delete advanced.sessions['progress-restart']
  var restoredProgress = advanced.get('progress-restart')
  check(advanced.snapshot(restoredProgress, 0).subagents[0].status === 'unknown', 'restart never pretends an interrupted worker is still running')
  restoredProgress.subagentProgress[0].status = restoredProgress.subagentProgress[0].label = 'accepted'
  restoredProgress.operation = null
  advanced.persist(restoredProgress)
  restoredProgress.runtime.dispose()
  delete advanced.sessions['progress-restart']
  restoredProgress = advanced.get('progress-restart')
  check(advanced.snapshot(restoredProgress, 0).subagents[0].status === 'accepted', 'accepted progress survives server restart')
  restoredProgress.runtime.dispose()
  // Decision history reuses saved commands without consulting the configured model.
  var decisionHistory = advanced.get('decision-history')
  var requests = [
    ['/decide {"state":{"scope":"Use the evidence","evidence":"Sample"},"questions":{"urgent":{"type":"boolean","instructions":"Is it urgent?","criteria":{"true":"Today","false":"Later"}}}}', 'urgent'],
    ['/decide (state: (evidence: "Sample"), questions: (team: (type: choice, instructions: "Who?", criteria: (billing: "Refunds", support: "Help"))))', 'team'],
    ['/decide interactive', null],
    ['/decide {invalid}', null]
  ]
  requests.forEach(function(entry) {
    advanced.emit(decisionHistory, 'command-result', { command: entry[0], view: 'decide', status: 'completed', blocks: [] })
    var params = { uuid: decisionHistory.uuid, action: 'result', sequence: decisionHistory.sequence }
    check(isUnDef(advanced.request(params).decisionRequest), 'ordinary results do not decode saved decision inputs')
    params.restoreDecision = true
    var restored = advanced.request(params).decisionRequest
    check(entry[1] ? restored && restored.questions[entry[1]] : isUnDef(restored), 'restore only reusable decision requests: ' + entry[0])
  })
  decisionHistory.runtime.dispose()
  print('Advanced OpenAF integration checks passed')
} catch(e) { printErr(e); exit(1) } finally { __gHDir = originalHome; io.rm(testRoot) }
