import path from "node:path";

export const PORT = 8799;
export const TEAM = "https://e2e-team.cloudflareaccess.com";
export const AUDIENCE = "e".repeat(64);
export const OWNER = "owner@example.com";
export const TOKEN_FILE = path.join(import.meta.dirname, "../.tmp/e2e/tokens.json");
