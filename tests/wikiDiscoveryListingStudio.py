"""Call capacity and listed item coverage in Studio. Requires Playwright (NODE_PATH) and local Chrome.

The engine side is covered by wikiDiscoveryListing.py. Here the run result is completed with a partial list, to check its display.
"""
import wikiDiscoveryContextStudio as studio

SEED = studio.SEED.replace("p.calls = 12", "p.calls = 64").replace("outputTokens: 2048,", "outputTokens: 1024, tokens: 32768,")

BROWSER = r"""
var chromium = require("playwright").chromium

// Add a partial list wherever a run result is returned.
function complete(value) {
  if (!value || typeof value !== "object") return
  if (value.exploration && value.exploration.sampleCoverage) {
    delete value.contextLimit
    value.incompleteReason = "unread_items"
    value.exploration.listCoverage = [{ source: "db", tool: "query", field: "table_name", total: 293, read: 40, unread: ["<b>orders</b>", "customers"] }]
  }
  Object.values(value).forEach(complete)
}

async function check() {
  var browser = await chromium.launch({ channel: "chrome" })
  try {
    var page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    var errors = []
    page.setDefaultTimeout(15000)
    page.on("pageerror", error => errors.push(error.message))
    await page.route("**/api/v1/**", async function(route) {
      var response = await route.fetch()
      var body
      try {
        body = await response.json()
      } catch (other) {
        return route.fulfill({ response: response })
      }
      complete(body)
      await route.fulfill({ response: response, json: body })
    })
    var capture = async function(name) {
      for (var scheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: scheme })
        await page.setViewportSize({ width: scheme === "dark" ? 390 : 1280, height: 900 })
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(name + " " + scheme + " overflow")
        if (process.env.DISCOVERY_SHOTS) await page.screenshot({ path: process.env.DISCOVERY_SHOTS + "/" + name + "-" + scheme + ".png", fullPage: true })
      }
      await page.setViewportSize({ width: 1280, height: 900 })
    }
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    var button = name => page.getByRole("button", { name: name, exact: true })
    await page.getByRole("button", { name: /Fixture ·/ }).click()
    await button("Discovery").click()

    await button("New run").click()
    await button("Preview sources").click()
    await button("Start discovery").click()
    await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
    await page.getByText("db · 40 of 293 listed items read · table_name · Not read: <b>orders</b>, customers…").waitFor({ timeout: 40000 })
    await page.getByText("Some listed items were not read. Narrow the goal").waitFor()
    await capture("coverage")

    // The limit from the saved profile allows 3 calls. Every related field updates the text.
    await page.locator(".discovery-editor .disclosure-toggle").first().click()
    await page.getByText("Up to 3 model calls per run · 9216 tokens reserved per call. The run token limit allows fewer than the 64 calls").waitFor()
    await capture("capacity")
    await page.getByRole("spinbutton", { name: "Maximum calls" }).fill("2")
    await page.getByText("Up to 2 model calls per run · 9216 tokens reserved per call.", { exact: true }).waitFor()
    await page.getByRole("spinbutton", { name: "Maximum calls" }).fill("64")
    await page.getByLabel("Run token limit (optional)").fill("")
    await page.getByText("Up to 64 model calls per run · 9216 tokens reserved per call.", { exact: true }).waitFor()
    await page.getByLabel("Input tokens per call (optional)").fill("32768")
    await page.getByText("Up to 64 model calls per run · 33792 tokens reserved per call.", { exact: true }).waitFor()
    if (errors.length) throw new Error(errors.join("; "))
    console.log("BROWSER PASS")
  } finally {
    await browser.close()
  }
}
check().catch(function(error) {
  console.error(error)
  process.exit(1)
})
"""

if __name__ == "__main__":
    studio.SEED, studio.BROWSER = SEED, BROWSER
    studio.exercise()
    print("Call capacity and listed item coverage PASS")
