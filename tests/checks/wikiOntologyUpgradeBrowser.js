// Review and apply a new ontology version in Studio, using the fixture's disposable admin session.
var [origin, token, theme, width, temp, pin] = testArgs
var { cdp, evaluate, wait, click, viewport, close } = openChrome(temp, "ontology-" + theme + width)
var shots = getEnv("MINIA_TEST_SCREENSHOTS")
try {
  viewport(theme, width)
  cdp("Page.navigate", { url: origin + "/#token=" + token })
  wait('document.body?.innerText.includes("Your wikis")')
  evaluate('window.btn = t => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === t)')
  click("B · Editable")
  wait('btn("Ontology Families") && !navigating')
  click("Ontology Families")
  wait('btn("Preview") && !navigating')
  assert(evaluate('document.body.innerText.includes("assets 2 is available")'), "Missing upgrade notice")

  // Select only the new version, then review what it changes.
  evaluate('document.querySelectorAll(".family-choices")[0] && [...document.querySelectorAll(".family-choices input")].filter(i => /^[0-9a-f]{64}$/.test(i.value) && i.checked !== (i.value === "' + pin + '") && i.closest("fieldset").querySelector("legend").textContent === "Approved base digests").forEach(i => i.click())')
  click("Preview")
  wait('document.body.innerText.includes("Exceptions to decide")')
  assert(evaluate('!btn("Apply reviewed rebase") && btn("Preview with these decisions").disabled'), "A stale exception needs a decision")
  if (shots) {
    evaluate('[...document.querySelectorAll("h4")].find(h => h.textContent.includes("Exceptions to decide")).scrollIntoView()')
    writeBrowserScreenshot(joinPath(shots, "ontology-exceptions-" + theme + "-" + width + ".png"), cdp("Page.captureScreenshot").data)
  }
  evaluate('[...document.querySelectorAll("select")].filter(s => [...s.options].some(o => o.value === "Keep for the new version")).forEach(s => { s.value = "Keep for the new version"; s.dispatchEvent(new Event("change", { bubbles: true })) })')
  wait('btn("Preview with these decisions") && !btn("Preview with these decisions").disabled')
  click("Preview with these decisions")
  wait('btn("Apply reviewed rebase")')
  assert(evaluate('!!btn("Renamed · 1") && !!btn("Added · 1")'), "Missing grouped changes")
  click("Renamed · 1")
  assert(evaluate('document.body.innerText.includes("Client → Customer · 2 entries, 1 page")'), "Missing use in this wiki")
  assert(evaluate('document.documentElement.scrollWidth <= innerWidth'), "Ontology preview overflows")
  if (shots) {
    evaluate('[...document.querySelectorAll("h4")].find(h => h.textContent.includes("Changes to this wiki")).scrollIntoView()')
    writeBrowserScreenshot(joinPath(shots, "ontology-upgrade-" + theme + "-" + width + ".png"), cdp("Page.captureScreenshot").data)
  }

  // The reviewed digest travels with the confirmed change.
  click("Apply reviewed rebase")
  wait('document.querySelector("dialog[open]")')
  evaluate('document.querySelector("dialog[open] button[value=cancel]") && [...document.querySelectorAll("dialog[open] button")].find(b => b.value !== "cancel").click()')
  wait('document.body.innerText.includes("Selection revision") && !btn("Preview").matches(":disabled")')
  assert(evaluate('!document.body.innerText.includes("assets 2 is available")'), "Upgrade was not applied")
  print("Ontology upgrade passed " + theme + " " + width)
} finally {
  close()
}
