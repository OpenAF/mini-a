// Shared result actions for chat and the tester. Icons are static application markup.
var miniAResultIcons = {
  "copy": "<rect x=\"9\" y=\"9\" width=\"13\" height=\"13\" rx=\"2\" ry=\"2\"></rect><path d=\"M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1\"></path>",
  "copyAll": "<path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"></path><rect x=\"8\" y=\"2\" width=\"8\" height=\"4\" rx=\"1\" ry=\"1\"></rect>",
  "branch": "<path d=\"M6 3v6a6 6 0 0 0 6 6h6\" /><circle cx=\"6\" cy=\"3\" r=\"2\"></circle><circle cx=\"18\" cy=\"15\" r=\"2\"></circle>",
  "retry": "<polyline points=\"23 4 23 10 17 10\"></polyline><polyline points=\"1 20 1 14 7 14\"></polyline><path d=\"M3.51 9a9 9 0 0 1 14.13-3.36L23 10M1 14l5.36 4.36A9 9 0 0 0 20.49 15\"></path>",
  "download": "<path d=\"M4 3h9l5 5v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z\"></path><polyline points=\"13 3 13 8 18 8\"></polyline><path d=\"M9 13h6\"></path><path d=\"M9 17h6\"></path>"
}

// Create an accessible button with the same icon and tooltip on both surfaces.
function miniAResultButton(icon, label) {
  var button = document.createElement("button")
  button.type = "button"
  button.title = label
  button.dataset.tooltip = label
  button.setAttribute("aria-label", label)
  var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  var attrs = { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": true }
  Object.keys(attrs).forEach(key => svg.setAttribute(key, attrs[key]))
  svg.innerHTML = miniAResultIcons[icon]
  button.append(svg)
  return button
}

// Confirm a copy without changing the action name used by assistive technology.
function miniAConfirmCopy(button) {
  if (!button) return
  var original = button.getAttribute("aria-label")
  button.title = "Copied!"
  button.classList.add("copied")
  clearTimeout(button.copyTimer)
  button.copyTimer = setTimeout(function() {
    button.title = original
    button.classList.remove("copied")
  }, 1500)
}

// Use the browser clipboard with fallbacks for restricted and HTTP contexts.
function copyToClipboard(text) {
    function manualCopy(value) {
        if (typeof window === 'undefined' || typeof window.prompt !== 'function') return false;
        try {
            const promptText = 'Unable to access the clipboard automatically. Copy the text below manually (Ctrl+C, Enter to close):';
            const result = window.prompt(promptText, value);
            return result !== null;
        } catch (error) {
            return false;
        }
    }

    function legacyCopy(value) {
        return new Promise((resolve, reject) => {
            const textarea = document.createElement('textarea');
            textarea.value = value;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            textarea.style.left = '0';
            textarea.style.top = '0';
            document.body.appendChild(textarea);

            const selection = document.getSelection();
            const previousRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

            textarea.focus();
            textarea.select();
            textarea.setSelectionRange(0, textarea.value.length);

            let succeeded = false;
            let copyError = null;
            try {
                succeeded = document.execCommand('copy');
            } catch (error) {
                copyError = error;
            } finally {
                document.body.removeChild(textarea);

                if (selection) {
                    selection.removeAllRanges();
                    if (previousRange) selection.addRange(previousRange);
                }
            }

            if (succeeded) {
                resolve();
            } else {
                if (manualCopy(value)) {
                    resolve();
                    return;
                }
                reject(copyError || new Error('Copy command failed'));
            }
        });
    }

    // Try modern clipboard API first and fall back only on failure
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    }

    // Fallback to legacy execCommand path (handles http/file contexts)
    return legacyCopy(text);
}
