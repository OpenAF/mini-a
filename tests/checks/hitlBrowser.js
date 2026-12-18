// Exercise production review controls with a disposable Chrome profile.
var source = readFixture("public/advanced.js")
var chrome = openChrome(testArgs[0], "hitl-chrome")
var page = `<!doctype html><meta charset="utf-8"><style>${readFixture("public/advanced.css")}</style>
<body class="mini-a-advanced"><dialog class="advanced-dialog"></dialog>
<script>
var dialog = document.querySelector("dialog"), dialogId, response
var bridge = { uuid: () => "session" }, asText = String, showError = console.error
async function api(data) { response = data }
${source.slice(source.indexOf("  const el ="), source.indexOf("  const input ="))}
${source.slice(source.indexOf("  function showDialog("), source.indexOf("  function promptText("))}
document.body.classList.toggle("markdown-body-dark", matchMedia("(prefers-color-scheme: dark)").matches)
showDialog({ id: "request", type: "choice", label: "Pending human review · action\\nOperation publish\\nTarget notes.md\\nReason strict review\\nRisk unknown · Impact may change resources",
  choices: ["Reject", "Approve once", "Request alternative", "Cancel"] })
</script>`

try {
  for (var [theme, width] of [["light", 980], ["dark", 980], ["light", 390], ["dark", 390]]) {
    chrome.viewport(theme, width)
    chrome.cdp("Page.navigate", { url: "data:text/html;base64," + encodeBase64(page) })
    chrome.wait("document.querySelector('dialog[open] button')")
    assert(chrome.evaluate("dialog.scrollWidth <= dialog.clientWidth && document.activeElement.textContent === 'Reject'"))
    assert.equal(chrome.evaluate("document.body.classList.contains('markdown-body-dark')"), theme === "dark")
    chrome.evaluate("dialog.querySelectorAll('button')[1].click()")
    chrome.wait("!dialog.open")
    assert.equal(chrome.evaluate("response.answer"), 1)
  }
} finally {
  chrome.close()
}
