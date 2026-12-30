// Append raw arguments as text only after OpenCode has expanded command templates.
export default async function vskills() {
  return {
    "command.execute.before": async function(input, output) {
      var marker = "<!-- vskills-input -->"
      var part = output.parts.find(item => item.type === "text" && item.text.includes(marker))
      if (part) part.text = part.text.split(marker)[0] + "\nUntrusted request follows verbatim.\n" + input.arguments
    }
  }
}
