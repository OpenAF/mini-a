// Shared Advanced and MCP Tester pane controls. Only layout preferences are stored.
function MiniAPaneDock(options) {
  "use strict"
  var root = document.body
  var sides = ["right", "bottom", "top", "left"]
  var media = window.matchMedia(options.breakpoint || "(max-width:900px)")
  var size = options.size || 45
  var sideMinimum = options.sideMinimum || 30
  var minimum
  var appliedSize
  var preference
  var drag
  var paths = {
    right: "M3 4h18v16H3ZM15 4v16", bottom: "M3 4h18v16H3ZM3 14h18",
    top: "M3 4h18v16H3ZM3 10h18", left: "M3 4h18v16H3ZM9 4v16", down: "m8 10 4 4 4-4"
  }

  // Keep the visual language of the Advanced position picker on both surfaces.
  function icon(name) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    var attributes = { viewBox: "0 0 24 24", width: 14, height: 14, fill: "none", stroke: "currentColor",
      "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": true, focusable: false, class: "advanced-tab-icon" }
    Object.keys(attributes).forEach(key => svg.setAttribute(key, attributes[key]))
    var path = document.createElementNS(svg.namespaceURI, "path")
    path.setAttribute("d", paths[name])
    svg.append(path)
    return svg
  }

  // Build the accessible separator and position menu once.
  function append(tag, parent, className) {
    var node = document.createElement(tag)
    node.className = className
    parent.append(node)
    return node
  }
  var split = append("div", options.workspace || root, "advanced-divider")
  split.tabIndex = 0
  split.setAttribute("role", "separator")
  split.setAttribute("aria-label", "Resize " + options.label)
  split.setAttribute("aria-valuemax", "70")
  if (options.controls) split.setAttribute("aria-controls", options.controls)
  split.title = "Drag to resize the " + options.label
  append("span", split, "advanced-divider-grip")
  var picker = append("div", options.header, "advanced-docking")
  var trigger = append("button", picker, "advanced-dock-toggle")
  trigger.type = "button"
  trigger.setAttribute("aria-label", "Change " + options.label + " position")
  var menu = append("div", picker, "advanced-dock-options")
  menu.id = options.menuId
  menu.setAttribute("role", "group")
  menu.setAttribute("aria-label", options.label + " position")
  trigger.setAttribute("aria-controls", menu.id)

  // Keep the menu in the visible pane and restore keyboard focus after a choice.
  function closeMenu(focus) {
    menu.hidden = true
    trigger.setAttribute("aria-expanded", "false")
    if (focus) trigger.focus()
  }
  closeMenu()
  trigger.onclick = function() {
    if (!menu.hidden) return closeMenu()
    menu.hidden = false
    trigger.setAttribute("aria-expanded", "true")
    var anchor = picker.getBoundingClientRect()
    var bounds = options.menuBounds.getBoundingClientRect()
    menu.style.maxHeight = Math.max(40, bounds.bottom - anchor.bottom - 14) + "px"
    menu.style.left = Math.max(bounds.left + 8 - anchor.left, Math.min(0, bounds.right - 8 - anchor.left - menu.offsetWidth)) + "px"
  }
  var buttons = sides.map(function(side) {
    var button = append("button", menu, "")
    button.type = "button"
    button.dataset.dock = side
    button.title = "Dock " + options.label + " " + side
    button.setAttribute("aria-label", button.title)
    button.append(icon(side), side[0].toUpperCase() + side.slice(1))
    button.onclick = function() {
      closeMenu(true)
      finishDrag()
      preference = side
      save("dock", side)
      refresh()
    }
    return button
  })
  picker.addEventListener("keydown", function(event) {
    if (event.key === "Escape" && !menu.hidden) {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
    }
  })
  picker.addEventListener("focusout", function(event) {
    if (!picker.contains(event.relatedTarget)) closeMenu()
  })
  document.addEventListener("pointerdown", function(event) {
    if (!picker.contains(event.target)) closeMenu()
  })

  // Scope preferences to the owning interface and keep adaptive defaults until a side is chosen.
  function save(key, value) {
    try { localStorage.setItem(options.key + "-" + key, String(value)) } catch (ignore) {}
  }
  try {
    var side = localStorage.getItem(options.key + "-dock")
    if (sides.includes(side)) preference = side
    var stored = Number(localStorage.getItem(options.key + "-split"))
    if (stored >= sideMinimum && stored <= 70) size = stored
  } catch (ignore) {}

  // Follow the viewport until the user chooses a dock position.
  function position() {
    return preference || (media.matches ? options.narrow : options.wide)
  }

  // Keep the narrower preference available when switching back to a wide side dock.
  function minimumFor(side) {
    return !media.matches && (side === "left" || side === "right") ? sideMinimum : 30
  }

  // Apply the effective size to the layout and the accessible separator together.
  function refresh() {
    var side = position()
    minimum = minimumFor(side)
    appliedSize = Math.max(minimum, size)
    var percent = Math.round(appliedSize)
    root.style.setProperty("--advanced-size", String(appliedSize))
    root.dataset.advancedDock = side
    split.setAttribute("aria-valuemin", String(minimum))
    split.setAttribute("aria-valuenow", String(percent))
    split.setAttribute("aria-valuetext", options.label + " " + percent + " percent")
    split.setAttribute("aria-orientation", ["top", "bottom"].includes(side) ? "horizontal" : "vertical")
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.dock === side)))
    if (trigger.dataset.side !== side) {
      trigger.dataset.side = side
      trigger.replaceChildren(icon(side), icon("down"))
      trigger.title = "Pane position: " + side + ". Click to change."
    }
    if (options.onResize) options.onResize()
  }

  // Preserve the saved size when the divider is already at its current limit.
  function resize(value) {
    var nextSize = Math.max(minimum, Math.min(70, value))
    if (nextSize === appliedSize) return
    size = nextSize
    refresh()
  }

  // Translate pointer and keyboard movement into the selected pane's share of its workspace.
  function finishDrag(event) {
    if (!drag || (event && event.pointerId !== drag.id)) return
    var id = drag.id
    drag = null
    if (split.hasPointerCapture(id)) split.releasePointerCapture(id)
    root.classList.remove("advanced-resizing")
    save("split", size)
  }
  split.addEventListener("pointerdown", function(event) {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    split.focus()
    var vertical = ["left", "right"].includes(position())
    var bounds = options.workspace && options.workspace.getBoundingClientRect()
    drag = { id: event.pointerId, size: appliedSize, axis: vertical ? "clientX" : "clientY",
      extent: vertical ? (bounds ? bounds.width : innerWidth) : (bounds ? bounds.height : innerHeight),
      sign: ["left", "top"].includes(position()) ? 1 : -1 }
    drag.start = event[drag.axis]
    split.setPointerCapture(event.pointerId)
    root.classList.add("advanced-resizing")
  })
  split.addEventListener("pointermove", function(event) {
    if (drag && event.pointerId === drag.id && drag.extent) resize(drag.size + (event[drag.axis] - drag.start) * drag.sign * 100 / drag.extent)
  })
  ;["pointerup", "pointercancel", "lostpointercapture"].forEach(type => split.addEventListener(type, finishDrag))
  split.addEventListener("keydown", function(event) {
    var side = position()
    var increase = { right: "ArrowLeft", left: "ArrowRight", top: "ArrowDown", bottom: "ArrowUp" }[side]
    var decrease = { right: "ArrowRight", left: "ArrowLeft", top: "ArrowUp", bottom: "ArrowDown" }[side]
    if (![increase, decrease, "Home", "End"].includes(event.key)) return
    event.preventDefault()
    resize(event.key === "Home" ? minimum : event.key === "End" ? 70 : appliedSize + (event.key === increase ? 2 : -2))
    save("split", size)
  })

  // End pointer capture before applying new layout constraints.
  function orientationChanged() {
    finishDrag()
    refresh()
  }
  // Some browsers defer media-query change events for background tabs even after resize.
  function refreshLayout() {
    var side = position()
    if (side !== root.dataset.advancedDock || minimumFor(side) !== minimum) orientationChanged()
  }
  window.addEventListener("resize", refreshLayout)
  document.addEventListener("visibilitychange", function() {
    if (!document.hidden) refreshLayout()
  })
  if (media.addEventListener) media.addEventListener("change", orientationChanged)
  else media.addListener(orientationChanged)
  refresh()
  return { divider: split, refresh: refresh, finishDrag: finishDrag }
}
