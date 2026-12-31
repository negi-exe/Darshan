import { useEffect, useState } from "react";
import { applyTheme, readThemeChoice, saveThemeChoice, type ThemeChoice } from "../lib/theme";

export function ThemeSelect() {
  const [choice, setChoice] = useState<ThemeChoice>(readThemeChoice);
  useEffect(() => applyTheme(choice), [choice]);
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      <span className="sr-only sm:not-sr-only">Theme</span>
      <select
        value={choice}
        onChange={(event) => {
          const next = event.target.value as ThemeChoice;
          saveThemeChoice(next);
          setChoice(next);
        }}
        className="min-h-8 border border-line bg-panel px-0.5 sm:px-1.5 text-ink"
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
