// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/studio/wiki-studio-common.js"))
var wikiStudioConfig = function(args, base) {
  var home = WikiStudio.canonical(String(args.studiohome || (java.lang.System.getProperty("user.home") + "/.openaf-mini-a/wiki-studio")))
  WikiStudio.noLinks(home)
  WikiStudio.privateDir(home)

  // Parse JSON first because fromJSSLON can return JSON string arrays as text.
  var roots = args.studioallowroots
  if (isUnDef(roots) || roots === "") roots = []
  if (isString(roots)) {
    try {
      roots = JSON.parse(roots)
    } catch (e) {
      roots = af.fromJSSLON(roots)
    }
  }
  WikiStudio.assert(isArray(roots), 400, "invalid_config", "studioallowroots must be a JSON or SLON array")
  roots = roots.map(function(p) {
    WikiStudio.assert(isString(p) && p.trim().length > 0, 400, "invalid_config", "Each studioallowroots entry must be a directory path")
    WikiStudio.noLinks(p)
    var r = WikiStudio.canonical(p)

    // Accept the conventional /data volume as a parent while keeping other top-level directories restricted.
    var dedicated = r === "/data" || r.split("/").length > 2
    var system = /^\/(?:System|Library|Applications|etc|private\/etc|usr|bin|sbin|var|private\/var)(?:\/|$)/.test(r)
    WikiStudio.assert(dedicated && !system && !/(?:^|\/)\.[^/]+/.test(r), 400, "unsafe_allowroot", "Choose /data or a dedicated subdirectory as allowroot: " + r)
    WikiStudio.assert(new java.io.File(r).isDirectory(), 400, "unsafe_allowroot", "Allowroot must be an existing directory: " + r)
    WikiStudio.assert(!WikiStudio.inside(r, home), 400, "unsafe_allowroot", "Allowroot cannot be inside Studio home")
    return r
  })
  var listener = wikiStudioListener(args, "Wiki Studio", "STUDIO_TOKEN")
  var directories=[]
  if(args.studiosourcedirs) {
    try{directories=JSON.parse(String(args.studiosourcedirs))}catch(e){throw new Error("studiosourcedirs must be a JSON array")}
    WikiStudio.assert(isArray(directories)&&directories.length<=50,400,"invalid_config","Invalid source-directory allowlist")
    var seen={}
    directories=directories.map(function(d){WikiStudio.fields(d,["id","path"]);WikiStudio.name(d.id);WikiStudio.assert(!seen[d.id],400,"invalid_config","Duplicate directory ID");seen[d.id]=true;WikiStudio.noLinks(d.path);var path=WikiStudio.canonical(d.path);WikiStudio.assert(new java.io.File(path).isDirectory()&&!WikiStudio.inside(path,home)&&path.split("/").length>3&&!/(?:^|\/)\.[^/]+/.test(path),400,"invalid_config","Choose a dedicated visible source directory");return{id:d.id,path:path,identity:WikiStudio.identity(path)}})
  }
  // Keep quota arithmetic within the exact JavaScript integer range.
  var maxBatchBytes = Number(isDef(args.studiomaxbatchbytes) ? args.studiomaxbatchbytes : 268435456)
  WikiStudio.assert(maxBatchBytes >= 1 && maxBatchBytes <= 9007199254740991 && Math.floor(maxBatchBytes) === maxBatchBytes,
    400, "invalid_config", "studiomaxbatchbytes must be a positive safe integer")
  var maxSourceBytes = Number(isDef(args.studiomaxsourcebytes) ? args.studiomaxsourcebytes : 8388608)
  WikiStudio.assert(maxSourceBytes >= 1 && maxSourceBytes <= 9007199254740991 && Math.floor(maxSourceBytes) === maxSourceBytes,
    400, "invalid_config", "studiomaxsourcebytes must be a positive safe integer")
  var officeDefault = isDef(args.studiomaxsourcebytes) ? maxSourceBytes : 134217728
  var maxOfficeSourceBytes = Number(isDef(args.studiomaxofficesourcebytes) ? args.studiomaxofficesourcebytes : officeDefault)
  WikiStudio.assert(maxOfficeSourceBytes >= 1 && maxOfficeSourceBytes <= 9007199254740991 && Math.floor(maxOfficeSourceBytes) === maxOfficeSourceBytes,
    400, "invalid_config", "studiomaxofficesourcebytes must be a positive safe integer")
  var maxStageBytes = Number(isDef(args.studiomaxstagebytes) ? args.studiomaxstagebytes : 268435456)
  WikiStudio.assert(maxStageBytes >= 1 && maxStageBytes <= 9007199254740991 && Math.floor(maxStageBytes) === maxStageBytes,
    400, "invalid_config", "studiomaxstagebytes must be a positive safe integer")
  var c = { maxSourceBytes: maxSourceBytes, maxOfficeSourceBytes: maxOfficeSourceBytes, maxBatchBytes: maxBatchBytes, maxStageBytes: maxStageBytes, home: home, roots: roots, host: listener.host, origin: listener.origin, port: listener.port, token: listener.token, openBrowser: !(args.openbrowser === false || String(args.openbrowser) === "false"), graphNonce: WikiStudio.id(), maxPageBytes: 1048576, maxBodyBytes: 2097152, workers: 2, base: __miniAPath(".", base) }

  // Apply the same snapshot quota to the listener and every worker.
  c.maxBackupInternalBytes = Number(isDef(args.studiomaxbackupinternalbytes) ? args.studiomaxbackupinternalbytes : WikiStudio.defaultMaxBackupInternalBytes)
  WikiStudio.assert(Number.isSafeInteger(c.maxBackupInternalBytes) && c.maxBackupInternalBytes > 0,
    400, "invalid_config", "studiomaxbackupinternalbytes must be a positive safe integer")
  // Only the listener owns MCP transports. Worker configuration is persisted separately.
  c.mcpOptions = { mode: args.mode, mcp: args.mcp, plugins: args.plugins, pluginsroot: args.pluginsroot, pluginsroots: args.pluginsroots, homedir: args.homedir, fileallow: args.fileallow, agentDir: args._agentBaseDir }
  c.directories=directories
  ;["sources", "jobs", "backups", "graph-cache", "locks", "audit"].forEach(function(d) { WikiStudio.privateDir(home + "/" + d) })
  WikiStudio.atomic(home + "/config.json", { version: 1, host: c.host, port: c.port, roots: roots, maxPageBytes: c.maxPageBytes, maxSourceBytes: c.maxSourceBytes, maxOfficeSourceBytes: c.maxOfficeSourceBytes, maxBatchBytes: c.maxBatchBytes, maxStageBytes: c.maxStageBytes, maxBackupInternalBytes: c.maxBackupInternalBytes, workers: c.workers })
  return c
}

// Resolve the HTTP listener without initializing wiki state.
function wikiStudioListener(args, title, tokenName) {
  var port = Number(isDef(args.onport) ? args.onport : 8890)
  WikiStudio.assert(port > 0 && port < 65536 && Math.floor(port) === port, 400, "invalid_port", "Invalid port")
  // Require a literal IPv4 address so the bind target cannot change through DNS.
  var host = String(isDef(args.studiohost) ? args.studiohost : "127.0.0.1")
  var octets = host.split(".")
  WikiStudio.assert(octets.length === 4 && octets.every(function(part) {
    return /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255
  }), 400, "invalid_host", "studiohost must be an IPv4 address")

  // A published container port can have a different browser address.
  var browserHost = host === "0.0.0.0" ? "127.0.0.1" : host
  var origin = "http://" + browserHost + (port === 80 ? "" : ":" + port)
  if (isDef(args.studioorigin)) {
    origin = String(args.studioorigin)
    var uri = java.net.URI.create(origin)
    WikiStudio.assert(/^https?:\/\//.test(origin) && uri.getHost() !== null && uri.getUserInfo() === null &&
      origin === uri.getScheme() + "://" + uri.getRawAuthority() && uri.getPort() !== 0 && uri.getPort() <= 65535,
      400, "invalid_origin", "studioorigin must be an exact HTTP or HTTPS browser origin")
  }
  var token = String(getEnv(tokenName) || "")
  if (!token) {
    var b = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 32); new java.security.SecureRandom().nextBytes(b)
    token = String(java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(b))
    print(title + " access token (this process only): " + token)
  }
  WikiStudio.assert(token.length >= 32, 400, "weak_token", tokenName + " must contain at least 32 characters")
  return { host: host, origin: origin, port: port, token: token }
}
