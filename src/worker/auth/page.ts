import { html } from "hono/html";

export const SIGN_IN_PATH = "/auth/start";
export const STYLE_PATH = "/auth/sign-in.css";

/** The only page a signed-out visitor can see. It has no script and says nothing about what is inside. */
export function signInPage(message: string, canSignIn: boolean) {
  return html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <title>Sign in | Darshan</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="${STYLE_PATH}" />
  </head>
  <body>
    <main>
      <h1>Darshan</h1>
      <p>${message}</p>
      ${canSignIn ? html`<a href="${SIGN_IN_PATH}">Sign in with GitHub</a>` : ""}
    </main>
  </body>
</html>`;
}

// Colors match src/client/index.css. The app's own files stay behind the sign-in check.
export const SIGN_IN_CSS = `
:root { color-scheme: light; --page: #eef1f1; --panel: #fff; --line: #cdd5d6; --ink: #182326; --accent: #0f5a6e; --on-accent: #fff; }
@media (prefers-color-scheme: dark) {
  :root { color-scheme: dark; --page: #1a2124; --panel: #222b2f; --line: #3b484d; --ink: #e4eaeb; --accent: #86c5d8; --on-accent: #182326; }
}
* { box-sizing: border-box; }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 1rem; background: var(--page); color: var(--ink); font: 1rem/1.5 system-ui, sans-serif; }
main { width: 100%; max-width: 24rem; padding: 1.75rem; background: var(--panel); border: 1px solid var(--line); }
h1 { margin: 0; font-size: 1.375rem; font-weight: 600; }
p { margin: 0.5rem 0 1.25rem; }
a { display: inline-block; padding: 0.5rem 1rem; background: var(--accent); color: var(--on-accent); font-weight: 500; text-decoration: none; }
a:hover { text-decoration: underline; }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
`;
