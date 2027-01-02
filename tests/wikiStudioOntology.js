// Drive the actual Studio UI against two retained synthetic generations.
var chromium = require("playwright").chromium
var assert = require("node:assert/strict")
var shots = process.env.DISCOVERY_SHOTS

async function exercise() {
  var browser = await chromium.launch({ channel: "chrome", headless: true })
  var page = await browser.newPage({ viewport: { width: 1540, height: 980 }, colorScheme: "light" })
  page.setDefaultTimeout(7500)
  var errors = []
  page.on("pageerror", e => errors.push(e.message))
  var button = name => page.getByRole("button", { name: name, exact: true })
  var inspect = page.locator(".onto-inspector")
  var tree = page.locator(".onto-tree")
  var graph = page.locator(".onto-canvas")
  var ready = () => inspect.locator("h3").waitFor()
  var claim = text => inspect.locator(".onto-related").filter({ hasText: text }).first()

  // Test actual document width separately from full-page screenshots.
  async function capture(name) {
    await page.mouse.move(2, 2)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(180)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Overflow on " + name)
    if (shots) await page.screenshot({ path: shots + "/" + name + ".png", fullPage: true })
  }

  try {
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    await page.getByRole("button", { name: /Fixture ·/ }).click()
    await button("Discovery").click()
    var picker = page.getByRole("combobox", { name: "Run", exact: true })
    await picker.selectOption("orders")
    await button("Ontology").click()
    await ready()
    await capture("workspace")
    await tree.locator("[aria-selected=true]").press("ArrowLeft")
    await page.keyboard.press("Enter")
    await ready()
    assert.equal(await inspect.locator("h3").textContent(), "Invoice")
    await tree.getByText("Receivable", { exact: true }).click()
    await ready()
    assert.equal(await tree.getByText("Invoice", { exact: true }).count(), 2)
    await tree.getByText("Invoice", { exact: true }).last().click()
    await ready()
    await capture("inheritance")
    await tree.getByText("INV-1042", { exact: true }).last().click()
    await ready()
    await claim("INV-1042 maps to InvoiceHeader").click()
    await inspect.locator("h4").getByText("Counterevidence", { exact: true }).waitFor()
    await capture("dispute")
    await page.emulateMedia({ colorScheme: "dark" })
    await capture("dispute-dark")
    await graph.locator('.onto-edge[data-kind="requires"]').first().click()
    await inspect.getByText(/Cardinality constraints/).waitFor()
    await capture("inspector")
    await claim("requires maximum targets 1").click()
    await inspect.getByText(/Violating claims/).waitFor()
    await capture("constraint")
    await page.getByLabel("Find a concept").fill("Invoice")
    await tree.getByText("Invoice · orders", { exact: true }).click()
    await ready()
    assert.equal(await graph.locator(".onto-node").filter({ hasText: "Invoice" }).count(), 2)
    await button("Graph key").click()
    await capture("semantic")
    await graph.locator('.onto-edge[data-kind="mapsTo"]').click()
    await inspect.getByText("Target · storage / ledger").waitFor()
    assert.equal(await inspect.locator(".onto-citation").count(), 2)
    await capture("mapping")
    await graph.locator('.onto-node[aria-pressed=true]').click()
    await ready()
    await graph.locator(".onto-node").filter({ hasText: "ledger" }).first().press("Enter")
    await inspect.getByText("Instance · storage / ledger").waitFor()
    await page.goBack()
    await inspect.getByText("Instance · billing / orders").waitFor()
    await page.getByRole("combobox", { name: "Source" }).selectOption("ledger")
    await page.getByRole("combobox", { name: "Relationship" }).selectOption("mapsTo")
    await ready()
    assert.equal(await graph.locator(".onto-node").count(), 2)
    await page.getByRole("combobox", { name: "Relationship" }).selectOption({ index: 0 })
    await page.getByRole("combobox", { name: "Source" }).selectOption({ index: 0 })
    await ready()
    // Structural labels are presentation only. Search by either form, retaining the original identity.
    var search = page.getByLabel("Find a concept")
    var local = "notification_preferences_delivery_window"
    var raw = "Customer-" + local
    var qualified = "Customer." + local
    var identity = "urn:mini-a:discovery:billing:orders:" + raw
    await search.fill(raw)
    await tree.getByText(qualified + " · orders", { exact: true }).waitFor()
    await search.fill(qualified)
    await tree.getByText(qualified + " · orders", { exact: true }).click()
    await inspect.getByText("Member · billing / orders").waitFor()
    var member = tree.locator('[aria-selected=true]')
    assert.equal(await member.getAttribute("data-node"), identity)
    assert.equal(await member.innerText(), local)
    assert.equal(await member.evaluate(el => el.parentElement.parentElement.dataset.node), "urn:mini-a:discovery:billing:orders:Customer")
    var selected = graph.locator('.onto-node[aria-pressed=true]')
    assert.equal(await selected.getAttribute("data-node"), identity)
    assert.equal(await selected.locator(".onto-name").textContent(), qualified)
    assert(await selected.locator(".onto-name tspan").count() > 1)
    assert(await selected.evaluate(function(node) {
      var rect = node.querySelector("rect").getBoundingClientRect()
      return Array.from(node.querySelectorAll("tspan")).every(function(span) {
        var box = span.getBoundingClientRect()
        return box.right <= rect.right && box.bottom <= rect.bottom && box.top >= rect.top
      })
    }))
    await inspect.locator(".onto-citation").getByText(qualified + " field of Customer").waitFor()
    // The rendered inspector keeps raw identities behind the technical view selector.
    await inspect.getByRole("button", { name: "Technical details" }).click()
    var format = inspect.getByRole("combobox", { name: "View", exact: true })
    assert.equal(await format.inputValue(), "Rendered")
    await format.selectOption("JSON")
    assert((await inspect.locator("pre").textContent()).includes(raw))
    for (var name of ["Customer-tentative", "Customer-shared", "LoopA", "LoopB"]) {
      await search.fill(name)
      await tree.getByText(name + " · orders", { exact: true }).click()
      await ready()
      assert.equal(await member.innerText(), name)
      assert.equal(await member.evaluate(el => el.parentElement.parentElement.dataset.node), undefined)
    }
    console.log("Qualified member search, identity, wrapping, ambiguity and cycles passed")
    await button("Zoom in").click()
    await button("Fit").click()
    await button("Enlarge").click()
    await button("Restore").click()
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("withdrawn")
    await inspect.getByText(/no longer observed/).waitFor()
    await capture("withdrawal")
    await page.getByLabel("Snapshot").selectOption({ index: 2 })
    await ready()
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("rejected")
    await claim("Draft subclass of Invalid").click()
    await inspect.getByText(/parent link/).waitFor()
    await page.getByLabel("Snapshot").selectOption({ index: 0 })
    await ready()
    await page.getByLabel("Find a concept").fill("INV-1042")
    await tree.getByText("INV-1042 · handbook", { exact: true }).click()
    await ready()

    // A long snapshot option must fit its column, even when the page itself does not overflow.
    await page.setViewportSize({ width: 320, height: 844 })
    assert(await page.getByLabel("Snapshot").evaluate(control => {
      return control.getBoundingClientRect().right <= control.parentElement.getBoundingClientRect().right + 1
    }), "Snapshot selector extends beyond its column")
    var loadBox = await button("Load run").boundingBox()
    var manageBox = await button("Manage run in Discovery").boundingBox()
    assert.equal(loadBox.y, manageBox.y)
    assert.equal(loadBox.height, manageBox.height)

    await page.setViewportSize({ width: 390, height: 844 })
    await button("Explorer").click()
    await capture("mobile-tree")
    await page.locator(".onto-switch").getByRole("button", { name: "Graph", exact: true }).click()
    await capture("mobile-graph")
    await button("Evidence").click()
    await claim("INV-1042 maps to InvoiceHeader").click()
    await inspect.locator("h4").getByText("Counterevidence", { exact: true }).waitFor()
    await capture("mobile-inspector")
    await button("Review in Discovery").click()
    await page.locator('.discovery-edge[data-open=true]').first().waitFor()
    await page.locator('.discovery-edge[data-open=true]').first().getByRole("button", { name: "Open in ontology" }).click()
    await inspect.locator("h4").getByText("Counterevidence", { exact: true }).waitFor()
    await button("Manage run in Discovery").click()
    await picker.locator('option[value="orders"]').waitFor({ state: "attached" })
    assert.equal(await picker.inputValue(), "orders")
    await button("Ontology").click()
    console.log("Tree, graph, inspector, filters, navigation and history passed")

    // Exercise progressive rendering independently of server throughput and retained history.
    await page.setViewportSize({ width: 1440, height: 900 })
    var pages = 0
    var pattern = "**/discovery/query"
    await page.route(pattern, async function(route) {
      var params = route.request().postDataJSON().params
      if (params.runId !== "scale") return route.continue()
      var data = { ok: true, snapshot: "synthetic", generations: [] }
      if (params.browse === "index") {
        pages++
        var start = params.offset
        var end = Math.min(start + 500, 14999)
        data.more = end < 14999
        data.edges = []
        for (var i = start; i < end; i++) {
          data.edges.push({
            claim: String(i).padStart(64, "0"), state: "documented", predicate: "requires",
            subject: { id: "root", domain: "test", source: "demo", kind: "entity", value: "Hub" },
            object: { id: "n" + i, domain: "test", source: "demo", kind: "entity", value: "Item" + i }
          })
        }
      }
      await route.fulfill({ json: data })
    })
    // Synthetic snapshots have no server-side checkpoint.
    await picker.evaluate(select => select.add(new Option("scale", "scale")))
    var start = Date.now()
    await picker.selectOption("scale")
    await ready()
    var elapsed = Date.now() - start
    assert.equal(pages, 30)
    assert.equal(await graph.locator(".onto-node").count(), 9)
    assert(await tree.getByRole("treeitem").count() <= 43)
    start = Date.now()
    await button("Expand").click()
    assert.equal(await graph.locator(".onto-node").count(), 17)
    console.log("Browser replay 15000 nodes, 30 pages, load ms", elapsed, "expand to 17 ms", Date.now() - start)
    // Do not mix stale pages with a different snapshot.
    await page.unroute(pattern)
    await page.route(pattern, async function(route) {
      var params = route.request().postDataJSON().params
      if (params.runId !== "changed") return route.continue()
      await route.fulfill({ json: { ok: true, snapshot: params.offset ? "second" : "first",
        generations: [], more: !params.offset, edges: [{ claim: "Untrusted" }] } })
    })
    await picker.evaluate(select => select.add(new Option("changed", "changed")))
    await picker.selectOption("changed")
    await page.getByText(/snapshot is unavailable/).waitFor()
    assert.equal(await graph.locator(".onto-node").count(), 0)
    await page.unroute(pattern)
    await picker.selectOption("orders")
    await ready()
    console.log("REVOKE")
    await new Promise(resolve => process.stdin.once("data", resolve))
    process.stdin.pause()
    await button("Load run").click()
    await page.getByText(/snapshot is unavailable/).waitFor()
    assert(!await page.locator(".ontology").innerText().then(s => s.includes("INV-1042")))
    assert.deepEqual(errors, [])
  } catch (error) {
    console.error(errors, (await page.locator("body").innerText()).slice(-900))
    if (shots) await page.screenshot({ path: shots + "/failure.png", fullPage: true })
    throw error
  } finally {
    await browser.close()
  }
}
exercise()
