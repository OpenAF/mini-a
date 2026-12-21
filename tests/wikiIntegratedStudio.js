// Exercise Ask, Wiki-wide scope, narrow inspection and the review-only queue against real Studio.
var chromium = require("playwright").chromium
var assert = require("node:assert/strict")

async function exercise() {
  var browser = await chromium.launch({ channel: "chrome", headless: true })
  var page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "light" })
  page.setDefaultTimeout(9500)
  var errors = []
  page.on("pageerror", e => errors.push(e.message))
  var button = name => page.getByRole("button", { name: name, exact: true })
  async function capture(name) {
    await page.waitForTimeout(200)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Overflow " + name)
    if (process.env.DISCOVERY_SHOTS) await page.screenshot({ path: process.env.DISCOVERY_SHOTS + "/" + name + ".png" })
  }

  try {
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    await page.getByRole("button", { name: /Fixture ·/ }).click()
    await page.getByLabel("Search mode").selectOption("Ask")
    await page.getByLabel("Search pages").fill("Is Bill a Document?")
    await button("Search").click()
    await button("Inspect evidence").waitFor()
    await capture("answer")
    await button("Inspect evidence").click()
    await page.locator(".onto-citation").first().waitFor()
    await capture("ontology")
    await page.emulateMedia({ colorScheme: "dark" })
    await button("Discovery").click()
    await page.getByText("MCP · billing", { exact: true }).waitFor()
    await button("Defer").first().click()
    await page.getByText(/· Deferred/).first().waitFor()
    await capture("queue")
    await button("Pages").click()
    await page.getByText("Billing.md", { exact: true }).first().waitFor()
    await button("Ontology").click()
    await page.setViewportSize({ width: 390, height: 844 })
    await button("Evidence").click()
    await page.locator(".onto-inspector .onto-related").first().click()
    await page.locator(".onto-citation").first().waitFor()
    await capture("mobile")
    // Both operations must identify the target and warn about discarded decisions.
    var dialog = page.getByRole("dialog")
    await button("Restart ontology").click()
    assert.match(await dialog.innerText(), /Fixture[\s\S]*1 page and 1 investigation decision\. This cannot be undone/)
    await dialog.getByText("Cancel").click()
    await page.locator(".onto-citation").first().waitFor()
    await button("Restart ontology").click()
    await dialog.getByText("Restart ontology", { exact: true }).click()
    await page.getByText(/Ontology restarted/).waitFor()
    await page.locator(".onto-node").first().waitFor({ state: "attached" })
    await button("Delete ontology").click()
    assert.match(await dialog.innerText(), /cannot be undone/)
    await capture("delete-warning")
    await dialog.getByText("Cancel").click()
    await page.locator(".onto-node").first().waitFor({ state: "attached" })
    await button("Delete ontology").click()
    await dialog.getByText("Delete ontology", { exact: true }).click()
    await page.getByText("Saved ontology deleted.").waitFor()
    await page.getByText("No relationships recorded for this snapshot.").waitFor()
    assert(await button("Delete ontology").isHidden())
    await button("Update from pages").click()
    await page.getByText(/Ontology updated/).waitFor()
    await page.locator(".onto-node").first().waitFor({ state: "attached" })
    assert.deepEqual(errors, [])
    console.log("Integrated Studio passed")
  } catch (e) {
    console.error(errors, (await page.locator("body").innerText()).slice(0, 1000))
    throw e
  } finally {
    await browser.close()
  }
}

exercise().catch(function(e) {
  console.error(e)
  process.exitCode = 1
})
