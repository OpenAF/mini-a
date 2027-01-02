// Focused gesture and dialog lifecycle checks: oaf -f tests/run.js -- webMermaidFullscreen
const page = readFixture(joinPath(repoRoot, 'public/diagram-preview.js'))
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this.attrs = {}; this.events = {}; this.isConnected = true }
  getAttribute(key) { return this.attrs[key] }
  setAttribute(key, value) { this.attrs[key] = value }
  removeAttribute(key) { delete this.attrs[key] }
  append(...children) { this.children.push(...children) }
  appendChild(child) { this.append(child) }
  addEventListener(name, callback) { this.events[name] = callback }
  emit(name, event = {}) { this.events[name]?.(event) }
  cloneNode() { const copy = new Element(this.tag); copy.attrs = { ...this.attrs }; return copy }
  getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 800 } }
  setPointerCapture() { }
  contains(node) { return node === this || this.children.includes(node) }
  querySelector() { return { focus() { }, querySelector() { return {} }, setAttribute() { } } }
  focus() { this.focused = true }
  showModal() { this.modal = true }
  close() { this.emit('close') }
  remove() { this.isConnected = false }
}
const body = new Element('body')
body.style.overflow = 'auto'
const trigger = new Element('button')
let serialized
let revoked
const context = {
  document: { body, activeElement: trigger, createElement: tag => new Element(tag), addEventListener() { } },
  Blob, URL: { createObjectURL: () => 'blob:test', revokeObjectURL: url => { revoked = url } },
  XMLSerializer: class {
    serializeToString(copy) { serialized = copy.attrs; return '<svg/>' }
  }
}
isolated.create(context)
isolated.run(page, context)
const svg = new Element('svg')
svg.setAttribute('viewBox', '10 20 50 50')

// Exercise the inline viewport before opening the separate full-screen viewer.
var index = readFixture('public/index.md')
isolated.run(index.slice(index.indexOf('    function addMermaidPanZoomLayer('),
  index.indexOf('    function replaceResultsPreservingMermaid(')), context)
var container = new Element('div')
container.querySelector = () => svg
context.addMermaidPanZoomLayer(container)
var [viewport, menu] = container.children
var inlineWheel = { deltaY: 100, clientX: 200, clientY: 400, preventDefault() { this.prevented = true } }
viewport.emit('wheel', inlineWheel)
assert.ok(!inlineWheel.prevented, 'Inline scrolling stays with the conversation')
assert.equal(svg.attrs.viewBox, '10 20 50 50')
viewport.emit('pointerdown', { pointerType: 'touch', button: 0, pointerId: 1, clientX: 200, clientY: 400 })
viewport.emit('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 200, clientY: 350 })
assert.equal(svg.attrs.viewBox, '10 20 50 50', 'Swiping past a diagram does not pan it')

// Keep deliberate inline menu zoom available.
function inlineAction(name) {
  menu.emit('click', { target: { closest: () => ({ getAttribute: () => name }) } })
}
inlineAction('zoom-in')
assert.ok(Number(svg.attrs.viewBox.split(' ')[2]) < 50)
inlineAction('reset')
assert.equal(svg.attrs.viewBox, '10 20 50 50')

context.openMermaidFullscreen(svg, '0 0 100 100', null)
const dialog = body.children[0]
const [stage, controls] = dialog.children
const picture = stage.children[0]
assert.equal(dialog.modal, true)
assert.equal(body.style.overflow, 'hidden')
assert.equal(serialized.viewBox, '0 0 100 100')
assert.equal(svg.attrs.viewBox, '10 20 50 50', 'Inline view is untouched')
assert.equal(controls.tag, 'div')
assert.equal(controls.attrs.role, 'toolbar')
assert.doesNotMatch(controls.innerHTML, /<summary/)
assert.equal((controls.innerHTML.match(/class="diagram-action-icon"/g) || []).length, 9)
assert.match(controls.innerHTML, /data-action="close"/)
const inlineMenu = context.createMermaidActionMenu(false)
assert.match(inlineMenu.innerHTML, /data-action="fullscreen"/)
assert.doesNotMatch(inlineMenu.innerHTML, /data-action="close"/)
inlineMenu.open = true
let menuEscapePrevented = false, menuEscapeStopped = false
inlineMenu.emit('keydown', {
  key: 'Escape',
  preventDefault() { menuEscapePrevented = true },
  stopPropagation() { menuEscapeStopped = true }
})
assert.equal(inlineMenu.open, false)
assert.ok(menuEscapePrevented && menuEscapeStopped, 'Escape dismisses the menu before the dialog')
inlineMenu.open = true
inlineMenu.emit('focusout', { relatedTarget: null })
assert.equal(inlineMenu.open, true, 'Safari blur must not remove the pending click target')
const pane = new Element('section')
pane.append(inlineMenu)
inlineMenu.emit('focusout', { relatedTarget: pane })
assert.equal(inlineMenu.open, true, 'Safari can focus the enclosing pane before the action click')
inlineMenu.emit('focusout', { relatedTarget: new Element('button') })
assert.equal(inlineMenu.open, false, 'Keyboard navigation out of the menu still dismisses it')
assert.equal(dialog.modal, true)
const pointer = (name, id, x, y) => stage.emit(name, { pointerId: id, button: 0, clientX: x, clientY: y })
const action = action => controls.emit('click', { target: { closest: () => ({ getAttribute: () => action }) } })
const transform = () => picture.style.transform.match(/-?\d+(?:\.\d+)?/g).map(Number)
pointer('pointerdown', 1, 100, 400)
pointer('pointerdown', 2, 300, 400)
pointer('pointermove', 2, 400, 400)
assert.deepEqual(transform(), [50, 0, 1.5], 'Pinch scales around the old midpoint and follows the new midpoint')
pointer('pointerup', 2, 400, 400)
pointer('pointermove', 1, 120, 430)
assert.deepEqual(transform(), [70, 30, 1.5], 'Lifting one finger continues panning without jumping')
pointer('pointercancel', 1)
pointer('pointermove', 1, 200, 500)
assert.deepEqual(transform(), [70, 30, 1.5], 'Cancelled pointers stop moving the image')
const exportMermaid = context.exportMermaidDiagram
let exportZoom
context.exportMermaidDiagram = (...args) => { exportZoom = args.at(-2) }
action('download-png')
assert.equal(exportZoom, 1.5)
exportZoom = undefined
action('copy-png')
assert.equal(exportZoom, 1.5)
context.exportMermaidDiagram = exportMermaid
action('reset')
assert.equal(controls.attrs.role, 'toolbar', 'Actions leave the full-screen toolbar available')
assert.deepEqual(transform(), [0, 0, 1])
pointer('pointerdown', 3, 100, 400)
pointer('lostpointercapture', 3)
pointer('pointermove', 3, 200, 400)
assert.deepEqual(transform(), [0, 0, 1])
for (let i = 0; i < 40; i++)
  action('zoom-in')
assert.equal(transform()[2], 12)
for (let i = 0; i < 60; i++)
  action('zoom-out')
assert.equal(transform()[2], 0.35)
action('reset')
let prevented = false
stage.emit('wheel', { deltaY: -1, clientX: 200, clientY: 400, preventDefault() { prevented = true } })
assert.equal(prevented, true)
assert.deepEqual(transform(), [0, 0, 1.12])
action('close')
assert.equal(revoked, 'blob:test')
assert.equal(dialog.isConnected, false)
assert.equal(body.style.overflow, 'auto')
assert.equal(trigger.focused, true)
print('Mermaid full-screen gesture and lifecycle checks passed.');
(async () => {
  let exported, pngSource
  context.Image = class {
    constructor() { this.naturalWidth = 300; this.naturalHeight = 150 }
    set src(value) { this.onload() }
  }
  context.DOMParser = class {
    parseFromString() { return { documentElement: exported } }
  }
  context.getComputedStyle = () => ({ fontFamily: 'Arial', fontSize: '16px', color: 'rgb(10, 20, 30)' })
  context.XMLSerializer = class {
    serializeToString(copy) {
      exported = copy
      return '<svg><style>.label{fill:red}</style><text>Olá</text></svg>'
    }
  }
  context.downloadDiagramBlob = async (blob, filename) => {
    exported.filename = filename
    exported.blob = blob
  }
  context.downloadSvgAsPng = async (text, filename, zoom, width, density) => { pngSource = { text, filename, density } }
  const status = new Element('span')
  const button = new Element('button')
  await context.exportMermaidDiagram(svg, '0 0 300 150', 'xMidYMid meet', 'download-svg', button, status)
  assert.equal(exported.attrs.viewBox, '0 0 300 150', 'Export restores the full diagram after zoom/pan')
  assert.equal(exported.attrs.width, 300)
  assert.equal(exported.attrs.height, 150)
  assert.equal(exported.attrs.preserveAspectRatio, 'xMidYMid meet')
  assert.equal(exported.style.fontFamily, 'Arial')
  assert.equal(exported.filename, 'mermaid.svg')
  assert.match(await exported.blob.text(), /Olá/)
  assert.equal(svg.attrs.viewBox, '10 20 50 50', 'Export does not mutate the visible diagram')
  await context.exportMermaidDiagram(svg, '0 0 300 150', null, 'download-png', button, status)
  assert.equal(exported.attrs.width, 300)
  assert.equal(exported.attrs.height, 150)
  assert.equal(pngSource.filename, 'mermaid.png')
  assert.equal(pngSource.density, 2)
  await context.exportMermaidDiagram(svg, '0 0 300 150', null, 'download-png-4x', button, status)
  assert.equal(pngSource.density, 4)
  assert.match(pngSource.text, /<style>/, 'PNG source retains Mermaid theme CSS')
  context.downloadSvgAsPng = async () => { throw new Error('Canvas failure') }
  await context.exportMermaidDiagram(svg, '0 0 300 150', null, 'download-png', button, status)
  assert.match(status.textContent, /export failed/)
  assert.equal(button.disabled, false, 'Export can be retried after failure')
  for (const menu of [inlineMenu, controls]) {
    assert.match(menu.innerHTML, /data-action="download-svg"/)
    assert.match(menu.innerHTML, /data-action="download-png"/)
    assert.match(menu.innerHTML, /data-action="copy-svg"/)
    assert.match(menu.innerHTML, /data-action="copy-png"/)
  }
  context.openMermaidFullscreen(svg, '0 0 100 100', null, '<svg/>')
  const svgDialog = body.children.at(-1)
  assert.match(svgDialog.attrs['aria-label'], /Full-screen SVG/)
  assert.equal(svgDialog.children[1].attrs.role, 'toolbar')
  assert.equal(svgDialog.children[1].attrs['aria-label'], 'SVG controls')
  svgDialog.close()
  print('Mermaid SVG/PNG export dimensions, styling, menu availability and failure checks passed.')
})()
