import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ command, isPreview }) => {
  // import.meta.env.DEV follows NODE_ENV. A build made with NODE_ENV=development
  // would keep the local sign-in bypass, so refuse to make one.
  if (command === "build" && process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
    throw new Error(`Refusing to build with NODE_ENV=${process.env.NODE_ENV}. Unset it and try again.`);
  }
  return {
    plugins: [react(), tailwindcss(), cloudflare()],
    build: {
      // Never inline files as data: URLs. The Content-Security-Policy allows
      // fonts and scripts from this origin only.
      assetsInlineLimit: 0,
    },
    server: { host: "localhost", strictPort: !isPreview },
  };
});
