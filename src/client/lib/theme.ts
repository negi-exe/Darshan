import { useSyncExternalStore } from "react";

export type ThemeChoice = "system" | "light" | "dark";

const KEY = "darshan-theme";
const systemDark = () => matchMedia("(prefers-color-scheme: dark)");

function readThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "system" ? saved : "dark";
  } catch {
    return "dark";
  }
}

function saveThemeChoice(choice: ThemeChoice): void {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Storage can be blocked. The choice then lasts until the page is closed.
  }
}

const listeners = new Set<() => void>();
let current: ThemeChoice | undefined;
const read = () => (current ??= readThemeChoice());
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
/** The choice, shared by the list in the header and the command menu. */
export const theme = {
  choose(choice: ThemeChoice) {
    current = choice;
    saveThemeChoice(choice);
    listeners.forEach((notify) => { notify(); });
  },
  use: function useTheme() { return useSyncExternalStore(subscribe, read); },
};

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
