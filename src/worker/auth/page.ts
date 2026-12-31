import { html } from "hono/html";

export const SIGN_IN_PATH = "/auth/start";
export const GUEST_PATH = "/auth/guest";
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
      ${canSignIn ? html`<a href="${SIGN_IN_PATH}">Sign in with GitHub</a>
      <form method="post" action="${GUEST_PATH}">
        <h2>Guest pass</h2>
        <label>Id <input name="name" required maxlength="30" autocomplete="username" autocapitalize="none" spellcheck="false" /></label>
        <label>Code <input name="code" type="password" required maxlength="60" autocomplete="current-password" /></label>
        <button>Sign in as a guest</button>
      </form>` : ""}
    </main>
  </body>
</html>`;
}

// Colors match src/client/index.css. The app's own files stay behind the sign-in check.
export const SIGN_IN_CSS = `
:root { color-scheme: light; --page: #cfdedb; --panel: #fbf6e6; --line: #35545c; --ink: #17212b; --accent: #0f5a6e; --on-accent: #fff; }
@media (prefers-color-scheme: dark) {
  :root { color-scheme: dark; --page: #070a14; --panel: #0f1524; --line: #4d7f92; --ink: #f3efe0; --accent: #ffa62b; --on-accent: #0f1524; }
}
* { box-sizing: border-box; }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 1rem; background: var(--page); color: var(--ink); font: 1rem/1.5 system-ui, sans-serif; }
main { width: 100%; max-width: 24rem; padding: 1.75rem; background: var(--panel); border: 1px solid var(--line); box-shadow: 4px 4px 0 var(--line); }
h1 { margin: 0; font-size: 1.375rem; font-weight: 600; }
p { margin: 0.5rem 0 1.25rem; }
h2 { margin: 0; font-size: 1rem; font-weight: 600; }
form { display: grid; gap: 0.75rem; margin-top: 1.5rem; padding-top: 1.25rem; border-top: 1px solid var(--line); }
label { display: grid; gap: 0.25rem; }
input { min-width: 0; padding: 0.5rem; background: var(--page); color: var(--ink); border: 1px solid var(--line); border-radius: 0; font: inherit; }
button { justify-self: start; padding: 0.5rem 1rem; background: none; color: var(--accent); border: 1px solid var(--line); font: inherit; font-weight: 500; cursor: pointer; }
a { display: inline-block; padding: 0.5rem 1rem; background: var(--accent); color: var(--on-accent); font-weight: 500; text-decoration: none; }
a:hover { text-decoration: underline; }
:is(a, input, button):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
`;
