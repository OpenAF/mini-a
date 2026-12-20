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
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    await click(/Fixture ·/)
    await click("Discovery")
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
    console.log("Managed profile, scoped preview and cited line passed")
  } finally {
    await browser.close()
  }
}

testManagedStudio()
