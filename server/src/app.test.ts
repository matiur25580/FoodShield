import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";

describe("FoodShield API foundation", () => {
  it("exposes API metadata", async () => {
    const response = await request(app).get("/api/v1");
    expect(response.status).toBe(200);
    expect(response.body.name).toBe("FoodShield API");
  });

  it("exposes a health endpoint", async () => {
    const response = await request(app).get("/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });

  it("returns a structured 404", async () => {
    const response = await request(app).get("/missing");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });
});