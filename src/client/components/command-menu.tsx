import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { score, suggest } from "../find/suggest";
import { words } from "../find/match";
import { useOwner } from "../guests/guests";
import { COMMANDS, graphLink, isOwnerPage } from "../lib/commands";
import { placesQuery } from "../lib/queries";
import { readResultsHash, resultsLink } from "../lib/results-link";
import { remember } from "../lib/saved";
import { theme, type ThemeChoice } from "../lib/theme";
import { useSignOut } from "./sign-out-button";

interface Item {
  kind: string;
  title: string;
  /** Other words that find it. */
  also?: string;
  /** Either a page, or something to do. An action says what went wrong, or nothing when it worked. */
  to?: string;
  act?: () => Promise<string | undefined>;
}
const THEMES: [ThemeChoice, string][] = [["dark", "Use the dark theme"], ["light", "Use the light theme"], ["system", "Follow the system's theme"]];

/** Ctrl+K or Cmd+K: every page and action by name. Lookups and places work here as in the search box. */
export function CommandMenu() {
  const [text, setText] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const isOpen = text !== undefined;
  useEffect(() => {
    if (isOpen) dialog.current?.showModal();
  }, [isOpen]);
  // The browser gives the focus back at once, but reports the closing a moment later.
  const close = useCallback(() => { dialog.current?.close(); setText(undefined); }, []);
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || (!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey) return;
      // Behind the closed eye there is no site yet.
      if (opener.current?.closest("[inert]")) return;
      event.preventDefault();
      if (dialog.current) close();
      else setText("");
    };
    document.addEventListener("keydown", press);
    return () => { document.removeEventListener("keydown", press); };
  }, [close]);

  return (
    <>
      <button ref={opener} type="button" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onClick={() => { setText(""); }} className="px-2.5 py-1 text-sm text-accent hover:bg-accent-soft">
        Commands <kbd className="ml-1 hidden font-mono text-xs text-muted sm:inline">Ctrl K</kbd>
      </button>
      {isOpen ? (
        <dialog
          ref={dialog}
          aria-label="Commands"
          onClose={() => { setText(undefined); }}
          onClick={(event) => { if (event.target === dialog.current) close(); }}
          className="mx-auto mt-[10dvh] w-[calc(100%-1.5rem)] max-w-2xl border border-muted bg-panel p-0 text-ink shadow-lg backdrop:bg-black/50"
        >
          <Menu text={text} setText={setText} close={close} />
        </dialog>
      ) : null}
    </>
  );
}

function Menu({ text, setText, close }: { text: string; setText: (text: string) => void; close: () => void }) {
  const id = useId();
  const navigate = useNavigate();
  const owner = useOwner();
  const places = useQuery(placesQuery);
  const signOut = useSignOut();
  const [active, setActive] = useState(0);
  const [problem, setProblem] = useState<string>();
  const list = useRef<HTMLUListElement>(null);

  const actions = [...useHere(), ...THEMES.map(([choice, title]): Item => ({ kind: "Action", title, also: "theme mode colors", act: () => { theme.choose(choice); return Promise.resolve(undefined); } })), ...(signOut.possible ? [{ kind: "Action", title: "Sign out", also: "log out leave", act: signOut.run }] : [])];
  const typed = words(text);
  const found: Item[] = text.trim() === ""
    ? [...actions, ...COMMANDS.map(({ code, label, path }) => ({ kind: "Page", title: `${label} (${code})`, to: path }))]
    : [...actions.filter(({ title, also = "" }) => score(typed, `${title} ${also}`) > 0), ...suggest(text, places.data ?? [])];
  const items = found.filter(({ to }) => owner || to === undefined || !isOwnerPage(to));
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);

  const run = async ({ title, to, act }: Item) => {
    if (to !== undefined) {
      // As in the search box. Pages opened from the list of all pages are not searches.
      if (text.trim() !== "") remember({ to, title: title.slice(0, 120) });
      close();
      void navigate(to);
      document.getElementById("main")?.focus({ preventScroll: true });
      return;
    }
    const failed = await act?.();
    if (failed === undefined) close();
    else setProblem(failed);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined || items.length === 0) return;
    event.preventDefault();
    setActive((active + step + items.length) % items.length);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const chosen = items[active];
        if (chosen) void run(chosen);
      }}
    >
      <div className="flex border-b border-line">
        <input
          autoFocus
          type="text"
          aria-label="Find a command"
          value={text}
          onChange={(event) => { setText(event.target.value); setActive(0); setProblem(undefined); }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={items.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={items[active] ? `${id}-${active}` : undefined}
          maxLength={2_048}
          placeholder="Page, action, place or something to look up"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-h-11 min-w-0 flex-1 bg-page px-3"
        />
        <button type="button" onClick={close} className="min-h-11 px-3 font-medium text-accent hover:bg-accent-soft">Close</button>
      </div>
      {problem === undefined ? null : <p role="alert" className="px-3 py-2 text-bad">{problem}</p>}
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Commands" className="max-h-[60dvh] overflow-y-auto">
        {items.map((item, index) => (
          <li key={`${item.kind} ${item.title} ${item.to ?? ""}`} id={`${id}-${index}`} role="option" aria-selected={index === active} onPointerDown={(event) => { event.preventDefault(); }} onClick={() => { void run(item); }} className="flex cursor-pointer gap-3 px-3 py-2 text-sm hover:bg-accent-soft aria-selected:bg-accent-soft">
            <span className="w-16 shrink-0 text-muted">{item.kind}</span>
            <span className="min-w-0 wrap-anywhere">{item.title}</span>
          </li>
        ))}
      </ul>
      {items.length === 0 ? <p role="status" className="px-3 py-3 text-muted">No command has that name. Try another word.</p> : null}
    </form>
  );
}

/** What can be done with the search that is open. */
function useHere(): Item[] {
  const { pathname, hash } = useLocation();
  if (pathname !== "/results" && pathname !== "/graph") return [];
  const target = readResultsHash(hash);
  if (!target.ok) return [];
  const { indicator } = target;
  return [
    pathname === "/results" ? { kind: "Here", title: "Show this search as a graph", to: graphLink(indicator) } : { kind: "Here", title: "Open the results of this search", to: resultsLink(indicator) },
    { kind: "Here", title: "Copy this search", also: "clipboard", act: () => navigator.clipboard.writeText(indicator.value).then(() => undefined, () => "The browser did not allow copying.") },
  ];
}
