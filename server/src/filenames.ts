// File-name clean-up shared by the upload route and the seed script (so both agree on names).
import path from "node:path";

export const MAX_NAME = 120;

/** Strips folders, control characters and characters Windows can't show; caps the length. */
export function cleanFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? ""; // both / and \ (Windows paths)
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/\s+/g, " ").trim();
  // Count characters, not UTF-16 units, so an emoji is never cut in half.
  const chars = Array.from(clean);
  if (chars.length <= MAX_NAME) return clean;
  const ext = Array.from(path.extname(clean));
  return chars.slice(0, MAX_NAME - ext.length).join("") + ext.join("");
}
