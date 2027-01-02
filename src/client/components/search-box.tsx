import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { destination, suggest, type Suggestion } from "../find/suggest";
import { useOwner } from "../guests/guests";
import { isOwnerPage } from "../lib/commands";
import { placesQuery } from "../lib/queries";
import { recent, remember } from "../lib/saved";

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
}

/** The command line: a code, a symbol, something to look up, or words to search the live data for. */
export function SearchBox() {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const places = useQuery({ ...placesQuery, enabled: open });
  const before = recent.use();
  const owner = useOwner();
  const all: Suggestion[] = !open ? [] : text.trim() ? suggest(text, places.data ?? []) : before.map((link) => ({ kind: "Recent", ...link }));
  const options = all.filter(({ to }) => owner || !isOwnerPage(to));

  const go = (to: string, title: string) => {
    remember({ to, title: title.slice(0, 120) });
    setProblem(undefined);
    setText("");
    setOpen(false);
    setActive(-1);
    input.current?.blur();
    void navigate(to);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length > 0) {
      event.preventDefault();
      // One place before the first option is the text itself.
      const places = options.length + 1;
      setActive((active + 1 + (event.key === "ArrowDown" ? 1 : -1) + places) % places - 1);
    }
  };

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener("keydown", focus);
    return () => {
      document.removeEventListener("keydown", focus);
    };
  }, []);

  return (
    <search className="block">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const chosen = options[active];
          const target = chosen ?? destination(text, places.data ?? []);
          if ("to" in target) {
            go(target.to, chosen?.title ?? text.trim());
            return;
          }
          setProblem(target.problem);
          setOpen(false);
          input.current?.focus();
        }}
      >
        <label htmlFor={id} className="sr-only">
          Command or search
        </label>
        <div className="relative flex">
          <input
            ref={input}
            id={id}
            type="text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(undefined);
              setOpen(true);
              setActive(-1);
            }}
            onFocus={() => { setOpen(true); }}
            onBlur={() => { setOpen(false); }}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={options.length > 0}
            aria-controls={`${id}-options`}
            aria-activedescendant={options[active] ? `${id}-${active}` : undefined}
            maxLength={2_048}
            placeholder="Press / to search, ask or enter a code"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            aria-invalid={problem !== undefined}
            aria-describedby={problem === undefined ? undefined : `${id}-problem`}
            className="min-h-9 min-w-0 flex-1 border border-muted bg-page px-3 font-mono text-accent placeholder:text-muted aria-invalid:border-bad"
          />
          <button type="submit" className="min-h-9 border border-l-0 border-accent bg-accent px-4 font-medium text-panel hover:underline">
            Go
          </button>
          <ul id={`${id}-options`} role="listbox" aria-label="Suggestions" hidden={options.length === 0} className="absolute inset-x-0 top-full z-20 max-h-96 overflow-y-auto border border-t-0 border-muted bg-panel shadow-lg">
            {options.map(({ kind, title, to }, index) => (
              // Pressing keeps the focus in the box, so that the list stays until the click arrives.
              <li key={`${kind} ${to}`} id={`${id}-${index}`} role="option" aria-selected={index === active} onPointerDown={(event) => { event.preventDefault(); }} onClick={() => { go(to, title); }} className="flex cursor-pointer gap-3 px-3 py-1.5 text-sm hover:bg-accent-soft aria-selected:bg-accent-soft">
                <span className="w-16 shrink-0 text-muted">{kind}</span>
                <span className="min-w-0 wrap-anywhere">{title}</span>
              </li>
            ))}
          </ul>
        </div>
        {problem === undefined ? null : (
          <p id={`${id}-problem`} role="alert" className="mt-1.5 text-bad">
            {problem}
          </p>
        )}
      </form>
    </search>
  );
}
