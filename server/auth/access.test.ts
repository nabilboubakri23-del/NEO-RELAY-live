import { afterEach, describe, expect, it } from "vitest";
import { isOwnerEmail, ownerConfigured } from "./access";

const original = process.env.OWNER_EMAIL;
afterEach(() => { process.env.OWNER_EMAIL = original; });

describe("owner access policy", () => {
  it("reads the owner from the OWNER_EMAIL environment variable", () => {
    process.env.OWNER_EMAIL = "owner@example.com";
    expect(ownerConfigured()).toBe(true);
    expect(isOwnerEmail("owner@example.com")).toBe(true);
  });

  it("normalizes case and surrounding whitespace", () => {
    process.env.OWNER_EMAIL = " Owner@Example.com ";
    expect(isOwnerEmail("  OWNER@example.COM ")).toBe(true);
  });

  it("supports several comma-separated admins", () => {
    process.env.OWNER_EMAIL = "a@example.com, b@example.com";
    expect(isOwnerEmail("b@example.com")).toBe(true);
  });

  it("rejects every other email", () => {
    process.env.OWNER_EMAIL = "owner@example.com";
    expect(isOwnerEmail("someone@example.com")).toBe(false);
    expect(isOwnerEmail(null)).toBe(false);
  });

  it("fails closed when OWNER_EMAIL is missing", () => {
    delete process.env.OWNER_EMAIL;
    expect(ownerConfigured()).toBe(false);
    expect(isOwnerEmail("owner@example.com")).toBe(false);
  });
});
