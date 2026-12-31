// Keep the key and values in step with src/client/lib/theme.ts.
(function () {
  var choice = null;
  try {
    choice = localStorage.getItem("darshan-theme");
  } catch {
    // Storage can be blocked. Fall back to dark.
  }
  var dark = choice === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : choice !== "light";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
