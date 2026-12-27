// Use the Studio fixture's disposable admin session, never an existing browser.
var [origin, token, theme, width, temp] = testArgs
var { cdp, evaluate, wait, click, viewport, close } = openChrome(temp, "families-" + theme + width)
try {
  viewport(theme, width)
  cdp("Page.navigate", { url: origin + "/#token=" + token })
  wait('document.body?.innerText.includes("Your wikis")')
  evaluate('window.btn = t => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === t)')
  click("B · Editable")
  wait('btn("Ontology Families") && !navigating')
  click("Ontology Families")
  wait('btn("Preview") && !navigating')
  click("Suggest bases")
  wait('btn("Preview core v1")')
  click("Preview core v1")
  wait('document.body.innerText.includes("Preview only")')
  assert(evaluate('document.querySelector(".family-tree strong").textContent.includes("core v1")'), "Missing version node")
  assert(evaluate('btn("Apply reviewed rebase") && !!btn("Review proposal")'), "Missing review controls")
  assert(evaluate('document.documentElement.scrollWidth <= innerWidth'), "Family form overflows")
  print("Family preview passed " + theme + " " + width)
} finally {
  close()
}
