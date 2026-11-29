/* Apply the saved Studio theme before first paint (loaded blocking in <head>; the CSP forbids inline scripts). */
"use strict"

// A missing or unknown preference follows the operating system appearance.
try {
  var studioTheme = window.localStorage.getItem("mini-a-studio-theme")
  if (studioTheme === "light" || studioTheme === "dark") document.documentElement.dataset.theme = studioTheme
} catch (_) {
  // Storage can be unavailable (private mode, disabled cookies); keep the system appearance.
}
