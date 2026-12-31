// Keep the key and values in step with src/client/lib/theme.ts.
(function () {
  var choice = null;
  try {
    choice = localStorage.getItem("darshan-theme");
  } catch {
    // Storage can be blocked. Fall back to the system setting.
  }
  var dark = choice === "dark" || (choice !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
