// Run with DISCOVERY_STAGED_TEST=1 python3 tests/wikiDiscoveryStudio.py.
var chromium = require("playwright").chromium

// Start from a registered wiki with no profile and inspect a grounded line.
async function testStagedStudio() {
  var browser = await chromium.launch({ channel: "chrome", headless: true })
  var page = await browser.newPage()
  page.setDefaultTimeout(10000)

  // Use visible labels so these checks exercise the interactive workflow.
  async function click(name) {
    await page.getByRole("button", { name: name, exact: typeof name === "string" }).first().click()
  }

  try {
    var errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    await click(/Fixture ·/)
    await click("Import")
    await click("Explore with Discovery")
    var filters = page.locator("fieldset").filter({ has: page.getByLabel("Staged revision") }).last()
    await filters.getByRole("button", { name: "Advanced options" }).click()
    await page.getByText(/Read Office documents by sheet/).click()
    await click("Preview evidence")
    await page.getByLabel(/Part numbers for sample.xlsx/).fill("1")
    await page.getByText(/2 eligible ·/).first().waitFor()
    for (var scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width: scheme === "dark" ? 390 : 1300, height: 910 })
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error("overflow")
    }
    await page.getByText(/Allow the selected files/).first().click()
    await click("Prepare selected files")
    await page.getByText(/2 files prepared/).waitFor()
    await click("Validate")
    await page.getByText(/Valid ·/).first().waitFor()
    await click("Save and activate")
    await click("Confirm")
    await click("Preview sources")
    await page.getByText(/2 files · revision/).first().waitFor()
    await page.getByRole("combobox", { name: "Actions" }).selectOption("start")
    await click("Start discovery")
    await click("Confirm")
    await page.getByText("Completed", {exact:true}).first().waitFor()
    await click("Findings")
    await click("Search findings")
    await page.locator(".discovery-edge > .disclosure-toggle").first().waitFor()
    for (var toggle of await page.locator(".discovery-edge > .disclosure-toggle").all()) await toggle.click()
    await page.getByText(/guide \/ guide.md/).first().waitFor()
    if (errors.length) throw Error(errors.join("\n"))
    console.log("Staged citation displayed")

  } catch(e) {
    console.error((await page.locator("body").innerText()).slice(-1800))
    throw e
  } finally { await browser.close() }
}
testStagedStudio()
