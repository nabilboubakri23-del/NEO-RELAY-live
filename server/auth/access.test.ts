import { describe, expect, it } from "vitest";
import { isOwnerEmail, OWNER_EMAIL } from "./access";

describe("owner access policy", () => {
  it("uses the configured owner email", () => {
    expect(OWNER_EMAIL).toBe("nabilboubakri23@gmail.com");
  });

  it("normalizes case and surrounding whitespace", () => {
    expect(isOwnerEmail("  NabilBoubakri23@Gmail.com ")).toBe(true);
  });

  it("rejects every other email", () => {
    expect(isOwnerEmail("someone@example.com")).toBe(false);
    expect(isOwnerEmail(null)).toBe(false);
  });
});
