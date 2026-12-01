import { describe, expect, it } from "vitest";
import { csrfOriginAllowed } from "./auth/session";

function request(headers: Record<string, string>) {
  const normalized = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return { get: (name: string) => normalized[name.toLowerCase()], protocol: "https" } as never;
}

describe("auth request origin", () => {
  it("rejects state-changing requests with no Origin", () => {
    expect(csrfOriginAllowed(request({ host: "relay.example" }))).toBe(false);
  });

  it("accepts only the exact forwarded HTTPS origin", () => {
    expect(csrfOriginAllowed(request({ origin: "https://relay.example", host: "relay.example", "x-forwarded-proto": "https" }))).toBe(true);
    expect(csrfOriginAllowed(request({ origin: "https://attacker.example", host: "relay.example", "x-forwarded-proto": "https" }))).toBe(false);
  });
});
