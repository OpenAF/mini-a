(function() {
  load("js/core/mini-a-utils.js")
  load("js/core/mini-a-common.js")
  load("js/wiki/mini-a-wiki.js")

  // Helper to create a test directory
  var createTestDir = function() {
    var testDir = java.io.File.createTempFile("miniutils-test-", "").getCanonicalPath()
    io.rm(testDir)
    io.mkdir(testDir)
    return testDir
  }

  // Helper to cleanup test directory
  var cleanupTestDir = function(dir) {
    try {
      io.rm(dir)
    } catch(e) {
      // Ignore cleanup errors
    }
  }

  exports.testWikiMountedCompactContinuation = function() {
    var dir=String(createTestDir()), writer, wm
    try {
      writer=new MiniAWikiManager({root:dir,access:"rw",wikiretrievalv2:true},function(){})
      writer.write("page.md",{title:"Evidence"},"# Evidence\nRead every character of this bounded mounted page.");ow.test.assert(writer.reindex().ok,true,"publish mounted fixture");writer.close();writer=__
      wm=__miniAWikiCreatePrimary(__miniAWikiPrimaryConfig({wikiretrievalv2:true},__,[{name:"library",root:dir}]),function(){})
      var tool={_ensureInitialized:function(){},_wikiManager:wm,_wikiAgenticRetrieval:true}, call=function(params){return MiniUtilsTool.prototype.wiki.call(tool,params)}
      var first=call({operation:"read",wiki:"library",path:"wiki:@library/page.md",compact:true,maxChars:12}), text=first.body, next=first.next, steps=0
      ow.test.assert(first.ref,"wiki:@library/page.md","explicit selector preserves public ref")
      ow.test.assert(next.path,"wiki:@library/page.md","compact cursor retains mount namespace")
      while(next && steps++<100){var part=call(merge(next,{operation:"read",compact:true}));text+=part.body;next=part.next}
      ow.test.assert(text,wm.agenticRead("@library/page.md").body,"compact continuation returns every character")
      ow.test.assert(call({operation:"read",path:"@library/page.md",compact:true,revision:"stale"}).error,"stale-reference","compact read does not swallow errors")
      ow.test.assert(call({operation:"open",wiki:"library",path:"page.md"}).path,"@library/page.md","open honours explicit selector")
      var metadata=MiniUtilsTool.getMetadataByFn().wiki.inputSchema
      ;["open","navigate","grep","related","retrieve","context"].forEach(function(op){ow.test.assert(metadata.properties.operation.enum.indexOf(op)>=0,true,"schema exposes implemented retrieval operation")})
      ;["wiki","section","revision","charOffset","expandGraph","maxGraphEdges"].forEach(function(key){ow.test.assert(isDef(metadata.properties[key]),true,"schema exposes retrieval control")})
    } finally {if(writer)writer.close();if(wm)wm.close();cleanupTestDir(dir)}
  }

  // Check that the CLI tool forwards exact requests without ranked substitution.
  exports.testWikiSkillExactSearch = function() {
    var dir = createTestDir()
    var wm
    try {
      io.writeFileString(dir + "/review.md", "---\ntype: skill\nname: review\naliases: [inspect]\n---\n# Check\nReview safely.")
      wm = new MiniAWikiManager({ backend: "fs", root: String(dir), access: "ro" })
      var tool = new MiniUtilsTool({})
      tool._skillWikiManager = wm
      var metadata = MiniUtilsTool.getMetadataByFn().skillwiki.inputSchema
      ow.test.assert(metadata.properties.match.enum, ["exact"], "Advertise the optional selector")
      var hits = tool.skillwiki({ operation: "search", match: "exact", query: "inspect" })
      ow.test.assert(hits[0].name, "review", "Find a declared alias")
      ow.test.assert(tool.skillwiki({ operation: "search", match: "exact", query: "safely" }), [], "Reject a body term")
    } finally {
      if (wm) wm.close()
      cleanupTestDir(dir)
    }
  }

  exports.testWikiSkillRenderedBudget = function() {
    load("js/skills/mini-a-skill-runtime.js")
    load("js/skills/mini-a-skills.js")
    var makeTool = function(template, pending) {
      var tool = new MiniUtilsTool({}), wm = {}
      tool._skillWikiManager = wm
      tool._skillRuntime = new MiniASkillRuntime({ skillsmaxchars: 100 })
      tool._skillProvider = { _wm: wm, open: function() { return {} }, resolve: function() {
        return { bodyTemplate: template, revision: "v1", progressive: true, truncated: !!pending, pendingSections: pending || [] }
      } }
      return tool
    }
    var tool = makeTool("Instructions: {{args}}")
    var blocked = tool.skillwiki({ operation: "resolve", ref: "wiki:report.md", progressive: true, _renderArgs: repeat(500, "x") })
    ow.test.assert(blocked.error, "skill-required-guidance-exceeds-budget", "Argument expansion cannot bypass the shared budget")
    ow.test.assert(tool._skillRuntime.chars, 0, "Rejected guidance consumes no character budget")
    var template = "# Intro\nHello {{arg1}}\n# Steps\n{{args}}"
    tool = makeTool(template, ["Verify"])
    var out = tool.skillwiki({ operation: "resolve", ref: "wiki:report.md", progressive: true, _renderArgs: "Ada " + repeat(120, "x") })
    ow.test.assert(out.rendered, "# Intro\nHello Ada", "Rendered complete sections are selected within budget")
    ow.test.assert(out.pendingSections, ["Verify", "Steps"], "Source and rendered deferred procedures remain pending")
    ow.test.assert(tool._skillRuntime.chars, out.rendered.length, "Charge rendered guidance exactly once")
    ow.test.assert(out.args.raw, "Ada " + repeat(120, "x"), "Retain invocation arguments for delegation")
    tool = makeTool("Instructions: {{args}}")
    var plain = tool.skillwiki({ operation: "resolve", ref: "wiki:report.md" })
    ow.test.assert(plain.bodyTemplate, "Instructions: {{args}}", "Existing resolve remains a template API")
    ow.test.assert(isUnDef(plain.rendered), true, "Plain resolve does not implicitly render")
  }

  exports.testWikiSearchOptionForwarding = function() {
    var captured, wm={supportsRetrievalV2:function(options){return options.wiki==="published"},agenticSearch:function(query,options){captured=options;return {results:[{path:"@published/page.md"}]}}}
    var utility={_ensureInitialized:function(){},_wikiManager:wm,_wikiAgenticRetrieval:true}
    var result=MiniUtilsTool.prototype.wiki.call(utility,{operation:"search",query:"needle",wiki:"published",path:"@published/page.md",forceScan:true,expandGraph:false,maxGraphEdges:7,maxGraphExpansion:2,applicability:{product:"test"}})
    ow.test.assert(result.results[0].path,"@published/page.md","utility preserves programmatic result shape")
    ow.test.assert(captured.path,"@published/page.md","path scope propagated")
    ow.test.assert(captured.forceScan,true,"explicit scan propagated")
    ow.test.assert(captured.expandGraph,false,"graph disable propagated")
    ow.test.assert(captured.maxGraphEdges,7,"graph work budget propagated")
    ow.test.assert(captured.applicability.product,"test","selected V2 capability replaces primary-only check")
  }

  exports.testSpacedSkillReferences = function() {
    var dir = createTestDir()
    try {
      var folder = dir + '/My Skill'
      io.mkdir(folder)
      io.writeFileString(folder + '/a file.md', 'SPACE_REFERENCE_CONTENT')
      var tool = new MiniUtilsTool({ root: dir })
      var selected = { templatePath: folder + '/SKILL.md' }
      var quoted = tool._preprocessSkillTemplateReferences('@"a file.md"', selected, {})
      ow.test.assert(quoted.references[0].path, folder + '/a file.md', 'quoted skill reference preserves spaces')
      ow.test.assert(quoted.text.indexOf('@"') === 0, true, 'resolved spaced reference stays quoted')
      var linked = tool._preprocessSkillTemplateReferences('[reference](<a file.md>)', selected, {})
      ow.test.assert(linked.text.indexOf('SPACE_REFERENCE_CONTENT') >= 0, true, 'angle-bracket Markdown destination supports spaces')
      var embedded = tool._preprocessSkillTemplateReferences('@"a file.md"', selected, { virtualFiles: { 'a file.md': 'EMBEDDED_SPACE_CONTENT' } })
      ow.test.assert(embedded.text.indexOf('EMBEDDED_SPACE_CONTENT') >= 0, true, 'virtual references preserve spaces')
    } finally { cleanupTestDir(dir) }
  }

  exports.testInit = function() {
    var testDir = createTestDir()
    try {
      var tool = new MiniUtilsTool()
      var result = tool.init(testDir)
      ow.test.assert(isMap(result), true, "Init should return the tool instance")
      ow.test.assert(tool._initialized === true, true, "Tool should be initialized")
      ow.test.assert(tool._root !== null, true, "Root should be set")

      // Test init with object
      var tool2 = new MiniUtilsTool()
      var result2 = tool2.init({ root: testDir, readwrite: true })
      ow.test.assert(tool2._readWrite === true, true, "Readwrite mode should be set")

      // Test init with invalid path
      var tool3 = new MiniUtilsTool()
      var result3 = tool3.init("/nonexistent/path/that/does/not/exist")
      ow.test.assert(isString(result3) && result3.indexOf("[ERROR]") === 0, true, "Should return error for invalid path")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testDocumentAndImageReaders = function() {
    var dir = createTestDir()
    try {
      var tool = new MiniUtilsTool({ root: dir })
      io.writeFileString(dir + "/document.docx", "fixture")
      var loads = 0
      tool._createDocumentExtractor = function(limit) {
        loads++
        ow.test.assert(limit, 7, "Pass extraction character budget")
        return { extractFile: function(path) {
          return { text: "example", mediaType: "application/test", metadata: { title: ["Example"] }, truncated: true }
        } }
      }
      var result = tool.readDocument({ path: "document.docx", maxChars: 7 })
      ow.test.assert(result.text, "example", "Return extracted text")
      ow.test.assert(result.truncated, true, "Preserve truncation")
      ow.test.assert(result.metadata.title[0], "Example", "Preserve metadata")
      ;[{ path: "../outside.docx" }, { path: "missing" }, { path: "." },
        { path: "document.docx", maxBytes: 1 }, { path: "document.docx", maxBytes: -1 },
        { path: "document.docx", maxChars: 0 }].forEach(function(params) {
        ow.test.assert(tool.readDocument(params).indexOf("[ERROR]"), 0, "Reject invalid input before loading Tika")
      })
      ow.test.assert(loads, 1, "Invalid reads never load dependencies")
      tool._createDocumentExtractor = function() { throw new Error("offline") }
      ow.test.assert(tool.readDocument({ path: "document.docx" }).indexOf("opack install Tika") >= 0, true, "Explain dependency failure")
      tool._createDocumentExtractor = function() { return { extractFile: function() { return { text: "  ", metadata: {}, truncated: false } } } }
      ow.test.assert(tool.readDocument({ path: "document.docx" }).message.indexOf("OCR") >= 0, true, "Explain empty scans")
      tool._createDocumentExtractor = function() { return { extractFile: function() { throw new Error("corrupt document") } } }
      ow.test.assert(tool.readDocument({ path: "document.docx" }).indexOf("corrupt document") >= 0, true, "Report parser errors")

      var bitmap = new java.awt.image.BufferedImage(2, 3, java.awt.image.BufferedImage.TYPE_INT_ARGB)
      javax.imageio.ImageIO.write(bitmap, "png", new java.io.File(dir + "/image.png"))
      bitmap.flush()
      var requests = []
      tool._inspectImageFn = function(request) { requests.push(request); return "An image" }
      var image = tool.inspectImage({ path: "image.png", prompt: "What is visible?" })
      ow.test.assert(image.answer, "An image", "Return vision answer")
      ow.test.assert(image.mediaType, "image/png", "Detect actual MIME")
      ow.test.assert(image.width, 2, "Read width")
      ow.test.assert(image.height, 3, "Read height")
      ow.test.assert(requests[0].detail, "high", "Default image detail")
      ow.test.assert(requests[0].prompt, "What is visible?", "Pass question")
      ;[{ path: "../outside.png" }, { path: "image.png", maxBytes: 1 },
        { path: "image.png", detail: "invalid" }, { path: "document.docx" }].forEach(function(params) {
        ow.test.assert(tool.inspectImage(params).indexOf("[ERROR]"), 0, "Reject invalid images before vision")
      })
      ow.test.assert(requests.length, 1, "Invalid images never invoke model")
      var oversized = io.readFileBytes(dir + "/image.png")
      var header = java.nio.ByteBuffer.wrap(oversized)
      header.putInt(16, 100000)
      header.putInt(20, 100000)
      var crc = new java.util.zip.CRC32()
      crc.update(oversized, 12, 17)
      header.putInt(29, Number(crc.getValue()) > 2147483647 ? Number(crc.getValue()) - 4294967296 : Number(crc.getValue()))
      io.writeFileBytes(dir + "/oversized.png", oversized)
      ow.test.assert(tool.inspectImage({ path: "oversized.png" }).indexOf("25-megapixel") >= 0, true, "Reject oversized image headers before decoding")
      ow.test.assert(requests.length, 1, "Oversized image never reaches model")
      var outside = java.io.File.createTempFile("mini-a-outside-", ".png")
      try {
        java.nio.file.Files.createSymbolicLink(new java.io.File(dir + "/escape.png").toPath(), outside.toPath())
        ow.test.assert(tool.inspectImage({ path: "escape.png" }).indexOf("[ERROR]"), 0, "Image reader blocks escaping symlink")
        ow.test.assert(tool.readDocument({ path: "escape.png" }).indexOf("[ERROR]"), 0, "Document reader blocks escaping symlink")
      } finally { outside.delete() }

      tool._inspectImageFn = function() { throw new Error("unsupported provider") }
      ow.test.assert(tool.inspectImage({ path: "image.png" }).indexOf("unsupported provider") >= 0, true, "Surface vision failure")
      tool._inspectImageFn = __
      ow.test.assert(tool.inspectImage({ path: "image.png" }).indexOf("requires Mini-A") >= 0, true, "Standalone utils explain missing callback")
    } finally { cleanupTestDir(dir) }
  }

  exports.testReadFile = function() {
    var testDir = createTestDir()
    try {
      var testFile = testDir + java.io.File.separator + "test.txt"
      io.writeFileString(testFile, "Hello World")

      var tool = new MiniUtilsTool(testDir)
      var result = tool.readFile({ path: "test.txt" })
      ow.test.assert(isMap(result), true, "Should return file info object")
      ow.test.assert(result.content === "Hello World", true, "Should read file content")
      ow.test.assert(result.relativePath === "test.txt", true, "Should include relative path")

      // Test reading non-existent file
      var result2 = tool.readFile({ path: "missing.txt" })
      ow.test.assert(isString(result2) && result2.indexOf("[ERROR]") === 0, true, "Should error for missing file")

      // Test without path
      var result3 = tool.readFile({})
      ow.test.assert(isString(result3) && result3.indexOf("[ERROR]") === 0, true, "Should error without path")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testReadFileRanges = function() {
    var testDir = createTestDir()
    try {
      var testFile = testDir + java.io.File.separator + "lines.txt"
      io.writeFileString(testFile, "line1\nline2\nline3")

      var tool = new MiniUtilsTool(testDir)

      // Count lines without reading full content
      var countResult = tool.readFile({ path: "lines.txt", countLines: true })
      ow.test.assert(countResult.linesTotal === 3, true, "Should report total line count")
      ow.test.assert(countResult.content === "", true, "Should omit content when only counting lines")

      // Read line window with total count
      var windowResult = tool.readFile({ path: "lines.txt", lineStart: 2, maxLines: 1, countLines: true })
      ow.test.assert(isMap(windowResult), true, "Should return map for line window (got: " + windowResult + ")")
      ow.test.assert(String(windowResult.content).trim() === "line2", true, "Should read line window (got: " + windowResult.content + ")")
      ow.test.assert(windowResult.linesRead === 1, true, "Should report lines read")
      ow.test.assert(windowResult.linesTotal === 3, true, "Should report total lines with window read")

      // Read byte range
      var byteFile = testDir + java.io.File.separator + "bytes.txt"
      io.writeFileString(byteFile, "HelloWorld")
      var byteResult = tool.readFile({ path: "bytes.txt", byteStart: 5, byteLength: 5 })
      ow.test.assert(isMap(byteResult), true, "Should return map for byte range (got: " + byteResult + ")")
      ow.test.assert(byteResult.content === "World", true, "Should read byte range (got: " + byteResult.content + ")")
      ow.test.assert(byteResult.bytesRead === 5, true, "Should report bytes read")
      ow.test.assert(byteResult.byteStart === 5, true, "Should report byteStart")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testWriteFile = function() {
    var testDir = createTestDir()
    try {
      var tool = new MiniUtilsTool({ root: testDir, readwrite: true })

      var result = tool.writeFile({ path: "new.txt", content: "Test content" })
      ow.test.assert(isMap(result), true, "Should return file info object")
      ow.test.assert(result.relativePath === "new.txt", true, "Should include relative path")

      var content = io.readFileString(testDir + java.io.File.separator + "new.txt")
      ow.test.assert(content === "Test content", true, "File should be written with correct content")

      // Test append mode
      var result2 = tool.writeFile({ path: "new.txt", content: " appended", append: true })
      var content2 = io.readFileString(testDir + java.io.File.separator + "new.txt")
      ow.test.assert(content2 === "Test content appended", true, "Append should work")

      // Test read-only mode
      var toolReadOnly = new MiniUtilsTool(testDir)
      var result3 = toolReadOnly.writeFile({ path: "readonly.txt", content: "test" })
      ow.test.assert(isString(result3) && result3.indexOf("[ERROR]") === 0, true, "Should error in read-only mode")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testListDirectory = function() {
    var testDir = createTestDir()
    try {
      io.writeFileString(testDir + java.io.File.separator + "file1.txt", "content1")
      io.writeFileString(testDir + java.io.File.separator + "file2.txt", "content2")
      io.mkdir(testDir + java.io.File.separator + "subdir")
      io.writeFileString(testDir + java.io.File.separator + "subdir" + java.io.File.separator + "file3.txt", "content3")
      io.writeFileString(testDir + java.io.File.separator + ".hidden", "hidden")

      var tool = new MiniUtilsTool(testDir)

      // Test basic listing
      var result = tool.listDirectory({})
      ow.test.assert(isArray(result), true, "Should return array")
      ow.test.assert(result.length >= 2, true, "Should list visible files and dirs")

      // Test with hidden files
      var result2 = tool.listDirectory({ includeHidden: true })
      ow.test.assert(result2.length > result.length, true, "Should include hidden files when requested")

      // Test recursive listing
      var result3 = tool.listDirectory({ recursive: true })
      ow.test.assert(isArray(result3), true, "Should return array for recursive")
      var hasSubdirFile = result3.some(function(entry) {
        return entry.filename === "file3.txt"
      })
      ow.test.assert(hasSubdirFile === true, true, "Recursive should include nested files")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testSearchContent = function() {
    var testDir = createTestDir()
    try {
      io.writeFileString(testDir + java.io.File.separator + "file1.txt", "Hello World\nFoo Bar")
      io.writeFileString(testDir + java.io.File.separator + "file2.txt", "No match here")
      io.mkdir(testDir + java.io.File.separator + "subdir")
      io.writeFileString(testDir + java.io.File.separator + "subdir" + java.io.File.separator + "file3.txt", "Hello again")

      var tool = new MiniUtilsTool(testDir)

      // Test basic search
      var result = tool.searchContent({ pattern: "Hello" })
      ow.test.assert(isArray(result), true, "Should return array")
      ow.test.assert(result.length === 2, true, "Should find pattern in multiple files")
      ow.test.assert(isDef(result[0].line), true, "Should include line number")
      ow.test.assert(isDef(result[0].preview), true, "Should include preview")

      // Test case-sensitive search
      var result2 = tool.searchContent({ pattern: "hello", caseSensitive: true })
      ow.test.assert(result2.length === 0, true, "Case-sensitive should not match different case")

      // Test regex search
      var result3 = tool.searchContent({ pattern: "H\\w+o", regex: true })
      ow.test.assert(result3.length === 2, true, "Regex should work")

      // Test maxResults
      var result4 = tool.searchContent({ pattern: "Hello", maxResults: 1 })
      ow.test.assert(result4.length === 1, true, "Should respect maxResults")

      // Test without pattern
      var result5 = tool.searchContent({})
      ow.test.assert(isString(result5) && result5.indexOf("[ERROR]") === 0, true, "Should error without pattern")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testGetFileInfo = function() {
    var testDir = createTestDir()
    try {
      var testFile = testDir + java.io.File.separator + "info.txt"
      io.writeFileString(testFile, "content")

      var tool = new MiniUtilsTool(testDir)
      var result = tool.getFileInfo({ path: "info.txt" })
      ow.test.assert(isMap(result), true, "Should return file info object")
      ow.test.assert(result.relativePath === "info.txt", true, "Should include relative path")
      ow.test.assert(result.isFile === true, true, "Should identify as file")

      // Test directory info
      io.mkdir(testDir + java.io.File.separator + "testdir")
      var result2 = tool.getFileInfo({ path: "testdir" })
      ow.test.assert(result2.isDirectory === true, true, "Should identify as directory")

      // Test non-existent path
      var result3 = tool.getFileInfo({ path: "missing" })
      ow.test.assert(isString(result3) && result3.indexOf("[ERROR]") === 0, true, "Should error for missing path")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testDeleteFile = function() {
    var testDir = createTestDir()
    try {
      var tool = new MiniUtilsTool({ root: testDir, readwrite: true })

      // Create test file
      io.writeFileString(testDir + java.io.File.separator + "delete.txt", "to delete")

      // Test delete without confirm
      var result1 = tool.deleteFile({ path: "delete.txt" })
      ow.test.assert(isString(result1) && result1.indexOf("[ERROR]") === 0, true, "Should error without confirm")

      // Test delete with confirm
      var result2 = tool.deleteFile({ path: "delete.txt", confirm: true })
      ow.test.assert(isMap(result2), true, "Should return delete info")
      ow.test.assert(result2.deleted === true, true, "Should confirm deletion")
      ow.test.assert(!io.fileExists(testDir + java.io.File.separator + "delete.txt"), true, "File should be deleted")

      // Test delete directory without recursive
      io.mkdir(testDir + java.io.File.separator + "testdir")
      var result3 = tool.deleteFile({ path: "testdir", confirm: true })
      ow.test.assert(isString(result3) && result3.indexOf("[ERROR]") === 0, true, "Should error for directory without recursive")

      // Test delete directory with recursive
      io.writeFileString(testDir + java.io.File.separator + "testdir" + java.io.File.separator + "nested.txt", "nested")
      var result4 = tool.deleteFile({ path: "testdir", confirm: true, recursive: true })
      ow.test.assert(result4.deleted === true, true, "Should delete directory recursively")
      ow.test.assert(!io.fileExists(testDir + java.io.File.separator + "testdir"), true, "Directory should be deleted")

      // Test read-only mode
      var toolReadOnly = new MiniUtilsTool(testDir)
      io.writeFileString(testDir + java.io.File.separator + "readonly.txt", "test")
      var result5 = toolReadOnly.deleteFile({ path: "readonly.txt", confirm: true })
      ow.test.assert(isString(result5) && result5.indexOf("[ERROR]") === 0, true, "Should error in read-only mode")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testFileOps = function() {
    var testDir = createTestDir()
    try {
      io.writeFileString(testDir + java.io.File.separator + "query.txt", "test content")

      var tool = new MiniUtilsTool(testDir)

      // Test read operation
      var result1 = tool.filesystemQuery({ operation: "read", path: "query.txt" })
      ow.test.assert(isMap(result1) && result1.content === "test content", true, "Should route to readFile")

      // Test list operation
      var result2 = tool.filesystemQuery({ operation: "list" })
      ow.test.assert(isArray(result2), true, "Should route to listDirectory")

      // Test info operation
      var result3 = tool.filesystemQuery({ operation: "info", path: "query.txt" })
      ow.test.assert(isMap(result3) && result3.isFile === true, true, "Should route to getFileInfo")

      // Test search operation
      var result4 = tool.filesystemQuery({ operation: "search", pattern: "test" })
      ow.test.assert(isArray(result4), true, "Should route to searchContent")

      // Test operation aliases
      var result5 = tool.filesystemQuery({ operation: "get", path: "query.txt" })
      ow.test.assert(isMap(result5) && result5.content === "test content", true, "Should support operation aliases")

      // Test unknown operation
      var result6 = tool.filesystemQuery({ operation: "unknown" })
      ow.test.assert(isString(result6) && result6.indexOf("[ERROR]") === 0, true, "Should error for unknown operation")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testFileModify = function() {
    var testDir = createTestDir()
    try {
      var tool = new MiniUtilsTool({ root: testDir, readwrite: true })

      // Test write operation
      var result1 = tool.filesystemModify({ operation: "write", path: "modify.txt", content: "initial" })
      ow.test.assert(isMap(result1), true, "Should route to writeFile")
      ow.test.assert(io.readFileString(testDir + java.io.File.separator + "modify.txt") === "initial", true, "File should be written")

      // Test append operation (should set append automatically)
      var result2 = tool.filesystemModify({ operation: "append", path: "modify.txt", content: " more" })
      ow.test.assert(io.readFileString(testDir + java.io.File.separator + "modify.txt") === "initial more", true, "Should append content")

      // Test delete operation
      var result3 = tool.filesystemModify({ operation: "delete", path: "modify.txt", confirm: true })
      ow.test.assert(result3.deleted === true, true, "Should route to deleteFile")

      // Test operation aliases
      io.writeFileString(testDir + java.io.File.separator + "alias.txt", "test")
      var result4 = tool.filesystemModify({ operation: "rm", path: "alias.txt", confirm: true })
      ow.test.assert(result4.deleted === true, true, "Should support operation aliases")

      // Test unknown operation
      var result5 = tool.filesystemModify({ operation: "unknown", path: "test" })
      ow.test.assert(isString(result5) && result5.indexOf("[ERROR]") === 0, true, "Should error for unknown operation")

      // Test missing operation
      var result6 = tool.filesystemModify({ path: "test", content: "test" })
      ow.test.assert(isString(result6) && result6.indexOf("[ERROR]") === 0, true, "Should error without operation")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testGlobQuery = function() {
    var testDir = createTestDir()
    try {
      io.writeFileString(testDir + java.io.File.separator + "alpha.txt", "alpha")
      io.writeFileString(testDir + java.io.File.separator + "beta.log", "beta")
      io.mkdir(testDir + java.io.File.separator + "nested")
      io.writeFileString(testDir + java.io.File.separator + "nested" + java.io.File.separator + "gamma.txt", "gamma")

      var tool = new MiniUtilsTool(testDir)
      var result = tool.filesystemQuery({ operation: "glob", pattern: "**/*.txt" })
      ow.test.assert(isArray(result), true, "Glob should return array")
      ow.test.assert(result.length === 2, true, "Glob should match txt files")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testAliasPassThrough = function() {
    var testDir = createTestDir()
    try {
      io.mkdir(testDir + java.io.File.separator + "nested")
      io.writeFileString(testDir + java.io.File.separator + "alpha.txt", "first line\nsecond line")
      io.writeFileString(testDir + java.io.File.separator + "nested" + java.io.File.separator + "beta.txt", "beta needle line")

      var tool = new MiniUtilsTool(testDir)

      var readByPath = tool.read({ path: "alpha.txt", lineStart: 2, maxLines: 1 })
      ow.test.assert(isMap(readByPath), true, "read alias should return map for path")
      ow.test.assert(readByPath.content, "second line", "read alias should pass path and lineStart/maxLines")

      var grepNonRecursive = tool.grep({ path: ".", pattern: "needle", include: "*.txt", recursive: false })
      ow.test.assert(isArray(grepNonRecursive), true, "grep alias should return results array")
      ow.test.assert(grepNonRecursive.length === 0, true, "grep alias should forward recursive=false")

      var grepRecursive = tool.grep({ path: ".", pattern: "needle", include: "*.txt", recursive: true, compact: true })
      ow.test.assert(isMap(grepRecursive), true, "grep alias should return compact result map when compact=true")
      ow.test.assert(grepRecursive.count === 1, true, "grep alias should find nested match when recursive=true")
      ow.test.assert(String(grepRecursive.matches[0].preview).length <= 100, true, "grep alias should forward compact=true")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testEditFile = function() {
    var testDir = createTestDir()
    try {
      var tool = new MiniUtilsTool({ root: testDir, readwrite: true })
      io.writeFileString(testDir + java.io.File.separator + "edit.txt", "Hello World")

      var result = tool.filesystemModify({
        operation: "edit",
        path: "edit.txt",
        pattern: "World",
        replacement: "Mini-A"
      })
      ow.test.assert(isMap(result), true, "Edit should return result object")
      ow.test.assert(result.replacements === 1, true, "Edit should report replacements")
      var content = io.readFileString(testDir + java.io.File.separator + "edit.txt")
      ow.test.assert(content === "Hello Mini-A", true, "Edit should update file content")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testWebFetch = function() {
    var testDir = createTestDir()
    try {
      var tool = new MiniUtilsTool()
      var testFile = testDir + java.io.File.separator + "web.txt"
      io.writeFileString(testFile, "Web Fetch Content")
      var url = new java.io.File(testFile).toURI().toURL().toString()

      var result = tool.textUtilities({ operation: "webfetch", url: url })
      ow.test.assert(isMap(result), true, "Webfetch should return result object")
      ow.test.assert(result.body.indexOf("Web Fetch Content") >= 0, true, "Webfetch should read content")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testTextAndValidationToon = function() {
    var tool = new MiniUtilsTool()
    var sample = { name: "mini-a", enabled: true, version: 1 }

    var toToon = tool.textUtilities({ operation: "json-to-toon", data: sample })
    ow.test.assert(isMap(toToon), true, "json-to-toon should return result object")
    ow.test.assert(toToon.format === "toon", true, "json-to-toon should report toon format")
    ow.test.assert(isString(toToon.result), true, "json-to-toon should return TOON text")

    var validToon = tool.validationUtilities({ operation: "validate-toon", data: toToon.result })
    ow.test.assert(validToon.valid === true, true, "validate-toon should accept valid TOON")
    ow.test.assert(validToon.format === "toon", true, "validate-toon should report toon format")

    var malformedToon = tool.validationUtilities({ operation: "validate-toon", data: "not: [valid TOON" })
    ow.test.assert(isMap(malformedToon), true, "validate-toon should return validation result for malformed TOON")
    ow.test.assert(malformedToon.format === "toon", true, "malformed validate-toon should report toon format")
  }

  exports.testMemoryStoreOps = function() {
    var tool = new MiniUtilsTool()

    var setResult = tool.memoryStore({ operation: "set", key: "alpha", value: 123 })
    ow.test.assert(setResult.stored === true, true, "Should store memory entry")

    var getResult = tool.memoryStore({ operation: "get", key: "alpha" })
    ow.test.assert(getResult.found === true, true, "Should get stored memory entry")
    ow.test.assert(getResult.value === 123, true, "Should return stored memory value")

    var listResult = tool.memoryStore({ operation: "list" })
    ow.test.assert(listResult.count === 1, true, "Should list stored memory keys")
    ow.test.assert(listResult.keys.indexOf("alpha") >= 0, true, "Should include stored key")

    var deleteResult = tool.memoryStore({ operation: "delete", key: "alpha" })
    ow.test.assert(deleteResult.deleted === true, true, "Should delete stored memory entry")

    var expiredSetResult = tool.memoryStore({ operation: "set", key: "ttl-key", value: "soon gone", ttl: 1 })
    ow.test.assert(expiredSetResult.stored === true, true, "Should store ttl entry")
    sleep(20, true)

    var expiredGetResult = tool.memoryStore({ operation: "get", key: "ttl-key" })
    ow.test.assert(expiredGetResult.found === false, true, "Should expire ttl entry")
    ow.test.assert(expiredGetResult.expired === true, true, "Should flag expired ttl entry")

    tool.memoryStore({ operation: "set", key: "beta", value: "x" })
    tool.memoryStore({ operation: "set", key: "gamma", value: "y" })
    var clearResult = tool.memoryStore({ operation: "clear" })
    ow.test.assert(clearResult.cleared === 2, true, "Should clear all remaining memory entries")
  }

  exports.testTodoListOps = function() {
    var tool = new MiniUtilsTool()

    var writeResult = tool.todoList({ operation: "write", items: ["first", "second"] })
    ow.test.assert(writeResult.count === 2, true, "Should write todo items")

    var appendResult = tool.todoList({ operation: "write", item: "third", append: true })
    ow.test.assert(appendResult.count === 3, true, "Should append todo items")

    var overwriteResult = tool.todoList({ operation: "write", item: "reset" })
    ow.test.assert(overwriteResult.count === 1, true, "Should overwrite todo items when append is false")
    ow.test.assert(overwriteResult.items[0] === "reset", true, "Should replace todo list contents")

    var readResult = tool.todoList({ operation: "read" })
    ow.test.assert(readResult.count === 1, true, "Should read todo items")
    ow.test.assert(readResult.items[0] === "reset", true, "Should read latest todo item")
  }

  exports.testTodoListValidation = function() {
    var tool = new MiniUtilsTool()

    var invalidItemsResult = tool.todoList({ operation: "write", items: "nope" })
    ow.test.assert(isString(invalidItemsResult) && invalidItemsResult.indexOf("[ERROR]") === 0, true, "Should reject non-array todo items")

    var missingItemsResult = tool.todoList({ operation: "write" })
    ow.test.assert(isString(missingItemsResult) && missingItemsResult.indexOf("[ERROR]") === 0, true, "Should require todo items or item")
  }

  exports.testMemoryStoreValidation = function() {
    var tool = new MiniUtilsTool()

    var missingKeyResult = tool.memoryStore({ operation: "get" })
    ow.test.assert(isString(missingKeyResult) && missingKeyResult.indexOf("[ERROR]") === 0, true, "Should require key for memory get")

    var missingValueResult = tool.memoryStore({ operation: "set", key: "alpha" })
    ow.test.assert(isString(missingValueResult) && missingValueResult.indexOf("[ERROR]") === 0, true, "Should require value for memory set")
  }

  exports.testTodoOps = function() {
    var tool = new MiniUtilsTool()

    var writeResult = tool.todoList({ operation: "write", items: ["first", "second"] })
    ow.test.assert(writeResult.count === 2, true, "Should write todo items through todoList")

    var appendResult = tool.todoList({ operation: "write", item: "third", append: true })
    ow.test.assert(appendResult.count === 3, true, "Should append todo items through todoList")

    var readResult = tool.todoList({ operation: "read" })
    ow.test.assert(readResult.count === 3, true, "Should read todo items")
  }

  exports.testBrowserUserInput = function() {
    var requests = [], replies = []
    var tool = new MiniUtilsTool({ inputFn: function(request) { requests.push(request); return replies.shift() } })
    replies.push(["line one\nline two"])
    ow.test.assert(tool.userInput({ prompt: "Name?" }).answer, "line one\nline two", "Browser text preserves newlines")
    replies.push(["masked"])
    ow.test.assert(tool.userInput({ prompt: "Masked?", mask: "*" }).answer, "masked", "Masked ask keeps plaintext return")
    ow.test.assert(requests[1].fields[0].type, "password", "Masked ask uses password control")
    replies.push(["fixture-secret"])
    var secret = tool.userInput({ operation: "secret", prompt: "Secret?" })
    ow.test.assert(af.decrypt(secret.answer), "fixture-secret", "Secret is encrypted on the server")
    replies.push([""])
    ow.test.assert(isUnDef(tool.userInput({ operation: "secret", prompt: "Empty?" }).answer), true, "Empty secret matches askEncrypt")
    replies.push([1])
    ow.test.assert(tool.userInput({ operation: "char", prompt: "Continue?", options: ["y", "n"] }).answer, "n", "Char resolves allowed value")
    replies.push([1])
    var choice = tool.userInput({ operation: "choose", prompt: "Pick", options: ["same", "same"], output: "index" })
    ow.test.assert(choice.selectedIndex, 1, "Duplicate labels preserve selected index")
    replies.push([[0, 2]])
    ow.test.assert(tool.userInput({ operation: "multiple", prompt: "Pick", options: ["a", "b", "c"], output: "index" }).answer.join(","), "0,2", "Multiple index output")
    replies.push(["value", 1, [0, 1]])
    var form = tool.userInput({ operation: "form", questions: [{name:"text"}, {name:"choice",type:"choose",options:["a","b"],output:"index"}, {name:"many",type:"multiple",options:["a","b"]}] })
    ow.test.assert(form.answers[0].name, "text", "Form retains named array")
    ow.test.assert(form.answers[1].answer, 1, "Form index output")
    ow.test.assert(form.answers[2].answer.join(","), "a,b", "Form choice values")
    replies.push([1, "free text", [0, 1]])
    var grouped = tool.question({questions:[{header:"one",question:"Choose",options:[{label:"a",description:"First"},{label:"b",description:"Second"}]},{header:"two",question:"Explain"},{header:"three",question:"Many",multiple:true,options:["a","b"]}]})
    ow.test.assert(grouped.answers.one, "b", "Question alias retains keyed answers")
    ow.test.assert(grouped.answers.two, "free text", "Question without options accepts text")
    ow.test.assert(requests[requests.length - 1].fields[0].descriptions[1], "Second", "Option descriptions reach browser")
    ow.test.assert(requests[requests.length - 1].fields.length, 3, "Grouped questions use one request")
    tool._inputFn = function() { throw new Error("Command cancelled") }
    ow.test.assert(tool.userInput({prompt:"Cancelled"}).indexOf("[ERROR]"), 0, "Cancellation returns tool error")
  }

  exports.testUserInput = function() {
    var tool = new MiniUtilsTool()
    tool._terminalInputLock = "mini-a-utils-input-test-" + genUUID()
    ;[0, false, "", "yes", ["yes"], { answer: "yes" }].forEach(function(value) {
      ow.test.assert(tool._withTerminalInput(function() { return value }) === value, true, "Terminal lock should preserve the input result")
    })
    var inputError = new Error("Input failed"), caughtError
    try { tool._withTerminalInput(function() { throw inputError }) } catch(e) { caughtError = e }
    ow.test.assert(caughtError === inputError, true, "Terminal lock should propagate input errors")
    var originals = {
      _ask              : tool._ask,
      _askEncrypt       : tool._askEncrypt,
      _ask1             : tool._ask1,
      _askChoose        : tool._askChoose,
      _askChooseMultiple: tool._askChooseMultiple,
      _askStruct        : tool._askStruct
    }

    try {
      tool._askChoose = function() {
        return tool._withTerminalInput(function() { return 0 })
      }
      var confirmation = tool.question({ questions: [{ question: "Commit?", options: ["yes", "edit", "cancel"] }] })
      ow.test.assert(stringify(confirmation, __, ""), '{"answers":{"q1":"yes"}}', "First terminal choice should reach the model as yes")
      tool._ask = function(prompt, mask) {
        return "plain:" + prompt + ":" + (isDef(mask) ? mask : "")
      }
      tool._askEncrypt = function(prompt) {
        return "secret:" + prompt
      }
      tool._ask1 = function(prompt, options) {
        return String(options[0])
      }
      tool._askChoose = function(prompt, options, max, help) {
        return 1
      }
      tool._askChooseMultiple = function(prompt, options, max, help) {
        return [ options[0], options[2] ]
      }
      tool._askStruct = function(questions) {
        return questions.map(function(question) {
          return { name: question.name, answer: "value-for-" + question.name }
        })
      }

      var askResult = tool.userInput({ operation: "ask", prompt: "Name?", mask: "*" })
      ow.test.assert(askResult.answer === "plain:Name?:*", true, "Should call ask for plain questions")

      var secretResult = tool.userInput({ operation: "secret", prompt: "Password?" })
      ow.test.assert(secretResult.answer === "secret:Password?", true, "Should call askEncrypt for secret questions")

      var charResult = tool.userInput({ operation: "char", prompt: "Continue?", options: ["y", "n"] })
      ow.test.assert(charResult.answer === "y", true, "Should call ask1 for char questions")

      var chooseResult = tool.userInput({ operation: "choose", prompt: "Pick one", options: ["alpha", "beta", "gamma"] })
      ow.test.assert(chooseResult.selectedIndex === 1, true, "Should expose selected index for choose")
      ow.test.assert(chooseResult.answer === "beta", true, "Should return selected value for choose")

      var chooseIndexResult = tool.userInput({ operation: "choose", prompt: "Pick one", options: ["alpha", "beta"], output: "index" })
      ow.test.assert(chooseIndexResult.answer === 1, true, "Should support index output for choose")

      var multipleResult = tool.userInput({ operation: "multiple", prompt: "Pick many", options: ["a", "b", "c"] })
      ow.test.assert(isArray(multipleResult.answer), true, "Should return array for multiple")
      ow.test.assert(multipleResult.answer.join(",") === "a,c", true, "Should return selected values for multiple")

      var multipleIndexResult = tool.userInput({ operation: "multiple", prompt: "Pick many", options: ["a", "b", "c"], output: "index" })
      ow.test.assert(multipleIndexResult.answer.join(",") === "0,2", true, "Should support index output for multiple")

      var structResult = tool.userInput({
        operation: "struct",
        questions: [
          { name: "username", prompt: "Username" },
          { name: "role", prompt: "Role", type: "choose", options: ["dev", "ops"] }
        ]
      })
      ow.test.assert(isArray(structResult.answers), true, "Should return askStruct answers")
      ow.test.assert(structResult.answers[0].name === "username", true, "Should preserve askStruct answer names")

      var invalidResult = tool.userInput({ operation: "choose", prompt: "Pick one" })
      ow.test.assert(isString(invalidResult) && invalidResult.indexOf("[ERROR]") === 0, true, "Should validate required options")
    } finally {
      tool._ask = originals._ask
      tool._askEncrypt = originals._askEncrypt
      tool._ask1 = originals._ask1
      tool._askChoose = originals._askChoose
      tool._askChooseMultiple = originals._askChooseMultiple
      tool._askStruct = originals._askStruct
    }
  }

  exports.testShowMessageAcceptsPromptAlias = function() {
    var tool = new MiniUtilsTool()
    var originalPrint = print
    var originalPrintErr = printErr

    try {
      print = function() {}
      printErr = function() {}

      var result = tool.showMessage({ prompt: "Compatibility alias message", level: "info" })
      ow.test.assert(isMap(result), true, "Should return a result map for prompt alias")
      ow.test.assert(result.displayed === true, true, "Should render output when prompt alias is provided")
      ow.test.assert(isUnDef(result.message), true, "Model-facing result should not repeat the displayed message")
    } finally {
      print = originalPrint
      printErr = originalPrintErr
    }
  }

  exports.testDisplayEventPayloadsAvoidDirectRendering = function() {
    var events = []
    var originalPrint = print
    var originalPrintErr = printErr
    var originalPrintChartArray = printChartArray
    try {
      print = function() { throw new Error("display event mode must not print directly") }
      printErr = print
      printChartArray = function() { return "chart" }
      var tool = new MiniUtilsTool({ useasciiviz: true, displayEventFn: function(event) { events.push(event) } })
      var messageResult = tool.showMessage({ message: "Private status", level: "success", title: "Status" })
      var chartResult = tool.printChart({ type: "line", data: [1, 2], title: "Trend" })
      ow.test.assert(events.length === 2, true, "Should emit one display event per display tool call")
      ow.test.assert(events[0].kind === "message" && events[0].message === "Private status", true, "Message event should carry declarative data")
      ow.test.assert(events[1].kind === "chart" && events[1].title === "Trend", true, "Chart event should carry declarative data")
      ow.test.assert(isUnDef(messageResult.message) && chartResult.type === "line", true, "Acknowledgements should remain compact")
    } finally {
      print = originalPrint
      printErr = originalPrintErr
      printChartArray = originalPrintChartArray
    }
  }

  // Cover new renderer forwarding and reject executable dashboard widgets before dispatch.
  exports.testCategoryChartsAndDashboards = function() {
    ow.loadFormat()
    var names = { pie: "printPie", donut: "printDonut", stackedBar: "printStackedBar", stackedColumns: "printStackedColumns", divergingBars: "printDivergingBars", treemap: "printTreemap", dashboard: "printDashboard" }
    var originals = {}, received, calls = 0
    var tool = new MiniUtilsTool({ useasciiviz: true })
    try {
      Object.keys(names).forEach(function(type) {
        var name = names[type]
        originals[name] = ow.format[name]
        ow.format[name] = function(data, options) { calls++; received = { data: data, options: options }; return "RENDERED" }
        var data = type === "dashboard" ? [[{ type: "stackedBar", data: { A: 2 }, span: 2 }]] : { A: 2 }
        ow.test.assert(tool.renderChart({ type: type, data: data, options: { width: 40 } }), "RENDERED", "New types render through shared path")
        ow.test.assert(received.options.width, 40, "Options reach renderer")
        if (type === "dashboard") ow.test.assert(received.data[0][0].type, "stackedBar", "Widget casing matches OpenAF")
      })
      var before = calls
      var rejectedTypes = ["func", "chart", "bar", "area", "dashboard", "unknown"]
      rejectedTypes.forEach(function(type) {
        ow.test.assert(tool.renderChart({ type: "dashboard", data: [{ type: type, data: "danger()" }] }).indexOf("[ERROR]"), 0, "Unsafe widgets rejected")
      })
      var invalidData = [[], [[]], [{ type: "text", data: "x", span: 0 }], [{ type: "text", data: function() {} }], [[{ type: "text", data: "x" }], {}]]
      invalidData.forEach(function(data) {
        ow.test.assert(tool.renderChart({ type: "dashboard", data: data }).indexOf("[ERROR]"), 0, "Invalid dashboard rejected")
      })
      ow.test.assert(tool.renderChart({ type: "dashboard", data: [{ type: "text", data: "x" }], options: { columns: 0 } }).indexOf("[ERROR]"), 0, "Invalid dimensions rejected")
      ow.test.assert(calls, before, "Rejected dashboards never reach OpenAF")
      ow.format.printPie = __
      ow.test.assert(tool.renderChart({ type: "pie", data: [1] }).indexOf("Update OpenAF") > 0, true, "Missing renderer has actionable error")
    } finally {
      Object.keys(originals).forEach(function(name) { ow.format[name] = originals[name] })
    }
  }

  exports.testRenderChartDoesNotDisplay = function() {
    var events = [], received, originalPrint = print, prints = []
    var tool = new MiniUtilsTool({ useasciiviz: true,
      displayEventFn: function(event) { events.push(event) },
      chartRenderer: function(data, unit, width) { received = width; return "CHART" }
    })
    try {
      print = function(value) { prints.push(value) }
      var chart = tool.renderChart({ data: [1, 2], title: "Trend", options: { width: 40 } })
      ow.test.assert(chart.indexOf("Trend") >= 0 && chart.indexOf("CHART") >= 0, true, "Non-printing renderer includes title and chart")
      ow.test.assert(received, 40, "Renderer forwards width")
      ow.test.assert(prints.length + events.length, 0, "Rendering must neither print nor emit display events")
      ow.test.assert(tool.renderChart({ type: "unknown" }).indexOf("[ERROR]"), 0, "Unknown charts preserve validation errors")
      ow.test.assert(new MiniUtilsTool().renderChart({ data: [1] }).indexOf("[ERROR]"), 0, "Rendering retains opt-in guard")
    } finally { print = originalPrint }
  }

  // Validate chart colors against Jansi even when the test runner has no terminal.
  exports.testBarChartAnsiColors = function() {
    var originalFlag = __ansiColorFlag
    var originalConsole = __conConsole
    var tool = new MiniUtilsTool({ useasciiviz: true })
    try {
      __ansiColorFlag = true
      __conConsole = true
      var aliases = { b: "BLUE", r: "RED", g: "GREEN", c: "CYAN", m: "MAGENTA", y: "YELLOW", k: "BLACK", w: "WHITE" }
      Object.keys(aliases).forEach(function(alias) {
        var render = function(color) {
          return tool.renderChart({ type: "bars", data: [{ value: 54, label: "Sample", color: color }], options: { width: 40 } })
        }
        var expected = render(aliases[alias])
        ow.test.assert(expected.indexOf("\x1b[") >= 0, true, "Test exercises ANSI escape generation")
        ow.test.assert(render(alias), expected, "Shorthand matches the full ANSI color name")
        ow.test.assert(render(" " + alias.toUpperCase() + " "), expected, "Shorthand ignores case and surrounding whitespace")
      })
      var styled = tool.renderChart({ type: "bars", data: [{ value: 54, color: "BOLD,BLUE" }], options: { width: 40 } })
      ow.test.assert(styled.indexOf("[ERROR]"), -1, "Existing ANSI styles remain supported")
      var invalid = tool.renderChart({ type: "bars", data: [{ value: 54, color: "invalid-color" }], options: { width: 40 } })
      ow.test.assert(invalid.indexOf("[ERROR]"), 0, "Unknown colors retain an actionable renderer error")
    } finally {
      __ansiColorFlag = originalFlag
      __conConsole = originalConsole
    }
  }

  exports.testPrintChartUsesArrayRenderer = function() {
    var received
    try {
      var renderer = function(data, unit, width, height, max, min, options) {
        received = { data: data, unit: unit, width: width, height: height, max: max, min: min, options: options }
        return "chart-array-output"
      }

      var tool = new MiniUtilsTool({ useasciiviz: true, chartRenderer: renderer })
      var result = tool.printChart({
        type: "line",
        data: [1.25, 2.5],
        options: { unit: "dec2", width: 42, height: 9, min: 1, max: 3, colors: ["GREEN"] }
      })

      ow.test.assert(isMap(result) && result.displayed === true, true, "Line chart should be displayed")
      ow.test.assert(isMap(received), true, "Line chart should use printChartArray when available")
      ow.test.assert(stringify(received.data) === stringify([1.25, 2.5]), true, "printChartArray should receive the chart data")
      ow.test.assert(received.unit === "dec2", true, "printChartArray should receive the requested unit")
      ow.test.assert(received.width === 42 && received.height === 9, true, "printChartArray should receive the requested dimensions")
      ow.test.assert(received.min === 1 && received.max === 3, true, "printChartArray should receive the requested bounds")
      ow.test.assert(received.options.colors[0] === "GREEN", true, "printChartArray should receive renderer options")
    } finally {}
  }

  exports.testPrintChartNormalizesObjectPointsAndLabels = function() {
    var received
    try {
      var renderer = function(data, unit, width, height, max, min, options) {
        received = { data: data, unit: unit, options: options }
        return "chart-array-output"
      }

      var tool = new MiniUtilsTool({ useasciiviz: true, chartRenderer: renderer })
      var result = tool.printChart({
        type: "line",
        data: [{ x: 1, y: 10 }, { x: 2, y: 25 }, { x: 3, y: 15 }],
        title: "Sample Chart",
        xlabel: "Time",
        ylabel: "Value"
      })

      ow.test.assert(isMap(result) && result.displayed === true, true, "Line chart should be displayed")
      ow.test.assert(isMap(received), true, "printChartArray should be called")
      ow.test.assert(stringify(received.data) === stringify([10, 25, 15]), true, "printChartArray should receive normalized numeric array")
      ow.test.assert(received.options.xLabel === "Time", true, "xlabel should be mapped to options.xLabel")
      ow.test.assert(received.options.yLabel === "Value", true, "ylabel should be mapped to options.yLabel")
    } finally {}
  }

  exports.testPrintChartMultiSeriesObjects = function() {
    var received
    try {
      var renderer = function(data, unit, width, height, max, min, options) {
        received = { data: data, unit: unit, options: options }
        return "chart-array-output"
      }

      var tool = new MiniUtilsTool({ useasciiviz: true, chartRenderer: renderer })
      var result = tool.printChart({
        type: "line",
        data: [
          { date: "09-07", max: 24.3, min: 18.7 },
          { date: "09-08", max: 23.6, min: 18.4 }
        ],
        title: "Temperature Forecast",
        x_axis: "Date",
        y_axis: "Temperature (°C)"
      })

      ow.test.assert(isMap(result) && result.displayed === true, true, "Line chart should be displayed")
      ow.test.assert(isMap(received), true, "printChartArray should be called")
      ow.test.assert(received.data.length === 2, true, "Should extract 2 series (max and min)")
      ow.test.assert(stringify(received.data[0]) === stringify([24.3, 23.6]), true, "Series 0 should be max")
      ow.test.assert(stringify(received.data[1]) === stringify([18.7, 18.4]), true, "Series 1 should be min")
      ow.test.assert(stringify(received.options.seriesLabels) === stringify(["max", "min"]), true, "seriesLabels should be ['max', 'min']")
      ow.test.assert(received.options.xLabel === "Date", true, "x_axis should be mapped to options.xLabel")
      ow.test.assert(received.options.yLabel === "Temperature (°C)", true, "y_axis should be mapped to options.yLabel")
    } finally {}
  }

  exports.testPathSecurity = function() {
    var testDir = createTestDir()
    var outsideDir = createTestDir()
    try {
      io.writeFileString(outsideDir + java.io.File.separator + "outside.txt", "outside")

      var tool = new MiniUtilsTool(testDir)

      // Test reading file outside root
      var absolutePath = outsideDir + java.io.File.separator + "outside.txt"
      var result1 = tool.readFile({ path: absolutePath })
      ow.test.assert(isString(result1) && result1.indexOf("[ERROR]") === 0, true, "Should block access outside root")

      // Test path traversal attempt
      var result2 = tool.readFile({ path: "../../etc/passwd" })
      ow.test.assert(isString(result2) && result2.indexOf("[ERROR]") === 0, true, "Should block path traversal")

      // Test listing outside root
      var result3 = tool.listDirectory({ path: absolutePath })
      ow.test.assert(isString(result3) && result3.indexOf("[ERROR]") === 0, true, "Should block listing outside root")
    } finally {
      cleanupTestDir(testDir)
      cleanupTestDir(outsideDir)
    }
  }

  exports.testMarkdownFiles = function() {
    var testDir = createTestDir()
    try {
      io.writeFileString(testDir + java.io.File.separator + "README.md", "# Intro\nLine 2")
      io.writeFileString(testDir + java.io.File.separator + "notes.txt", "not markdown")
      io.mkdir(testDir + java.io.File.separator + "docs")
      io.writeFileString(testDir + java.io.File.separator + "docs" + java.io.File.separator + "guide.md", "Guide title\nSearch Me")

      var tool = new MiniUtilsTool(testDir)

      var listResult = tool.markdownFiles({ operation: "list" })
      ow.test.assert(isArray(listResult), true, "Markdown list should return array")
      ow.test.assert(listResult.length === 2, true, "Markdown list should include only *.md files")

      var searchResult = tool.markdownFiles({ operation: "search", pattern: "search me" })
      ow.test.assert(isArray(searchResult), true, "Markdown search should return array")
      ow.test.assert(searchResult.length === 1, true, "Markdown search should find content in markdown files")
      ow.test.assert(searchResult[0].relativePath === "docs" + java.io.File.separator + "guide.md", true, "Markdown search should point to markdown file")

      var readLineResult = tool.markdownFiles({ operation: "read", path: "README.md", lineStart: 2, maxLines: 1 })
      ow.test.assert(isMap(readLineResult), true, "Markdown read should return file map")
      ow.test.assert(String(readLineResult.content).trim() === "Line 2", true, "Markdown read should support line window")

      var readFullResult = tool.markdownFiles({ operation: "read", path: "README.md" })
      ow.test.assert(readFullResult.content.indexOf("# Intro") >= 0, true, "Markdown read should support full file")

      var readNonMarkdown = tool.markdownFiles({ operation: "read", path: "notes.txt" })
      ow.test.assert(isString(readNonMarkdown) && readNonMarkdown.indexOf("[ERROR]") === 0, true, "Markdown read should reject non-md files")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testSkills = function() {
    var testDir = createTestDir()
    var skillsDir = createTestDir()
    try {
      io.writeFileString(skillsDir + java.io.File.separator + "summarize.md", "Summarize {{arg1}} with {{args}}")
      io.mkdir(skillsDir + java.io.File.separator + "planner")
      io.writeFileString(
        skillsDir + java.io.File.separator + "planner" + java.io.File.separator + "context.md",
        "Planner reference for {{arg1}}"
      )
      io.writeFileString(
        skillsDir + java.io.File.separator + "planner" + java.io.File.separator + "SKILL.md",
        "---\ndescription: Build a practical plan\n---\nPlan for {{arg1}}\n\nSee [context](context.md)"
      )
      io.mkdir(skillsDir + java.io.File.separator + "archived.disabled")
      io.writeFileString(
        skillsDir + java.io.File.separator + "archived.disabled" + java.io.File.separator + "SKILL.md",
        "---\ndescription: Should stay hidden\n---\nDo not load"
      )

      var tool = new MiniUtilsTool({ root: testDir, skillsroots: [skillsDir] })

      var listResult = tool.skills({ operation: "list" })
      ow.test.assert(isMap(listResult), true, "Skills list should return object")
      var listedNames = isArray(listResult.skills) ? listResult.skills.map(function(entry) { return entry.name }) : []
      ow.test.assert(listedNames.indexOf("planner") >= 0, true, "Skills list should include folder skills")
      ow.test.assert(listedNames.indexOf("summarize") >= 0, true, "Skills list should include file skills")
      ow.test.assert(listedNames.indexOf("archived.disabled") < 0, true, "Skills list should ignore folders ending with .disabled")

      var searchResult = tool.skills({ operation: "search", query: "plan" })
      ow.test.assert(searchResult.count === 1, true, "Skills search should filter skills")
      ow.test.assert(searchResult.skills[0].name === "planner", true, "Skills search should find planner")

      var readResult = tool.skills({ operation: "read", name: "planner" })
      ow.test.assert(isMap(readResult), true, "Skills read should return object")
      ow.test.assert(isString(readResult.content) && readResult.content.indexOf("Plan for") >= 0, true, "Skills read should include template content")
      ow.test.assert(readResult.templatePath.indexOf("SKILL.md") >= 0, true, "Skills read should include source template path")
      ow.test.assert(isArray(readResult.referencedFiles) && readResult.referencedFiles.length === 1, true, "Skills read should report referenced files")
      ow.test.assert(readResult.referencedFiles[0].path.indexOf("context.md") >= 0, true, "Skills read should report referenced file path")

      var renderResult = tool.skills({ operation: "render", name: "summarize", args: "\"release notes\" quickly" })
      ow.test.assert(isMap(renderResult), true, "Skills render should return object")
      ow.test.assert(renderResult.rendered.indexOf("release notes") >= 0, true, "Skills render should replace arg placeholders")
      ow.test.assert(renderResult.rendered.indexOf("quickly") >= 0, true, "Skills render should preserve full args")

      var useAliasResult = tool.skills({ operation: "use", name: "planner", argv: ["Q1 roadmap"] })
      ow.test.assert(useAliasResult.rendered.indexOf("Q1 roadmap") >= 0, true, "Skills use alias should render with argv")
      ow.test.assert(useAliasResult.rendered.indexOf("Planner reference for Q1 roadmap") >= 0, true, "Skills render should include markdown references")

      var invokeResult = tool.skills({ operation: "invoke", name: "planner", argv: ["Q1 roadmap", "FY26"] })
      ow.test.assert(isMap(invokeResult), true, "Skills invoke should return object")
      ow.test.assert(invokeResult.invocation === "$planner \"Q1 roadmap\" FY26", true, "Skills invoke should return canonical skill invocation")
      ow.test.assert(invokeResult.slashCommand === "/planner \"Q1 roadmap\" FY26", true, "Skills invoke should return canonical slash invocation")
      ow.test.assert(invokeResult.rendered.indexOf("Q1 roadmap") >= 0, true, "Skills invoke should render with argv")
    } finally {
      cleanupTestDir(testDir)
      cleanupTestDir(skillsDir)
    }
  }

  exports.testBundledSkillRootsAndOverrides = function() {
    var dir = String(createTestDir())
    try {
      var roots = ["user", "extra", "plugin", "bundle"]
      roots.forEach(function(root) {
        io.mkdir(dir + "/" + root); io.mkdir(dir + "/" + root + "/same")
        io.writeFileString(dir + "/" + root + "/same/SKILL.md", "---\ndescription: collision fixture\n---\n" + root)
      })
      io.mkdir(dir + "/bundle/hidden.disabled")
      io.writeFileString(dir + "/bundle/hidden.disabled/SKILL.md", "Hidden")
      var options = { skillsroot: dir + "/user", skillsroots: [dir + "/extra"], pluginskillsroots: [dir + "/plugin"], bundledskillsroot: dir + "/bundle" }
      var tool = new MiniUtilsTool(options), events = []
      tool._skillCollisionFn = function(event) { events.push(event) }
      ow.test.assert(tool._listSkills({}).length, 1, "Disabled bundle folder excluded and duplicate names collapse")
      ow.test.assert(events.length, 3, "Every shadowed source reported")
      ow.test.assert(events[2].winner, dir + "/user/same/SKILL.md", "User root wins")
      ow.test.assert(events[2].ignored, dir + "/bundle/same/SKILL.md", "Bundle loser identified")
      ow.test.assert(__miniASkillEventMessage(merge({state: "collision"}, events[2]), false).indexOf(events[2].winner) >= 0, true, "Visible diagnostic includes winner")
      var plugin = new MiniUtilsTool({ skillsroot: dir + "/plugin", bundledskillsroot: dir + "/bundle" })
      ow.test.assert(plugin.skills({ operation: "render", name: "same" }).rendered, "plugin", "Plugin precedes bundle")
      var dedup = new MiniUtilsTool({ skillsroot: dir + "/bundle", bundledskillsroot: dir + "/bundle/../bundle" })
      ow.test.assert(dedup._skillsRoots.length, 1, "Canonical bundle roots deduplicate")
      io.writeFileString(dir + "/bundle/same/SKILL.md", "Read @secret.md")
      io.writeFileString(dir + "/secret.md", "PRIVATE_REFERENCE")
      java.nio.file.Files.createSymbolicLink(new java.io.File(dir + "/bundle/same/secret.md").toPath(), new java.io.File(dir + "/secret.md").toPath())
      var denied = new MiniUtilsTool({ skillsroot: dir + "/bundle", fileallow: [dir + "/bundle"] })
      denied._skillRuntime = new MiniASkillRuntime({})
      var result = denied.skills({ operation: "read", name: "same", reference: "secret.md" })
      ow.test.assert(stringify(result).indexOf("PRIVATE_REFERENCE") < 0, true, "Denied supporting reference never leaks")
      ow.test.assert(isString(result) || isDef(result.error), true, "Denied reference returns a failure")
    } finally { cleanupTestDir(dir) }
  }

  exports.testSkillsDefaultRoots = function() {
    var testDir = createTestDir()
    var fakeHome = createTestDir()
    var sep = java.io.File.separator
    var originalHome = java.lang.System.getProperty("user.home")
    try {
      var defaultSkillsDir = fakeHome + sep + ".openaf-mini-a" + sep + "skills"
      io.mkdir(defaultSkillsDir)
      io.mkdir(defaultSkillsDir + sep + "humanizer")
      io.writeFileString(
        defaultSkillsDir + sep + "humanizer" + sep + "SKILL.md",
        "---\ndescription: make text sound natural\n---\nHumanize {{arg1}}"
      )

      java.lang.System.setProperty("user.home", fakeHome)
      var tool = new MiniUtilsTool({ root: testDir })
      var listResult = tool.skills({ operation: "list" })
      var listedNames = isArray(listResult.skills) ? listResult.skills.map(function(entry) { return entry.name }) : []
      ow.test.assert(listedNames.indexOf("humanizer") >= 0, true, "Skills list should discover default ~/.openaf-mini-a/skills root")
    } finally {
      if (isDef(originalHome)) java.lang.System.setProperty("user.home", String(originalHome))
      cleanupTestDir(testDir)
      cleanupTestDir(fakeHome)
    }
  }

  exports.testMetadata = function() {
    var metadata = MiniUtilsTool.getMetadataByFn()
    ow.test.assert(isMap(metadata), true, "Should return metadata map")
    ow.test.assert(isDef(metadata.init), true, "Should include init metadata")
    ow.test.assert(isDef(metadata.filesystemQuery), true, "Should include filesystemQuery metadata")
    ow.test.assert(isDef(metadata.filesystemModify), true, "Should include filesystemModify metadata")
    ow.test.assert(isDef(metadata.markdownFiles), true, "Should include markdownFiles metadata")
    ow.test.assert(isDef(metadata.skills), true, "Should include skills metadata")
    ow.test.assert(isDef(metadata.mathematics), true, "Should include mathematics metadata")
    ow.test.assert(isDef(metadata.timeUtilities), true, "Should include timeUtilities metadata")
    ow.test.assert(isDef(metadata.userInput), true, "Should include userInput metadata")
    ow.test.assert(isDef(metadata.read), true, "Should include read alias metadata")
    ow.test.assert(isDef(metadata.glob), true, "Should include glob alias metadata")
    ow.test.assert(isDef(metadata.grep), true, "Should include grep alias metadata")
    ow.test.assert(isDef(metadata.webfetch), true, "Should include webfetch alias metadata")
    ow.test.assert(isDef(metadata.question), true, "Should include question alias metadata")
    ow.test.assert(isDef(metadata.skill), true, "Should include skill alias metadata")
    ow.test.assert(isDef(metadata.todowrite), true, "Should include todowrite alias metadata")
    ow.test.assert(isDef(metadata.apply_patch), true, "Should include apply_patch metadata")

    var methods = MiniUtilsTool.getExposedMethodNames()
    ow.test.assert(isArray(methods), true, "Should return method names array")
    ow.test.assert(methods.indexOf("init") >= 0, true, "Should include init method")
    ow.test.assert(methods.indexOf("filesystemQuery") >= 0, true, "Should include filesystemQuery method")
    ow.test.assert(methods.indexOf("filesystemModify") >= 0, true, "Should include filesystemModify method")
    ow.test.assert(methods.indexOf("markdownFiles") >= 0, true, "Should include markdownFiles method")
    ow.test.assert(methods.indexOf("skills") >= 0, true, "Should include skills method")
    ow.test.assert(methods.indexOf("mathematics") >= 0, true, "Should include mathematics method")
    ow.test.assert(methods.indexOf("timeUtilities") >= 0, true, "Should include timeUtilities method")
    ow.test.assert(methods.indexOf("userInput") >= 0, true, "Should include userInput method")
    ow.test.assert(methods.indexOf("read") >= 0, true, "Should include read alias method")
    ow.test.assert(methods.indexOf("grep") >= 0, true, "Should include grep alias method")
    ow.test.assert(methods.indexOf("webfetch") >= 0, true, "Should include webfetch alias method")
    ow.test.assert(methods.indexOf("memoryStore") >= 0, true, "Should include memoryStore method")
    ow.test.assert(methods.indexOf("todoList") >= 0, true, "Should include todoList method")
    ow.test.assert(methods.indexOf("kvStore") === -1, true, "Should not include kvStore method")

    var queryOps = metadata.filesystemQuery.inputSchema.properties.operation.enum || []
    ow.test.assert(queryOps.indexOf("glob") >= 0, true, "Should include glob operation in filesystemQuery")
    var modifyOps = metadata.filesystemModify.inputSchema.properties.operation.enum || []
    ow.test.assert(modifyOps.indexOf("edit") >= 0, true, "Should include edit operation in filesystemModify")
    var textOps = metadata.textUtilities.inputSchema.properties.operation.enum || []
    ow.test.assert(textOps.indexOf("webfetch") >= 0, true, "Should include webfetch operation in textUtilities")
    ow.test.assert(textOps.indexOf("json-to-toon") >= 0, true, "Should include json-to-toon operation in textUtilities")
    var validationOps = metadata.validationUtilities.inputSchema.properties.operation.enum || []
    ow.test.assert(validationOps.indexOf("validate-toon") >= 0, true, "Should include validate-toon operation in validationUtilities")
    ow.test.assert(isUnDef(metadata.kvStore), true, "Should not include kvStore metadata")
    var memoryOps = metadata.memoryStore.inputSchema.properties.operation.enum || []
    ow.test.assert(memoryOps.indexOf("set") >= 0, true, "Should include set operation in memoryStore")
    var todoOps = metadata.todoList.inputSchema.properties.operation.enum || []
    ow.test.assert(todoOps.indexOf("write") >= 0, true, "Should include write operation in todoList")
    var userInputOps = metadata.userInput.inputSchema.properties.operation.enum || []
    ow.test.assert(userInputOps.indexOf("choose") >= 0, true, "Should include choose operation in userInput")
    ow.test.assert(userInputOps.indexOf("struct") >= 0, true, "Should include struct operation in userInput")
    var markdownOps = metadata.markdownFiles.inputSchema.properties.operation.enum || []
    ow.test.assert(markdownOps.indexOf("search") >= 0, true, "Should include search operation in markdownFiles")
    var skillOps = metadata.skills.inputSchema.properties.operation.enum || []
    ow.test.assert(skillOps.indexOf("render") >= 0, true, "Should include render operation in skills")
    ow.test.assert(skillOps.indexOf("invoke") >= 0, true, "Should include invoke operation in skills")
    var wikiOps = metadata.wiki.inputSchema.properties.operation.enum || []
    ow.test.assert(wikiOps.indexOf("tree") >= 0, true, "Should include tree operation in wiki")
    ow.test.assert(wikiOps.indexOf("browse") >= 0, true, "Should include browse operation in wiki")
    ow.test.assert(wikiOps.indexOf("backlinks") >= 0, true, "Should include backlinks operation in wiki")
    ow.test.assert(wikiOps.indexOf("move") >= 0, true, "Should include move operation in wiki")
  }

  exports.testWikiToolHierarchyOps = function() {
    var testDir = createTestDir()
    try {
      var wm = new MiniAWikiManager({ backend: "fs", root: testDir, access: "rw" })
      wm.write("index.md", { title: "Home" }, "# Home\n\nSee [Guides](guides/index.md).")
      wm.write("guides/index.md", { title: "Guides" }, "# Guides\n\nSee [Setup](setup.md).")
      wm.write("guides/setup.md", { title: "Setup" }, "# Setup")

      var tool = new MiniUtilsTool({ root: testDir, readwrite: true })
      tool._wikiManager = wm

      var tree = tool.wiki({ op: "tree", compact: true })
      ow.test.assert(isObject(tree), true, "tree op should return an object")
      ow.test.assert(tree.child_sections.some(function(s) { return s.path === "guides/" }), true, "tree should include child sections")

      var browse = tool.wiki({ operation: "browse", path: "guides/" })
      ow.test.assert(browse.nearest_index.path, "guides/index.md", "browse should return section index")

      var backlinks = tool.wiki({ operation: "backlinks", path: "guides/setup.md", compact: true })
      ow.test.assert(backlinks.count >= 1, true, "backlinks should find references")
    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testMathOpsZeroStatistics = function() {
    var tool = new MiniUtilsTool()
    var result = tool.mathematics({ operation: "statistics", values: [0, 0], metrics: ["sum", "mean", "median", "min", "max", "count", "unknown", "toString"] })
    ;["sum", "mean", "median", "min", "max"].forEach(function(metric) {
      ow.test.assert(result[metric], 0, "Selected zero-valued " + metric + " must be retained")
    })
    ow.test.assert(result.count, 2, "Count is retained")
    ow.test.assert(Object.keys(result).length, 6, "Only supported metrics are returned")
  }

  exports.testMathOpsUnitDimensions = function() {
    var tool = new MiniUtilsTool()
    ;[["m", "kg"], ["kg", "l"], ["ml", "cm"]].forEach(function(units) {
      var result = tool.mathematics({ operation: "convert-unit", value: 1, fromUnit: units[0], toUnit: units[1] })
      ow.test.assert(isString(result) && result.indexOf("[ERROR]") === 0, true, "Incompatible dimensions must fail")
    })
    ow.test.assert(tool.mathematics({ operation: "convert", value: 0, fromUnit: "KG", toUnit: "g" }).result, 0, "Zero and case normalization remain supported")
    ow.test.assert(tool.mathematics({ operation: "convert-unit", value: 2, fromUnit: "gal", toUnit: "l" }).result, 7.57082, "Volume conversion remains supported")
    ow.test.assert(tool.mathematics({ operation: "convert-unit", value: 1, fromUnit: "toString", toUnit: "m" }), "[ERROR] Unknown unit", "Inherited properties are not units")
  }

  exports.testMathOpsRandomZeroParameters = function() {
    var tool = new MiniUtilsTool()
    var integer = tool.mathematics({ operation: "random", type: "integer", min: 0, max: 0, seed: 1 })
    ow.test.assert(integer.max, 0, "Explicit zero maximum must not default to 100")
    ow.test.assert(integer.value, 0, "Singleton zero range returns zero")
    var sequence = tool.mathematics({ operation: "random", type: "sequence", start: -2, end: 0, seed: 1 })
    ow.test.assert(sequence.end, 0, "Explicit zero end must not default to 10")
    ow.test.assert(sequence.sequence.sort(function(a,b) { return a-b }), [-2, -1, 0], "Sequence stays inside the requested interval")
    ;[0, 1].forEach(function(probability) {
      var result = tool.mathematics({ operation: "random", type: "boolean", count: 20, probabilityTrue: probability, seed: 1 })
      ow.test.assert(result.probabilityTrue, probability, "Explicit probability is retained")
      ow.test.assert(result.values.every(function(value) { return value === (probability === 1) }), true, "Boundary probabilities are deterministic")
    })
    ow.test.assert(tool.mathematics({ operation: "random", type: "integer", seed: 1 }).max, 100, "Omitted maximum still defaults")
    ow.test.assert(tool.mathematics({ operation: "random", type: "sequence", seed: 1 }).end, 10, "Omitted end still defaults")
    ow.test.assert(tool.mathematics({ operation: "random", type: "boolean", seed: 1 }).probabilityTrue, 0.5, "Omitted probability still defaults")
  }

  exports.testMathOpsCalculate = function() {
    var tool = new MiniUtilsTool()

    // Test addition
    var result1 = tool.mathematics({ operation: "calculate", op: "add", values: [1, 2, 3, 4] })
    ow.test.assert(result1.result === 10, true, "Should add values correctly")

    // Test subtraction
    var result2 = tool.mathematics({ operation: "calculate", op: "subtract", values: [10, 3, 2] })
    ow.test.assert(result2.result === 5, true, "Should subtract values correctly")

    // Test multiplication
    var result3 = tool.mathematics({ operation: "calculate", op: "multiply", values: [2, 3, 4] })
    ow.test.assert(result3.result === 24, true, "Should multiply values correctly")

    // Test division
    var result4 = tool.mathematics({ operation: "calculate", op: "divide", values: [20, 2, 5] })
    ow.test.assert(result4.result === 2, true, "Should divide values correctly")

    // Test power
    var result5 = tool.mathematics({ operation: "calculate", op: "power", values: [2, 3] })
    ow.test.assert(result5.result === 8, true, "Should calculate power correctly")

    // Test square root
    var result6 = tool.mathematics({ operation: "calculate", op: "sqrt", values: [16] })
    ow.test.assert(result6.result === 4, true, "Should calculate square root correctly")

    // Test absolute value
    var result7 = tool.mathematics({ operation: "calculate", op: "abs", values: [-5] })
    ow.test.assert(result7.result === 5, true, "Should calculate absolute value correctly")

    // Test rounding
    var result8 = tool.mathematics({ operation: "calculate", op: "round", values: [3.7] })
    ow.test.assert(result8.result === 4, true, "Should round values correctly")

    // Test precision
    var result9 = tool.mathematics({ operation: "calculate", op: "divide", values: [10, 3], precision: 2 })
    ow.test.assert(result9.result === 3.33, true, "Should respect precision parameter")

    // Test empty values
    var result10 = tool.mathematics({ operation: "calculate", op: "add", values: [] })
    ow.test.assert(isString(result10) && result10.indexOf("[ERROR]") === 0, true, "Should error with empty values")

    // Test unknown operation
    var result11 = tool.mathematics({ operation: "calculate", op: "unknown", values: [1, 2] })
    ow.test.assert(isString(result11) && result11.indexOf("[ERROR]") === 0, true, "Should error with unknown operation")
  }

  exports.testMathOpsStatistics = function() {
    var tool = new MiniUtilsTool()

    // Test full statistics
    var result1 = tool.mathematics({ operation: "statistics", values: [1, 2, 3, 4, 5] })
    ow.test.assert(result1.count === 5, true, "Should calculate count correctly")
    ow.test.assert(result1.sum === 15, true, "Should calculate sum correctly")
    ow.test.assert(result1.mean === 3, true, "Should calculate mean correctly")
    ow.test.assert(result1.median === 3, true, "Should calculate median correctly")
    ow.test.assert(result1.min === 1, true, "Should calculate min correctly")
    ow.test.assert(result1.max === 5, true, "Should calculate max correctly")

    // Test median with even count
    var result2 = tool.mathematics({ operation: "statistics", values: [1, 2, 3, 4] })
    ow.test.assert(result2.median === 2.5, true, "Should calculate median correctly for even count")

    // Test specific metrics
    var result3 = tool.mathematics({ operation: "statistics", values: [10, 20, 30], metrics: ["mean", "max"] })
    ow.test.assert(result3.mean === 20, true, "Should include requested mean metric")
    ow.test.assert(result3.max === 30, true, "Should include requested max metric")
    ow.test.assert(isUnDef(result3.min), true, "Should not include unrequested min metric")

    // Test empty values
    var result4 = tool.mathematics({ operation: "statistics", values: [] })
    ow.test.assert(isString(result4) && result4.indexOf("[ERROR]") === 0, true, "Should error with empty values")
  }

  exports.testMathOpsConvert = function() {
    var tool = new MiniUtilsTool()

    // Test length conversion
    var result1 = tool.mathematics({ operation: "convert-unit", value: 1, fromUnit: "km", toUnit: "m" })
    ow.test.assert(result1.result === 1000, true, "Should convert km to m correctly")

    var result2 = tool.mathematics({ operation: "convert-unit", value: 100, fromUnit: "cm", toUnit: "m" })
    ow.test.assert(result2.result === 1, true, "Should convert cm to m correctly")

    // Test weight conversion
    var result3 = tool.mathematics({ operation: "convert-unit", value: 1, fromUnit: "kg", toUnit: "g" })
    ow.test.assert(result3.result === 1000, true, "Should convert kg to g correctly")

    // Test volume conversion
    var result4 = tool.mathematics({ operation: "convert-unit", value: 1, fromUnit: "l", toUnit: "ml" })
    ow.test.assert(result4.result === 1000, true, "Should convert l to ml correctly")

    // Test precision
    var result5 = tool.mathematics({ operation: "convert-unit", value: 1, fromUnit: "mi", toUnit: "km", precision: 2 })
    ow.test.assert(result5.result === 1.61, true, "Should respect precision in conversion")

    // Test unknown unit
    var result6 = tool.mathematics({ operation: "convert-unit", value: 1, fromUnit: "unknown", toUnit: "m" })
    ow.test.assert(isString(result6) && result6.indexOf("[ERROR]") === 0, true, "Should error with unknown unit")

    // Test convert alias
    var result7 = tool.mathematics({ operation: "convert", value: 1, fromUnit: "km", toUnit: "m" })
    ow.test.assert(result7.result === 1000, true, "Should support 'convert' operation alias")
  }

  exports.testMathOpsRandom = function() {
    var tool = new MiniUtilsTool()

    // Test random integer with seed (deterministic)
    var result1 = tool.mathematics({ operation: "random", type: "integer", min: 1, max: 10, seed: 12345 })
    ow.test.assert(isDef(result1.value), true, "Should generate random integer")
    ow.test.assert(result1.value >= 1 && result1.value <= 10, true, "Random integer should be in range")
    ow.test.assert(result1.seed === 12345, true, "Should include seed in result")

    // Test random integer without seed
    var result2 = tool.mathematics({ operation: "random", type: "integer", min: 0, max: 100 })
    ow.test.assert(result2.value >= 0 && result2.value <= 100, true, "Random integer should be in range")

    // Test random sequence
    var result3 = tool.mathematics({ operation: "random", type: "sequence", start: 1, end: 5, count: 3, seed: 67890 })
    ow.test.assert(isArray(result3.sequence), true, "Should return sequence array")
    ow.test.assert(result3.sequence.length === 3, true, "Should return requested count")

    // Test random choice
    var result4 = tool.mathematics({ operation: "random", type: "choice", items: ["a", "b", "c"], count: 2, seed: 11111 })
    ow.test.assert(isArray(result4.choices), true, "Should return choices array")
    ow.test.assert(result4.choices.length === 2, true, "Should return requested count of choices")

    // Test random choice with unique
    var result5 = tool.mathematics({ operation: "random", type: "choice", items: [1, 2, 3, 4, 5], count: 3, unique: true, seed: 22222 })
    ow.test.assert(result5.choices.length === 3, true, "Should return unique choices")
    var uniqueCheck = {}
    result5.choices.forEach(function(c) { uniqueCheck[c] = true })
    ow.test.assert(Object.keys(uniqueCheck).length === 3, true, "Choices should be unique")

    // Test random boolean
    var result6 = tool.mathematics({ operation: "random", type: "boolean", count: 10, probabilityTrue: 0.5, seed: 33333 })
    ow.test.assert(isArray(result6.values), true, "Should return boolean array")
    ow.test.assert(result6.values.length === 10, true, "Should return requested count of booleans")

    // Test random hex
    var result7 = tool.mathematics({ operation: "random", type: "hex", length: 16, seed: 44444 })
    ow.test.assert(isString(result7.value), true, "Should return hex string")
    ow.test.assert(result7.value.length === 16, true, "Hex string should have requested length")

    // Test random hex uppercase
    var result8 = tool.mathematics({ operation: "random", type: "hex", length: 8, uppercase: true, seed: 55555 })
    ow.test.assert(result8.value === result8.value.toUpperCase(), true, "Should generate uppercase hex")

    // Test error conditions
    var result9 = tool.mathematics({ operation: "random", type: "integer", min: 10, max: 5 })
    ow.test.assert(isString(result9) && result9.indexOf("[ERROR]") === 0, true, "Should error when min > max")

    var result10 = tool.mathematics({ operation: "random", type: "choice", items: [] })
    ow.test.assert(isString(result10) && result10.indexOf("[ERROR]") === 0, true, "Should error with empty items")

    var result11 = tool.mathematics({ operation: "random", type: "unknown" })
    ow.test.assert(isString(result11) && result11.indexOf("[ERROR]") === 0, true, "Should error with unknown type")
  }

  exports.testTimeOpsCurrentTime = function() {
    var tool = new MiniUtilsTool()

    // Test current time
    var result1 = tool.timeUtilities({ operation: "current-time" })
    ow.test.assert(isDef(result1.timezone), true, "Should return timezone")
    ow.test.assert(isDef(result1.iso8601), true, "Should return ISO8601 format")
    ow.test.assert(isDef(result1.formatted), true, "Should return formatted time")
    ow.test.assert(isDef(result1.date), true, "Should return date")
    ow.test.assert(isDef(result1.time), true, "Should return time")
    ow.test.assert(isDef(result1.unixEpochSeconds), true, "Should return unix epoch seconds")
    ow.test.assert(isDef(result1.unixEpochMilliseconds), true, "Should return unix epoch milliseconds")
    ow.test.assert(result1.unixEpochSeconds > 0, true, "Unix epoch should be positive")

    // Test with specific timezone
    var result2 = tool.timeUtilities({ operation: "current-time", timezone: "America/New_York" })
    ow.test.assert(result2.timezone === "America/New_York", true, "Should use specified timezone")

    // Test with custom format
    var result3 = tool.timeUtilities({ operation: "current-time", format: "yyyy-MM-dd" })
    ow.test.assert(isDef(result3.formatted), true, "Should format with custom pattern")
    ow.test.assert(result3.formatted.indexOf("-") > 0, true, "Formatted date should match pattern")

    // Test current alias
    var result4 = tool.timeUtilities({ operation: "current" })
    ow.test.assert(isDef(result4.iso8601), true, "Should support 'current' operation alias")
  }

  exports.testTimeOpsConvert = function() {
    var tool = new MiniUtilsTool()

    // Test timezone conversion
    var result1 = tool.timeUtilities({
      operation: "convert",
      targetTimezone: "Europe/London",
      sourceTimezone: "America/New_York"
    })
    ow.test.assert(isDef(result1.sourceTimezone), true, "Should return source timezone")
    ow.test.assert(isDef(result1.targetTimezone), true, "Should return target timezone")
    ow.test.assert(isDef(result1.sourceIso8601), true, "Should return source ISO8601")
    ow.test.assert(isDef(result1.targetIso8601), true, "Should return target ISO8601")
    ow.test.assert(result1.targetTimezone === "Europe/London", true, "Should convert to target timezone")

    // Test conversion with specific datetime
    var result2 = tool.timeUtilities({
      operation: "convert",
      datetime: "2024-01-01T12:00:00-05:00",
      targetTimezone: "UTC"
    })
    ow.test.assert(isDef(result2.targetIso8601), true, "Should convert specific datetime")

    // Test missing targetTimezone
    var result3 = tool.timeUtilities({ operation: "convert" })
    ow.test.assert(isString(result3) && result3.indexOf("[ERROR]") === 0, true, "Should error without targetTimezone")

    // Test timezone-convert alias
    var result4 = tool.timeUtilities({
      operation: "timezone-convert",
      targetTimezone: "UTC"
    })
    ow.test.assert(isDef(result4.targetIso8601), true, "Should support 'timezone-convert' operation alias")
  }

  exports.testTimeOpsSleep = function() {
    var tool = new MiniUtilsTool()

    // Test sleep
    var start = new Date().getTime()
    var result1 = tool.timeUtilities({ operation: "sleep", milliseconds: 100 })
    var elapsed = new Date().getTime() - start
    ow.test.assert(result1.sleptMilliseconds === 100, true, "Should return slept duration")
    ow.test.assert(elapsed >= 100, true, "Should actually sleep for requested duration")

    // Test negative sleep
    var result2 = tool.timeUtilities({ operation: "sleep", milliseconds: -1 })
    ow.test.assert(isString(result2) && result2.indexOf("[ERROR]") === 0, true, "Should error with negative milliseconds")
  }

  exports.testEncodingAndAdvancedParams = function() {
    var testDir = createTestDir()
    try {
      var tool = new MiniUtilsTool({ root: testDir, readwrite: true })

      // Test UTF-8 encoding (default)
      var utf8Content = "Hello UTF-8: こんにちは"
      tool.writeFile({ path: "utf8.txt", content: utf8Content })
      var result1 = tool.readFile({ path: "utf8.txt" })
      ow.test.assert(result1.content === utf8Content, true, "Should handle UTF-8 encoding")
      ow.test.assert(result1.encoding === "utf-8", true, "Should report UTF-8 encoding")

      // Test createMissingDirs (default true)
      var result2 = tool.writeFile({ path: "nested/deep/file.txt", content: "nested content" })
      ow.test.assert(isMap(result2), true, "Should create missing directories by default")
      ow.test.assert(io.fileExists(testDir + java.io.File.separator + "nested" + java.io.File.separator + "deep" + java.io.File.separator + "file.txt"), true, "File should exist in nested directory")

      // Test explicit createMissingDirs = true
      var result3 = tool.writeFile({ path: "another/nested/path/file.txt", content: "test", createMissingDirs: true })
      ow.test.assert(isMap(result3), true, "Should create missing directories when explicitly true")
      ow.test.assert(io.fileExists(testDir + java.io.File.separator + "another" + java.io.File.separator + "nested" + java.io.File.separator + "path" + java.io.File.separator + "file.txt"), true, "File should exist in nested directory")

      // Test contentLength in writeFile response
      var result4 = tool.writeFile({ path: "length.txt", content: "12345" })
      ow.test.assert(result4.contentLength === 5, true, "Should report content length")

      // Test append flag reporting
      var result5 = tool.writeFile({ path: "append-test.txt", content: "initial", append: false })
      ow.test.assert(result5.append === false, true, "Should report append=false")
      var result6 = tool.writeFile({ path: "append-test.txt", content: " more", append: true })
      ow.test.assert(result6.append === true, true, "Should report append=true")

    } finally {
      cleanupTestDir(testDir)
    }
  }

  exports.testMathOpsUnknownOperation = function() {
    var tool = new MiniUtilsTool()

    var result = tool.mathematics({ operation: "unknown-op" })
    ow.test.assert(isString(result) && result.indexOf("[ERROR]") === 0, true, "Should error with unknown operation")
  }

  exports.testStdUtilsCatalog = function() {
    var STD_ALIASES = ["read", "glob", "grep", "webfetch", "question", "skill", "todowrite", "apply_patch"]
    var all = MiniUtilsTool.getExposedMethodNames()

    STD_ALIASES.forEach(function(name) {
      ow.test.assert(all.indexOf(name) >= 0, true, "Alias '" + name + "' must be in exposed method names")
    })

    var stdVisible = ["init", "filesystemModify", "mathematics", "timeUtilities", "pathUtilities", "filesystemBatch", "validationUtilities", "systemInfo", "memoryStore", "showMessage", "markdownFiles", "wiki"].concat(STD_ALIASES)
    var stdMap = {}
    stdVisible.forEach(function(n) { stdMap[n] = true })
    var stdCatalog = all.filter(function(name) { return stdMap[name] === true })

    STD_ALIASES.forEach(function(name) {
      ow.test.assert(stdCatalog.indexOf(name) >= 0, true, "Std catalog must include alias '" + name + "'")
    })
    ow.test.assert(stdCatalog.indexOf("filesystemQuery") < 0, true, "Std catalog must not include filesystemQuery")
    ow.test.assert(stdCatalog.indexOf("userInput") < 0, true, "Std catalog must not include userInput")
    ow.test.assert(stdCatalog.indexOf("skills") < 0, true, "Std catalog must not include skills")
    ow.test.assert(stdCatalog.indexOf("todoList") < 0, true, "Std catalog must not include todoList")
  }

  exports.testLegacyCatalog = function() {
    var STD_ALIASES = ["read", "glob", "grep", "webfetch", "question", "skill", "todowrite", "apply_patch"]
    var all = MiniUtilsTool.getExposedMethodNames()

    var aliasSet = {}
    STD_ALIASES.forEach(function(n) { aliasSet[n] = true })
    var legacyCatalog = all.filter(function(name) { return aliasSet[name] !== true })

    ow.test.assert(legacyCatalog.indexOf("filesystemQuery") >= 0, true, "Legacy catalog must include filesystemQuery")
    ow.test.assert(legacyCatalog.indexOf("userInput") >= 0, true, "Legacy catalog must include userInput")
    ow.test.assert(legacyCatalog.indexOf("skills") >= 0, true, "Legacy catalog must include skills")
    ow.test.assert(legacyCatalog.indexOf("todoList") >= 0, true, "Legacy catalog must include todoList")

    STD_ALIASES.forEach(function(name) {
      ow.test.assert(legacyCatalog.indexOf(name) < 0, true, "Legacy catalog must not include alias '" + name + "'")
    })
  }

  exports.testConsoleSkillsCompletion = function() {
    var localOnly = __miniACompleteSkillsArgument(" su", ["summarize", "review"], false)
    ow.test.assert(localOnly.offset, 1, "Completion must preserve whitespace before the argument")
    ow.test.assert(stringify(localOnly.candidates), stringify(["summarize"]), "Local skill names should complete as /skills prefix filters")

    var withLibrary = __miniACompleteSkillsArgument("re", ["review", "search"], true)
    ow.test.assert(stringify(withLibrary.candidates), stringify(["read", "recommend", "related", "remote", "review"]), "Configured skill-library operations should be included and deduplicated")

    var afterSubcommand = __miniACompleteSkillsArgument("search doc", ["search-docs"], true)
    ow.test.assert(afterSubcommand.candidates.length, 0, "Free-form arguments after a skill operation must not be replaced")
  }
  exports.testFileAllowBoundary = function() {
    var root = String(java.nio.file.Files.createTempDirectory("mini-a-utils-fileallow-").toFile().getCanonicalPath())
    try {
      io.mkdir(root + "/allowed")
      io.writeFileString(root + "/allowed/ok.txt", "allowed")
      io.writeFileString(root + "/secret.txt", "secret")
      var tool = new MiniUtilsTool({ root: root, fileallow: [root + "/allowed"], readwrite: true })
      ow.test.assert(tool.readFile({path:"allowed/ok.txt"}).content, "allowed", "Allowed reads remain available")
      ow.test.assert(String(tool.readFile({path:"secret.txt"})).indexOf("fileallow") >= 0, true, "Outside reads are denied")
      ow.test.assert(String(tool.writeFile({path:"new.txt",content:"bad"})).indexOf("fileallow") >= 0, true, "Outside writes are denied")
      var listing = tool.listDirectory({path:"allowed",recursive:true})
      ow.test.assert(stringify(listing).indexOf("ok.txt") >= 0, true, "Allowed recursive listing works")
    } finally { io.rm(root) }
  }
})()
