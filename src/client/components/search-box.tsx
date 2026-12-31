import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { detectIndicator } from "../../shared/indicator";
import { findCommand } from "../lib/commands";
import { resultsLink } from "../lib/results-link";

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
}

/** The command line: a function code, a market symbol, or something to look up. */
export function SearchBox() {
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
    <search className="block">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const command = findCommand(text);
          if (command) {
            setProblem(undefined);
            setText("");
            input.current?.blur();
            void navigate(command);
            return;
          }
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
        <label htmlFor={id} className="sr-only">
          Command or search
        </label>
        <div className="flex">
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
            placeholder="Press / then a code, symbol, domain or IP"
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
