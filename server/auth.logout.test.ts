import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { RELAY_SESSION_COOKIE_NAME } from "./auth/session";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(origin = "https://relay.example"): { ctx: TrpcContext; clearedCookies: CookieCall[] } {
  const clearedCookies: CookieCall[] = [];
  const headers = { origin, host: "relay.example" };

  const user: AuthenticatedUser = {
    id: 1,
    email: "nabilboubakri23@gmail.com",
    name: "Sample User",
    passwordHash: null,
    googleSub: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers,
      get(name: string) { return headers[name.toLowerCase() as keyof typeof headers]; },
    } as TrpcContext["req"],
    res: {
      clearCookie: (name: string, options: Record<string, unknown>) => {
        clearedCookies.push({ name, options });
      },
    } as TrpcContext["res"],
  };

  return { ctx, clearedCookies };
}

describe("auth.logout", () => {
  it("clears the session cookie and reports success", async () => {
    const { ctx, clearedCookies } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout();

    expect(result).toEqual({ success: true });
    expect(clearedCookies).toHaveLength(2);
    expect(clearedCookies[0]?.name).toBe(RELAY_SESSION_COOKIE_NAME);
    expect(clearedCookies[0]?.options).toMatchObject({
      secure: true,
      sameSite: "none",
      httpOnly: true,
      path: "/",
    });
    expect(clearedCookies[1]?.name).toBe("neo_relay_admin");
    expect(clearedCookies[1]?.options).toMatchObject({ secure: true, sameSite: "strict", httpOnly: true, path: "/api/admin" });
  });

  it("rejects mutations from an untrusted origin", async () => {
    const { ctx, clearedCookies } = createAuthContext("https://attacker.example");
    const caller = appRouter.createCaller(ctx);

    await expect(caller.auth.logout()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(clearedCookies).toHaveLength(0);
  });
});
