// A bullet or version change may start at the next window, but cannot infer its own context.
load("tests/wiki-semantic/clauses.js")

var caption = "The workstation shows the following columns:\n"
var column = "* `USERS` lists the names of the operators in the queue."
var version = "\n   .. versionchanged:: 2.4\n"
var option = "      The *input* argument supports a :term:`file object`."

// Both endpoints, the qualifier and the original combined span must survive.
function checkPair(left, right, subject, predicate, object) {
  var rows = scan("", left, right)
  var row = rows[0]
  if (rows.length !== 1 || row.subjectLabel !== subject || row.predicate !== predicate ||
      row.objectLabel !== object || row.passage.passageId !== "b" || row.witness.passage.passageId !== "a" ||
      row.statementSpan.qualifier !== left.trim() || row.statementSpan.textHash !== sha1((left + right).trim())) {
    throw "invalid documentation citation " + JSON.stringify(rows)
  }
  if (scan("", left, right, true).length || scan("~~~\n", left, right).length ||
      scan("", left, right + " However, exceptions apply.").length || scan("", "See below.\n", right).length) {
    throw "unverified introduction"
  }
}

checkPair(caption, column, "USERS", "lists", "names of the operators in the queue")
checkPair(version, option, "input argument", "supports", "file object")
if (scan("", caption.replace("shows", "never shows"), column).length ||
    scan("", version, option.replace("supports", "no longer supports")).length ||
    scan("", version, option.replace("file object", "call()")).length) throw "unsupported documentation"
print("PASS version and column introductions")
