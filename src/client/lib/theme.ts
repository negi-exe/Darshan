export type ThemeChoice = "system" | "light" | "dark";

const KEY = "darshan-theme";
const systemDark = () => matchMedia("(prefers-color-scheme: dark)");

export function readThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

export function saveThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Storage can be blocked. The choice then lasts until the page is closed.
  }
}

/** Applies a choice and, for "system", follows later changes. Returns a clean-up function. */
export function applyTheme(choice: ThemeChoice): () => void {
  const media = systemDark();
  const apply = () => {
    const dark = choice === "dark" || (choice === "system" && media.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  };
  apply();
  media.addEventListener("change", apply);
  return () => {
    media.removeEventListener("change", apply);
  };
}
