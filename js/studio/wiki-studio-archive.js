loadLib(__miniAPath("js/studio/wiki-studio-common.js"))

// ZIP metadata is checked before any member is written. JDK ZipEntry does not
// expose Unix mode/encryption flags, so inspect the central directory as well.
WikiStudio.validateZip = function(file, config) {
  config = config || {}
  var maxBatchBytes = config.maxBatchBytes || 268435456
  WikiStudio.noLinks(file)
  var raf = new java.io.RandomAccessFile(file, "r"), size = Number(raf.length()), eocd = -1
  function u16() { return raf.readUnsignedByte() | raf.readUnsignedByte() << 8 }
  function u32() { return (u16() + u16() * 65536) >>> 0 }
  try {
    WikiStudio.assert(size <= 20971520 && size >= 22, 413, "zip_limit", "ZIP byte limit exceeded")
    for (var p = size - 22; p >= Math.max(0, size - 65557); p--) { raf.seek(p); if (u32() === 0x06054b50) { raf.seek(p + 20); if (p + 22 + u16() === size) { eocd = p; break } } }
    WikiStudio.assert(eocd >= 0, 400, "invalid_zip", "ZIP central directory missing")
    raf.seek(eocd + 4); var disk = u16(), cdDisk = u16(), countDisk = u16(), count = u16(), cdSize = u32(), start = u32()
    WikiStudio.assert(disk === 0 && cdDisk === 0 && countDisk === count && count <= 2000 && count > 0 && start + cdSize === eocd, 400, "invalid_zip", "Multipart, ZIP64 or oversized archives are unsupported")
    raf.seek(start)
    for (var i = 0; i < count; i++) {
      WikiStudio.assert(u32() === 0x02014b50, 400, "invalid_zip", "Invalid central directory")
      var made = u16(); u16(); var flags = u16(), method = u16(); raf.skipBytes(4); u32(); var compressed = u32(), expanded = u32(), nameLen = u16(), extra = u16(), comment = u16(), diskStart = u16(); u16(); var attrs = u32(); u32()
      var mode = (attrs >>> 16) & 0xf000
      WikiStudio.assert(!(flags & 1) && !(flags & 64) && diskStart === 0 && [0,8].indexOf(method) >= 0 && [0,0x8000,0x4000].indexOf(mode) >= 0 && expanded <= Math.max(1, compressed) * 100, 400, "unsafe_zip", "Encrypted, special, symlink or high-ratio ZIP entries are forbidden")
      raf.skipBytes(nameLen + extra + comment)
    }
    WikiStudio.assert(Number(raf.getFilePointer()) === start + cdSize, 400, "invalid_zip", "Invalid central directory bounds")
  } finally { raf.close() }
  var zip = new java.util.zip.ZipFile(file), names = {}, total = 0, entries = [], en = zip.entries()
  try {
    while (en.hasMoreElements()) {
      var entry = en.nextElement(), name = String(entry.getName()).replace(/\/$/, "")
      WikiStudio.pagePath(name, false)
      WikiStudio.assert(name.split("/").length <= 16 && !names[name.toLowerCase()], 400, "unsafe_zip", "Duplicate or deep ZIP path")
      names[name.toLowerCase()] = true
      WikiStudio.assert(entry.isDirectory() || config.skillText === true || WikiStudio.isSourceFile(name), 415, "unsupported_zip_file", "ZIP may contain supported documents and text snippets")
      total += Number(entry.getSize())
      WikiStudio.assert(total <= maxBatchBytes && entry.getSize() >= 0 && entry.getSize() <= (config.skillText === true ? 1048576 : WikiStudio.sourceByteLimit(config, name)), 413, "zip_limit", "Uncompressed ZIP limit exceeded at " + name)
      entries.push(name)
    }
  } finally { zip.close() }
  return entries
}
WikiStudio.extractZip = function(file, destination, config) {
  config = config || {}
  var maxBatchBytes = config.maxBatchBytes || 268435456
  WikiStudio.validateZip(file, config)
  var zip = new java.util.zip.ZipFile(file), en = zip.entries(), total = 0
  WikiStudio.privateDir(destination)
  try {
    while (en.hasMoreElements()) {
      var entry = en.nextElement(), name = String(entry.getName()).replace(/\/$/, ""), path = WikiStudio.safeFile(destination, name, false)
      if (entry.isDirectory()) { WikiStudio.privateDir(path); continue }
      WikiStudio.privateDir(String(new java.io.File(path).getParent()))
      WikiStudio.assert(!io.fileExists(path), 400, "unsafe_zip", "ZIP member collision")
      var input = zip.getInputStream(entry), output = new java.io.FileOutputStream(path), digest = new java.util.zip.CRC32(), n, bytes = 0, buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192)
      try {
        var fileLimit = (config.skillText === true ? 1048576 : WikiStudio.sourceByteLimit(config, name))
        while ((n = input.read(buffer)) !== -1) {
          bytes += n
          total += n
          WikiStudio.assert(bytes <= fileLimit && total <= maxBatchBytes, 413, "zip_limit", "ZIP extraction limit exceeded at " + name)
          digest.update(buffer, 0, n)
          output.write(buffer, 0, n)
        }
        WikiStudio.assert(bytes === entry.getSize() && Number(digest.getValue()) === Number(entry.getCrc()), 400, "corrupt_zip", "ZIP member checksum mismatch")
        output.getFD().sync()
      } finally { output.close(); input.close() }
    }
  } finally { zip.close() }
}
