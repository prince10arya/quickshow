/**
 * Turns CLIENT_URL into the list of browser origins allowed to call the API.
 *
 * A browser `Origin` header is only scheme + host + port, never a path or trailing slash, and `cors`
 * compares it as an exact string. So a value pasted as "https://app.vercel.app/" would never match.
 * Each entry is reduced to its origin, and several clients can be listed separated by commas.
 */
export const parseClientOrigins = (value: string | undefined): string[] => {
  const entries = (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const origins = entries.map((entry) => {
    try {
      return new URL(entry).origin;
    } catch {
      throw new Error(`CLIENT_URL contains "${entry}", which is not a valid URL (use e.g. https://app.example.com)`);
    }
  });
  return [...new Set(origins)];
};
