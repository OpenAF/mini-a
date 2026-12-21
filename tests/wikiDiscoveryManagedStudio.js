// Run with DISCOVERY_MANAGED_TEST=1 python3 tests/wikiDiscoveryStudio.py.
var chromium = require("playwright").chromium

// Start from a registered wiki with no profile and inspect a grounded line.
async function testManagedStudio() {
  var browser = await chromium.launch({ channel: "chrome", headless: true })
  var page = await browser.newPage()
  page.setDefaultTimeout(10000)

  // Use visible labels so these checks exercise the interactive workflow.
  async function click(name) {
    await page.getByRole("button", { name: name, exact: typeof name === "string" }).first().click()
  }

  try {
    page.on("pageerror", e => console.error(e.message))
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    await click(/Fixture ·/)
    await click("Discovery")
    var share = page.getByLabel(/Share selected wiki excerpts/)
    var model = page.getByRole("combobox", { name: "Exploration model" })
    await share.check()
    await model.selectOption({ index: 1 })
    if (await share.isChecked()) throw new Error("Sharing was transferred to a different recipient")
    await share.check()
    await page.getByLabel("Run token limit (optional)").fill("36000")
    await page.getByLabel("Run cost limit in USD (optional)").fill("0.12")
    await click("Inspect tools")
    await page.getByLabel("collections", { exact: true }).check()
    if (!await page.getByLabel("write · unavailable").isDisabled()) throw new Error("Unsafe grant")
    await click("Input schema")
    var editor = page.getByLabel("Advanced YAML or JSON profile")
    var profile = JSON.parse(await editor.inputValue())
    if (profile.sources[1].mcp[0].name !== "collections" || !profile.exploration || JSON.stringify(profile).includes("stdio")) throw new Error("Invalid profile")
    if (profile.exploration.tokens !== 36000 || profile.exploration.maxCostUsd !== 0.12 ||
        JSON.stringify(profile).includes("fake-studio-secret")) throw new Error("Wrong model budget or credential exposure")
    for (var mode of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: mode })
      await page.setViewportSize({ width: mode === "dark" ? 390 : 1300, height: 910 })
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(mode + " picker overflow")
    }
    // A saved native grant must survive the registry reload and preview without a model call.
    await click("Save and activate")
    await click("Confirm")
    await click("Preview sources")
    await page.getByText("reef · 1 authorized tool", { exact: true }).waitFor()
    await page.getByText("Configure", { exact: true }).first().click()
    if (!(await model.inputValue()).includes("studio-main") || !await share.isChecked()) throw new Error("Missing model consent")
    if (await page.getByLabel("Run cost limit in USD (optional)").inputValue() !== "0.12") throw new Error("Missing ceiling")
    await click("Inspect tools")
    if (!await page.getByLabel("collections", { exact: true }).isChecked()) throw new Error("Missing grant")
    await page.getByLabel("collections", { exact: true }).uncheck()
    await share.uncheck()
    await page.getByLabel("Discover topics and Graph V2 concepts").uncheck()
    await page.getByRole("combobox", { name: "Scope" }).selectOption("pages")
    await click("Browse paths")
    await page.getByLabel("Guide.md", { exact: true }).check()
    await click("Validate")
    await page.getByText(/Valid ·/).first().waitFor()
    for (var mode of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: mode })
      await page.setViewportSize({ width: mode === "dark" ? 390 : 1300, height: 910 })
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(mode + " editor overflow")
    }
    await click("Save and activate")
    await click("Confirm")
    await click("Preview sources")
    await page.getByText(/1 eligible page/).first().waitFor()
    await page.getByRole("combobox", { name: "Actions" }).selectOption("start")
    await click("Start discovery")
    await click("Confirm")
    await page.getByText("Completed", { exact: true }).waitFor()
    await click("Findings")
    await click("Search findings")
    await page.locator(".discovery-edge > .disclosure-toggle").first().click()
    await page.getByText(/Guide.md · Line/).first().waitFor()
    await click("Show line 3")
    await page.locator(".discovery-citation").filter({ hasText: "Invoice requires Record" }).waitFor()
    // Generate a second ID, then remove just that run and return to the first.
    var picker = page.getByRole("combobox", { name: "Run", exact: true })
    var first = await picker.inputValue()
    await click("New run")
    var second = await picker.inputValue()
    if (!first || first === second) throw new Error("Missing fresh run ID")
    await click("Preview sources")
    await click("Start discovery")
    await click("Confirm")
    await page.getByText("Completed", { exact: true }).waitFor()
    await click("Pages")
    await click("Discovery")
    await page.getByText("Completed", { exact: true }).waitFor()
    if (await picker.inputValue() !== second) throw new Error("Wrong latest run")
    await click("Delete run")
    await page.getByRole("dialog").getByText("Cancel").click()
    if (await picker.inputValue() !== second) throw new Error("Cancel changed selection")
    await click("Delete run")
    await page.getByRole("dialog").getByText("Delete run", { exact: true }).click()
    await picker.locator('option[value="' + second + '"]').waitFor({ state: "detached" })
    if (await picker.inputValue() !== first) throw new Error("Previous run not selected")
    // Surface the Current wiki run in Wiki-wide without building a page ontology.
    await click("Ontology")
    await page.getByRole("combobox", { name: "Scope", exact: true }).selectOption("Wiki-wide")
    await page.getByText("Ontology sources", { exact: true }).click()
    await page.getByLabel("Wiki pages", { exact: true }).uncheck()
    await page.getByLabel(first, { exact: true }).check()
    await click("Preview sources")
    await page.getByText(/1 documented, 0 stale/).waitFor()
    await click("Save sources")
    await page.getByText("Sources saved.", { exact: true }).waitFor()
    await page.locator(".onto-node").first().waitFor({ state: "attached" })
    // Restore the page-only selection and finish the existing removal flow.
    await page.getByLabel("Wiki pages", { exact: true }).check()
    await page.getByLabel(first, { exact: true }).uncheck()
    await click("Save sources")
    await page.getByText("No relationships recorded for this snapshot.", { exact: true }).waitFor()
    await click("Discovery")
    await page.getByText("Completed", { exact: true }).waitFor()
    await click("Delete run")
    await page.getByRole("dialog").getByText("Delete run", { exact: true }).click()
    await page.getByRole("button", { name: "Preview sources" }).waitFor()
    if ([first, second, ""].includes(await picker.inputValue())) throw new Error("Missing draft after delete")
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("Run picker overflow")
    console.log("Managed profile, scoped preview and cited line passed")
  } catch (error) {
    console.error((await page.locator(".discovery-panel").allInnerTexts()).join(" ").slice(-800))
    throw error
  } finally {
    await browser.close()
  }
}

testManagedStudio()
