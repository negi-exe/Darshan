/** Stands in for an email address. Has no space, so the address around it stays one word. */
export const EMAIL_REMOVED = "[email-removed]";
// The @ of an address inside a link is often written %40, or %2540 when the link is inside another.
const EMAIL = /[\w.+-]{1,64}(?:@|%(?:25)*40)(?:[\w-]{1,63}\.){1,8}[a-z]{2,24}/gi;

/** Phishing links often hold the address of the person they were sent to. Darshan does not keep people. */
export function withoutEmails<T>(value: T): T {
  if (typeof value === "string") return value.replace(EMAIL, EMAIL_REMOVED) as T;
  if (Array.isArray(value)) return value.map(withoutEmails) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withoutEmails(inner as unknown)])) as T;
  return value;
}
