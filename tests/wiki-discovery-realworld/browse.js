var chromium = require("playwright").chromium

// Follow real folder links, then verify back navigation and viewport fit.
async function browse() {
  var browser = await chromium.launch({ channel: "chrome", headless: true })
  try {
    for (var theme of ["light", "dark"]) {
      var page = await browser.newPage({ colorScheme: theme, viewport: { width: theme === "light" ? 1280 : 390, height: 850 } })
      await page.route("**/*", route => route.request().url().startsWith(process.env.STUDIO_URL) ? route.continue() : route.abort())
      await page.goto(process.env.STUDIO_URL + "browse?wiki=kube#token=" + process.env.STUDIO_TOKEN)
      for (var part of ["concepts/", "workloads/", "controllers/", "deployment.md"]) {
        await page.locator(".browse-list a").filter({ hasText: part }).first().click({ timeout: 15000 })
      }
      await page.locator("article").filter({ hasText: "ReplicaSet" }).waitFor()
      var overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      await page.screenshot({ path: process.env.R + "/" + theme + ".png" })
      await page.goBack()
      await page.locator(".browse-list a").filter({ hasText: "deployment.md" }).first().waitFor()
      console.log(JSON.stringify({ theme: theme, overflow: overflow, history: true }))
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
browse().catch(function(e) {
  console.error(e.message)
  process.exitCode = 1
})
