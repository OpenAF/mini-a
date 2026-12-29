// Run in a fresh browser context with a disposable token and isolated wiki.
var chromium = require("playwright").chromium

// Capture the whole workspace with the sticky header at its normal position.
async function capture(page, name) {
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(name + " overflow")
  if (!process.env.DISCOVERY_SHOTS) return
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  await page.screenshot({ path: process.env.DISCOVERY_SHOTS + "/" + name + ".png", fullPage: true })
  if (name.startsWith("dark")) {
    var viewport = page.viewportSize()
    await page.setViewportSize({ width: 1280, height: 850 })
    await page.screenshot({ path: process.env.DISCOVERY_SHOTS + "/" + name + "-desktop.png", fullPage: true })
    await page.setViewportSize(viewport)
  }
}

// Use the registered import only. The other configured source must stay idle.
async function reviewImport(page, mode) {
  var button = name => page.getByRole("button", { name: name, exact: true })
  var confirm = page.getByRole("dialog").getByRole("button", { name: "Confirm" })
  await page.getByRole("heading", { name: "Wiki Home" }).waitFor()
  await button("Import").click()
  await button("Review for Discovery").click()
  await page.getByLabel(/Invoice maps to Orders/).check()
  if (await page.getByLabel(/Fake maps to/).count()) throw new Error("Fenced example offered for approval")
  await page.getByLabel("Reviewer ID").fill("tester")
  await page.getByLabel("New run ID").fill(mode)
  await page.getByLabel("Add a tentative relationship").check()
  var text = await page.locator("pre.discovery-result").innerText()
  await page.getByLabel("Evidence line").fill(text.match(/(\d+)  Payment may/)[1])
  await page.getByLabel("Subject", { exact: true }).fill("Payment")
  await page.getByRole("combobox", { name: "Relationship" }).selectOption("requires")
  await page.getByLabel("Object", { exact: true }).fill("Verification")
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("Review overflow")
  await capture(page, mode)
  await button("Approve for Discovery").click()
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click()
  await button("Approve for Discovery").click()
  await confirm.click()
  await button("Preview sources").click()
  await page.locator(".discovery-estimate").getByText("manual/document", { exact: true }).waitFor({ state: "attached" })
  if (!await page.getByLabel("manual", { exact: true }).isChecked() || await page.getByLabel("docs", { exact: true }).isChecked()) throw new Error("Source lost")
  // Changing the scope by keyboard must invalidate the estimate without widening the run.
  await page.getByLabel("manual", { exact: true }).press("Space")
  if (!await button("Preview sources").isDisabled() || await button("Start discovery").count()) throw new Error("Stale start action")
  await page.getByLabel("manual", { exact: true }).press("Space")
  await button("Preview sources").click()
  await button("Start discovery").waitFor()
  await capture(page, mode + "-import-preview")
  await button("Start discovery").click()
  await confirm.click()
  await page.getByText("1 documented at completion · 0 remaining").waitFor({ state: "attached" })
  await page.locator(".discovery-metrics section").filter({ hasText: "Tentative" }).getByText("1").waitFor()
  await capture(page, mode + "-import-run")
  await button("View evidence").click()
  await page.getByText(/Line .*Reviewed by tester/).first().waitFor()
  if (await page.getByLabel("Observation ID").isVisible()) throw new Error("Technical fields expanded by default")
  if (await page.getByText(/Imported revision .*reviewed by tester/).first().isVisible()) throw new Error("Raw revision shown by default")
  if (await page.locator(".discovery-edge").count() !== 2) throw new Error("Unexpected evidence")
  await capture(page, mode + "-evidence")
  await button("Evidence details").first().click()
  await page.getByText(/Imported revision .*reviewed by tester/).first().waitFor()
  await button("Inspect import job").first().click()
  await page.getByRole("dialog").getByText(/Imported page · guide\/guide.md/).waitFor()
  await button("Close").click()
  await page.getByRole("combobox", { name: "Actions" }).selectOption("export")
  var pending = page.waitForEvent("download")
  await button("Download results").click()
  var download = await pending
  var snapshot = JSON.parse(await require("node:fs/promises").readFile(await download.path(), "utf8"))
  if (snapshot.claims.length !== 1 || snapshot.claims[0].subject !== "Invoice") throw new Error("Export scope changed")
  await download.delete()
  console.log(mode, "review, cancellation, preview, scoped start, candidate and provenance passed")
}

// Use a clean browser context per theme and viewport.
async function testStudio() {
  var browser = await chromium.launch({ channel: "chrome", headless: true })
  try {
    for (var mode of ["light", "dark"]) {
      var page = await browser.newPage({ colorScheme: mode, viewport: { width: mode === "dark" ? 390 : 1280, height: 850 } })
      page.setDefaultTimeout(9000)
      page.on("pageerror", e => console.error(e.message))
      await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
      await page.getByRole("button", { name: /Fixture ·/ }).click()
      if (process.env.DISCOVERY_SHOTS && !process.env.DISCOVERY_IMPORT_TEST) {
        await page.getByRole("button", { name: "Overview", exact: true }).click()
        await capture(page, mode + "-home")
      }
      if (process.env.DISCOVERY_IMPORT_TEST) {
        try {
          await reviewImport(page, mode)
        } catch (error) {
          console.error((await page.locator("body").innerText()).slice(-900))
          throw error
        }
        await page.close()
        continue
      }
      await page.getByRole("button", { name: "Discovery", exact: true }).click()
      var picker = page.getByRole("combobox", { name: "Run", exact: true })
      await page.getByRole("button", { name: "New run", exact: true }).click()
      if (await page.getByRole("button", { name: "History" }).isVisible()) throw new Error("History shown for a draft")
      if (!/^run-\d{8}-\d{6}-[a-f0-9]{8}$/.test(await picker.inputValue())) throw new Error("Missing generated ID")
      await capture(page, mode + "-start")
      var started = Date.now()
      await page.getByRole("button", { name: "Preview sources" }).click()
      await page.locator(".discovery-estimate").getByText("docs/lookup", { exact: true }).waitFor({ state: "attached" })
      await capture(page, mode + "-preview")
      if (process.env.DISCOVERY_LIVE_TEST) {
        await page.getByText("1 eligible of 2000 inspected").waitFor()
        console.log(mode, "2,000-tool preview ms", Date.now() - started)
        await page.getByRole("combobox", { name: "Actions" }).selectOption("start")
        await page.getByRole("button", { name: "Advanced options" }).click()
        await page.getByLabel("Custom run ID").fill(mode)
        await page.getByLabel("docs", { exact: true }).check()
        await page.getByRole("button", { name: "Start discovery" }).evaluate(function(b) {
          b.click()
          b.click()
        })
        await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
        await page.getByText(/running · 1\//).waitFor()
        if (mode === "light") {
          await page.getByRole("button", { name: "Cancel run" }).click()
          started = Date.now()
          await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
          await page.getByText(/^(cancelled|Cancelled)$/).first().waitFor()
          console.log("Cancel acknowledgement ms", Date.now() - started)
          await page.locator(".discovery-panel .badge").filter({ hasText: /^Cancelled$/ }).waitFor()
        } else {
          await page.getByRole("button", { name: "Pages", exact: true }).click()
          await page.getByRole("button", { name: "Discovery", exact: true }).click()
          await page.waitForTimeout(2800)
          if (await picker.inputValue() !== mode) throw new Error("Did not reattach to newest run")
          await page.getByRole("button", { name: "Run overview" }).click()
          await page.getByText("Completed", { exact: true }).waitFor()
          console.log("Navigation during dispatch, status reattachment OK")
        }
        await page.close()
        continue
      }
      await page.getByText("1 eligible of 1 inspected").waitFor()
      await page.getByRole("combobox", { name: "Actions" }).selectOption("policy")
      await page.getByLabel("Maximum calls").fill("2")
      await page.getByRole("button", { name: "Check permissions" }).click()
      await page.getByText(/Up to 2 reads/).waitFor()
      await page.getByRole("combobox", { name: "Actions" }).selectOption("start")
      await page.getByRole("button", { name: "Advanced options" }).click()
      await page.getByLabel("Custom run ID").fill(mode)
      await page.getByLabel("Introduction (local ranking only)").fill("billing")
      await page.getByRole("button", { name: "Start discovery" }).click()
      await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click()
      await page.getByText("Cancelled.", { exact: true }).waitFor()
      await page.getByRole("button", { name: "Start discovery" }).click()
      await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
      if (process.env.DISCOVERY_APPROVAL_TEST) {
        await page.getByText("Awaiting approval for docs/lookup").waitFor()
        await page.getByRole("button", { name: "Review and resume" }).click()
        await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
        await page.getByText("Completed", { exact: true }).waitFor()
        console.log(mode, "approval and resume OK")
        await page.close()
        continue
      }
      await page.getByText("Completed", { exact: true }).waitFor()
      if (process.env.DISCOVERY_GAP_TEST) {
        await page.getByText(/Question pending/).waitFor()
        await page.getByRole("combobox", { name: "Actions" }).selectOption("clarify")
        await page.getByRole("combobox", { name: "Question" }).selectOption("Defer")
        await page.getByRole("button", { name: "Respond to question" }).click()
        await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
        await page.getByText(/Question deferred/).waitFor()
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("Gap overflow")
        console.log(mode, "pending question and deferral OK")
        await page.close()
        continue
      }
      await page.getByRole("button", { name: "Run details and usage" }).click()
      await page.getByText("1 documented at completion · 0 remaining").waitFor()
      await page.getByRole("button", { name: "Run details and usage" }).click()
      await capture(page, mode + "-run")
      await page.getByRole("button", { name: "Findings", exact: true }).click()
      await page.getByLabel("Question", { exact: true }).fill("What does invoice map to?")
      await page.getByRole("button", { name: "Search findings" }).click()
      await page.locator("p").filter({ hasText: "Documented in billing" }).waitFor()
      await page.locator(".discovery-edge > .disclosure-toggle").filter({ hasText: "maps to" }).click()
      await page.getByRole("button", { name: /^Explore / }).click()
      await page.getByText("No matching claims.").waitFor()
      await page.getByRole("button", { name: "Findings", exact: true }).click()
      await page.getByRole("button", { name: "Advanced options" }).click()
      await page.getByLabel("Workflow starting step").fill("missing")
      await page.getByRole("button", { name: "Search findings" }).click()
      await page.getByText("No supported answer for this query.", { exact: true }).waitFor()
      await page.getByRole("combobox", { name: "Actions" }).selectOption("refresh")
      await page.getByLabel("Refresh mode").selectOption("Reuse current revisions")
      await page.getByRole("button", { name: "Refresh evidence" }).click()
      await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
      await page.getByText(/1 explored · 0 reused · 1 eligible/).waitFor()
      await page.getByRole("button", { name: "Findings", exact: true }).click()
      await page.locator(".discovery-edge > .disclosure-toggle").filter({ hasText: "maps to" }).waitFor()
      await page.getByLabel("Graph layer").selectOption("evidence")
      await page.getByRole("button", { name: "Search findings" }).click()
      await page.getByText(/docs \/ lookup · manual/).waitFor()
      await page.getByRole("button", { name: "History" }).click()
      await page.getByRole("button", { name: "Revision details" }).click()
      await page.getByText(/Review revision [0-9a-f]/).waitFor()
      await page.locator(".discovery-edge > .disclosure-toggle").filter({ hasText: "maps to" }).click()
      await page.getByRole("button", { name: "Correct claim" }).click()
      await page.getByLabel("Reviewer", { exact: true }).fill("tester")
      await page.getByLabel("Corrected identifier").fill("replacement")
      await page.getByRole("button", { name: "Save correction" }).click()
      await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
      await page.getByText(/Publication conflict/).waitFor()
      await page.getByRole("button", { name: "Review uncertainty" }).click()
      await page.locator(".discovery-edge > .disclosure-toggle").filter({ hasText: "maps to" }).waitFor()
      await page.getByRole("button", { name: "Pages", exact: true }).click()
      await page.getByRole("button", { name: "Graph", exact: true }).click()
      var explore = page.getByRole("button", { name: "Explore discovery evidence" })
      await explore.click()
      await picker.selectOption(mode)
      await page.getByLabel("Graph layer").selectOption("uncertainty")
      await explore.press("Space")
      if (await picker.isVisible()) throw new Error("Discovery search did not collapse")
      await explore.press("Enter")
      if (await picker.inputValue() !== mode || await page.getByLabel("Graph layer").inputValue() !== "uncertainty") {
        throw new Error("Lost Discovery filters on returning to the graph")
      }
      await page.getByRole("button", { name: "Search findings" }).click()
      await page.locator(".discovery-edge > .disclosure-toggle").filter({ hasText: "maps to" }).waitFor()
      console.log(mode, "history, correction, hypotheses, embedded Graph OK")
      var overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      console.log(mode, "preview, cancel, start, query, expansion, workflow and refresh OK, overflow", overflow)
      if (overflow) throw new Error("Horizontal overflow")
      // Change session while a real response is held, then release it.
      var release
      var gate = new Promise(resolve => release = resolve)
      var received
      var ready = new Promise(resolve => received = resolve)
      await page.route("**/discovery/query", async function(route) {
        var response = await route.fetch()
        received()
        await gate
        await route.fulfill({ response: response })
      })
      var query = page.getByRole("button", { name: "Search findings" })
      await query.click()
      await ready
      await page.evaluate(() => StudioApi.mcpSession = crypto.randomUUID())
      release()
      await page.waitForFunction(() => !document.querySelector(".discovery-panel button:disabled"))
      if (await page.locator(".discovery-result").count()) throw new Error("Stale session receipt")
      console.log(mode, "stale session suppressed")
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
testStudio()
