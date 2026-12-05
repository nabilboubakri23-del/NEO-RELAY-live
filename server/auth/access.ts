/**
 * The owner/admin identity is configured only through the OWNER_EMAIL environment
 * variable on the server. It is never committed to the repository or sent to the browser.
 * Several admins can be listed comma-separated.
 */
function normalize(email: string): string {
  return email.trim().toLowerCase();
}

export function ownerEmails(): string[] {
  return (process.env.OWNER_EMAIL ?? "")
    .split(",")
    .map(normalize)
    .filter((value) => value.includes("@"));
}

export function ownerConfigured(): boolean {
  return ownerEmails().length > 0;
}

export function isOwnerEmail(email: string | null | undefined): boolean {
  if (typeof email !== "string") return false;
  const owners = ownerEmails();
  return owners.length > 0 && owners.includes(normalize(email));
}
