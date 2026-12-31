import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { detectIndicator } from "../../shared/indicator";
import { resultsLink } from "../lib/results-link";

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
}

export function SearchBox({ compact = false }: { compact?: boolean }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const id = useId();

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
    <search className={compact ? "block" : "mb-7 block max-w-5xl"}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const detected = detectIndicator(text);
          if (!detected.ok) {
            setProblem(detected.message);
            input.current?.focus();
            return;
          }
          setProblem(undefined);
          setText("");
          input.current?.blur();
          void navigate(resultsLink(detected.indicator));
        }}
      >
        <label htmlFor={id} className={compact ? "sr-only" : "block text-sm text-muted"}>
          Search an indicator or organization <kbd className="ml-1 hidden border border-line px-1.5 font-mono text-xs md:inline">/</kbd>
        </label>
        <div className="mt-1 flex">
          <input
            ref={input}
            id={id}
            type="text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(undefined);
            }}
            maxLength={2_048}
            placeholder={compact ? "Look up a domain, IP or AS number" : undefined}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            aria-invalid={problem !== undefined}
            aria-describedby={problem === undefined ? undefined : `${id}-problem`}
            className="min-h-10 min-w-0 flex-1 border border-muted bg-panel px-3 font-mono aria-invalid:border-bad"
          />
          <button type="submit" className="min-h-10 border border-l-0 border-accent bg-accent px-4 font-medium text-panel hover:underline">
            Search
          </button>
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
