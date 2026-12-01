import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password.js";
import { issueAccessToken, verifyAccessToken } from "./token.js";

describe("credential security", () => {
  it("verifies salted password hashes without accepting a wrong password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash).not.toContain("correct horse");
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(true);
    expect(await verifyPassword("incorrect password", hash)).toBe(false);
  });

  it("validates signed access tokens and rejects tampering", () => {
    const token = issueAccessToken({ sub: "user-1", organizationId: "org-1", role: "owner" });
    expect(verifyAccessToken(token)?.organizationId).toBe("org-1");
    expect(verifyAccessToken(`${token.slice(0, -1)}x`)).toBeNull();
    expect(verifyAccessToken("not-a-token")).toBeNull();
  });
});