// Decide a shared class name and record an exception in Studio, using the fixture's disposable admin session.
var [origin, token, theme, width, temp] = testArgs
var { cdp, evaluate, wait, click, viewport, close } = openChrome(temp, "manage-" + theme + width)
var shots = getEnv("MINIA_TEST_SCREENSHOTS")

// Fill a field by its label, as a person would.
function fill(label, value) {
  evaluate('(() => { const i = [...document.querySelectorAll(".family-panels label")].find(l => l.textContent.startsWith("' + label + '") && !l.hidden).querySelector("input,select"); i.value = ' +
    JSON.stringify(value) + '; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })) })()')
}

function picture(name) {
  assert(evaluate('document.documentElement.scrollWidth <= innerWidth'), name + " overflows")
  if (shots) writeBrowserScreenshot(joinPath(shots, "ontology-" + name + "-" + theme + "-" + width + ".png"), cdp("Page.captureScreenshot").data)
}

function accept() {
  wait('document.querySelector("dialog[open]")')
  evaluate('[...document.querySelectorAll("dialog[open] button")].find(b => b.value !== "cancel").click()')
  wait('document.body.innerText.includes("Selection revision") && !btn("Preview").matches(":disabled")')
}

try {
  viewport(theme, width)
  cdp("Page.navigate", { url: origin + "/#token=" + token })
  wait('document.body?.innerText.includes("Your wikis")')
  evaluate('window.btn = t => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === t)')
  click("B · Editable")
  wait('btn("Ontology Families") && !navigating')
  click("Ontology Families")
  wait('btn("Shared class names · 1") && !navigating')
  assert(evaluate('document.querySelector(".family-tree").innerText.includes("Ontology · 1 class, 0 entries")'), "Missing layer sizes")
  evaluate('document.querySelector(".family-tree").scrollIntoView()')
  picture("layers")

  // An ontology is applied from its preview, so this button leads there.
  click("Attach selection")
  wait('document.body.innerText.includes("Preview only") && !document.querySelector("dialog[open]")')
  click("Reload families")
  wait('btn("Shared class names · 1") && document.body.innerText.includes("Selection revision") && !btn("Preview").matches(":disabled")')

  // The button beside the open name fills the form. A missing name is asked for and nothing entered is lost.
  click("Shared class names · 1")
  click("Decide what “Client” means")
  wait('document.activeElement.value && document.activeElement.selectedOptions[0].textContent === "crm:Client"')
  fill("It means", evaluate('[...document.activeElement.options].find(o => o.textContent === "sales:Client").value'))
  click("Preview decision")
  wait('document.body.innerText.includes("Enter your name.")')
  fill("Your name", "x")
  evaluate('(() => { const box = btn("Preview decision").closest(".studio-disclosure"); const i = [...box.querySelectorAll("label")].find(l => l.textContent.startsWith("Your name")).querySelector("input"); i.value = "Ana" })()')
  picture("name-form")
  click("Preview decision")
  wait('btn("Save decision") && document.body.innerText.includes("Preview only")')
  assert(evaluate('!!btn("Entries that change class · 1")'), "The preview hides moved entries")
  click("Entries that change class · 1")
  assert(evaluate('/client → sales:Client · 2 entries, 1 page/i.test(document.body.innerText)'), "Missing moved entries")
  evaluate('btn("Save decision").scrollIntoView({ block: "center" })')
  picture("name-preview")
  click("Save decision")
  accept()
  click("Shared class names · 1")
  assert(evaluate('document.body.innerText.includes("Client means sales:Client in this wiki · Applied")'), "Decision was not saved")

  // Find a statement, choose what replaces it, and save the exception after its preview.
  click("Change an inherited statement")
  fill("Words in the statement", "nothing like this")
  click("Find statements")
  wait('document.body.innerText.includes("No inherited statement has these words.")')
  fill("Words in the statement", "maxCardinality")
  click("Find statements")
  wait('document.body.innerText.includes("1 statement found")')
  fill("In this wiki", "replace")
  fill("Replacement", "5")
  fill("Reason", "Shared accounts")
  click("Preview exception")
  wait('document.body.innerText.includes("Enter a reason and your name.")')
  fill("Your name", "Ana")
  picture("exception-form")
  click("Preview exception")
  wait('btn("Save exception")')
  click("Save exception")
  accept()
  click("Exceptions to inherited ontologies · 1")
  assert(evaluate('document.body.innerText.includes("Shared accounts") && !!btn("Remove this exception")'), "Exception was not saved")
  evaluate('btn("Remove this exception").scrollIntoView({ block: "center" })')
  picture("exception-list")
  click("Remove this exception")
  accept()
  assert(evaluate('!btn("Exceptions to inherited ontologies · 1")'), "Exception was not removed")
  print("Ontology management passed " + theme + " " + width)
} finally {
  close()
}
