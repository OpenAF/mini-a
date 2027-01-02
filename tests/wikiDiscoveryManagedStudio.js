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

  // Capture the setup form and the smaller active-run view on the same fixture.
  async function capture(name) {
    if (!process.env.DISCOVERY_SHOTS) return
    await page.screenshot({ path: process.env.DISCOVERY_SHOTS + "/" + name + ".png", fullPage: true })
  }

  try {
    page.on("pageerror", e => console.error(e.message))
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    await click(/Fixture ·/)
    await click("Discovery")
    // Reprocess from the saved evidence with the same model recipient.
    if (process.env.DISCOVERY_REPROCESS_TEST) {
      await page.getByText(/The model returned no findings/).waitFor()
      await click("Reprocess saved evidence")
      await page.getByRole("dialog").getByText(/fresh budget/).waitFor()
      await click("Confirm")
      await page.getByText(/A single label does not establish/).first().waitFor()
      for (var color of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: color })
        await page.setViewportSize({ width: color === "dark" ? 390 : 1300, height: 910 })
        await page.getByText(/Reprocessing · 1 of 1/).waitFor()
        await page.getByText(/Claims · 0 proposed/).waitFor()
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("Diagnostics overflow")
      }
      return
    }
    // Report failed investigations above the details, including on narrow screens.
    if (process.env.DISCOVERY_INCOMPLETE_TEST) {
      for (var scheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: scheme })
        await page.setViewportSize({ width: scheme === "dark" ? 390 : 1300, height: 910 })
        await page.getByText("Incomplete", { exact: true }).waitFor()
        if (process.env.DISCOVERY_INCOMPLETE_TEST === "size") {
          await page.getByText(/A reply exceeded the size limit/).waitFor()
          await page.getByText(/lookup · Discarded .*Per-call limit/).waitFor()
        } else await page.getByText(/The model chose a tool outside/).waitFor()
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("Status overflow")
      }
      return
    }

    // A blank goal cannot offer a start shortcut for an all-write selection.
    if (process.env.DISCOVERY_GOAL_TEST) {
      await click("New run")
      var goal = page.getByRole("textbox", { name: "Goal (required for automatic writes)" })
      for (var theme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: theme })
        await page.setViewportSize({ width: theme === "dark" ? 390 : 1300, height: 910 })
        await click("Preview sources")
        await page.getByText(/Enter a goal and preview again/).waitFor()
        if (await page.getByRole("button", { name: "Start discovery" }).count()) throw new Error("Blank goal allowed")
        await goal.fill("Insert order 42")
        await click("Preview sources")
        await page.getByRole("button", { name: "Start discovery" }).waitFor()
        await goal.fill("")
        await page.getByRole("button", { name: "Preview sources" }).waitFor()
      }
      console.log("Write-only preview, goal edits and start gating passed")
      return
    }

    // The operator can inspect schemas before granting any access.
    var pickerMcp = page.getByLabel("Existing MCP connection")
    await pickerMcp.waitFor()
    await capture("profile-setup")
    await click("Prepare new source")
    await page.getByLabel("Source method").waitFor()
    var prepare = page.getByRole("button", { name: "Prepare new source" })
    if (await prepare.isEnabled()) throw Error("Duplicate preparation")
    if ((await page.getByLabel("Source method").boundingBox()).y >= (await pickerMcp.boundingBox()).y) throw Error("Preparation separated from source picker")
    if (await page.getByRole("button", { name: "Import from another wiki" }).count()) throw Error("Unexpected import")
    await click("Close preparation")
    if (!await prepare.evaluate(b => b === document.activeElement)) throw Error("Lost focus after closing preparation")
    if (process.env.DISCOVERY_TEMPLATE_TEST) {
      await page.getByRole("combobox", { name: "Add source" }).selectOption({ label: "Template catalog · docs" })
      await click("Add")
      await click("Validate")
      await page.getByText(/Valid ·/).first().waitFor()
      await page.getByRole("combobox", { name: "Catalog ID" }).selectOption("docs")
      await page.locator("section.discovery-settings").filter({ has: page.getByText("MCP template catalog", { exact: true }) })
        .last().getByRole("button", { name: "Remove" }).click()
    }
    await pickerMcp.selectOption({ index: 2 })
    await click("Review tools")
    await page.getByText(/Cannot list tools.*MCP server/).waitFor()
    await click("Inspect tools")
    await page.getByText(/Cannot list tools.*MCP server/).waitFor()
    var database = process.env.DISCOVERY_DB_TEST
    if (database) {
      await page.getByRole("combobox", { name: "Add source" }).selectOption("mcp-3")
      await click("Add")
      await page.getByText(/1 of 3 tools eligible/).waitFor()
      if (!await page.getByLabel(/do-sql-query · read unavailable/).isDisabled()) throw new Error("SQL access")
      if (!await page.getByLabel(/do-dml-statement · read unavailable/).isDisabled()) throw new Error("DML access")
      await page.getByLabel("kb-do-get-client-info", { exact: true }).check()
      for (var flag of ["The account is read-only", "Results may be shared publicly", "The server enforces work limits", "Reads incur no charges"]) {
        await page.getByLabel(flag).check()
      }
      await click("Save defaults")
      await click("Confirm")
      await page.getByText(/Allowed reads · kb-do-get-client-info/).waitFor()
      await click("Inspect tools")
      await page.getByLabel("kb-do-get-client-info", { exact: true }).check()
      await click("Discovery defaults")
      await click("Review tools")
      var grant = page.getByLabel("Allow automatic writes · kb-do-dml-statement")
      if (await grant.isChecked()) throw new Error("Implicit write access")
      await grant.check()
      if (await page.getByLabel("The account is read-only").isChecked()) throw new Error("Contradictory access")
      await click("Save defaults")
      await page.getByText(/Allow automatic writes without further confirmation/).waitFor()
      await click("Confirm")
      await page.getByText(/Automatic writes · kb-do-dml-statement/).first().waitFor()
      await click("Inspect tools")
      await page.getByLabel("kb-do-dml-statement · automatic write", { exact: true }).check()
      if (!await page.getByLabel("kb-do-sql-query · unavailable", { exact: true }).isDisabled()) throw new Error("Unselected write")
      var pin = JSON.parse(await page.getByLabel("Advanced YAML or JSON profile").inputValue()).sources[1].mcp[0]
      if (!pin.write || pin.name !== "kb-do-dml-statement") throw new Error("Missing write pin")
      await click("Discovery defaults")
      await click("Reset defaults")
      await click("Confirm")
      await page.getByText(/Defaults saved. Tools are disabled/).waitFor()
    }
    await pickerMcp.selectOption({ index: 1 })
    await page.getByText(/Automatic ID · mcp-/).waitFor()
    for (var label of ["The account is read-only", "Results may be shared publicly", "The server enforces work limits", "Reads incur no charges"]) {
      var safeguard = page.getByLabel(label)
      if (await safeguard.isChecked()) throw new Error("Implicit authorization")
      await safeguard.check()
    }
    await click("Review tools")
    await page.getByLabel("lookup", { exact: true }).check()
    for (var scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width: scheme === "dark" ? 390 : 1300, height: 910 })
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("Settings overflow")
    }
    await click("Save defaults")
    await click("Confirm")
    await page.getByText(/Defaults saved. Inspect tools/).waitFor()
    await page.goto("about:blank")
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    await click(/Fixture ·/)
    await click("Discovery")
    await pickerMcp.selectOption({ index: 1 })
    await page.getByText(/Allowed reads · lookup/).waitFor()
    await click("Inspect tools")
    await page.getByLabel("lookup", { exact: true }).check()
    if (!process.env.DISCOVERY_NO_MODEL_TEST) {
      await page.getByLabel(/Share selected wiki excerpts/).check()
      await click("Validate")
      await page.getByText(/Valid ·/).first().waitFor()
    }
    await click("Discovery defaults")
    await click("Reset defaults")
    await click("Confirm")
    await page.getByText(/Defaults saved. Tools are disabled/).waitFor()
    if (process.env.DISCOVERY_NO_MODEL_TEST) {
      await page.getByText(/Configure OAF_LC_MODEL/).waitFor()
      console.log("MCP defaults without a configured model passed")
      return
    }
    await pickerMcp.selectOption({ index: 0 })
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
    await capture("profile-active")
    // Advice uses the chosen sources and model without overwriting the user's goal.
    var goalModel = page.getByRole("combobox", { name: "Goal model" })
    var draftGoal = page.getByRole("textbox", { name: /Goal/ })
    var current = page.getByRole("checkbox", { name: "current-wiki", exact: true })
    await draftGoal.fill("Preserve my draft")
    await current.uncheck()
    if (await goalModel.isVisible()) throw new Error("Goal suggestions should start collapsed")
    await click("Goal suggestions")
    await click("Suggest goal")
    await page.getByText("Compare reef using cited evidence.", { exact: true }).waitFor()
    if (await draftGoal.inputValue() !== "Preserve my draft") throw new Error("Overwrote draft")
    await current.check()
    if (await page.getByRole("button", { name: "Use goal" }).count()) throw new Error("Stale suggestion")
    await goalModel.selectOption({ index: 1 })
    await click("Suggest goal")
    await page.getByText(/The model reached its output limit/).first().waitFor()
    if (await draftGoal.inputValue() !== "Preserve my draft") throw new Error("Lost draft after truncation")
    await click("Suggest goal")
    await page.getByText(/429 output tokens/).waitFor()
    await click("Use goal")
    if (await draftGoal.inputValue() !== "Compare current-wiki and reef using cited evidence.") throw new Error("Incorrect source selection")
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("Goal controls overflow")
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
    // Wait for the new source picker before previewing the wiki-only profile.
    await page.getByRole("checkbox", { name: "reef", exact: true }).waitFor({ state: "detached" })
    await click("Preview sources")
    await page.getByText(/1 eligible page/).first().waitFor()
    await page.getByRole("combobox", { name: "Actions" }).selectOption("start")
    await click("Start discovery")
    await click("Confirm")
    await page.getByText("Completed", { exact: true }).waitFor()
    var actionMenu = page.getByRole("combobox", { name: "Actions", exact: true })
    await actionMenu.locator('option[value="resume"]:disabled').waitFor({ state: "attached" })
    await page.getByText(/This run is complete/).waitFor()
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
    console.error((await page.locator(".discovery-editor").allInnerTexts()).join(" ").slice(-800))
    throw error
  } finally {
    await browser.close()
  }
}

testManagedStudio()
