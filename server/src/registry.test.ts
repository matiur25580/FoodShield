import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";

describe("organization registry authorization boundary", () => {
  it("requires authentication for facilities and suppliers", async () => {
    const facilities = await request(app).get("/api/v1/facilities");
    const suppliers = await request(app).get("/api/v1/suppliers");
    expect(facilities.status).toBe(401);
    expect(facilities.body.error.code).toBe("UNAUTHENTICATED");
    expect(suppliers.status).toBe(401);
  });

  it("rejects malformed registration input before persistence", async () => {
    const response = await request(app).post("/api/v1/auth/register").send({
      organizationName: "x", organizationSlug: "INVALID SLUG", name: "A", email: "not-an-email", password: "short"
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("requires authentication for organization membership data", async () => {
    const response = await request(app).get("/api/v1/organization/members");
    expect(response.status).toBe(401);
  });
});