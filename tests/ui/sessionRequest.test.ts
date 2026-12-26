import { sessionJsonRequest } from "@/shared/api/sessionRequest";
import { describe, expect, it, vi } from "vitest";

describe("session CSRF recovery", () => {
  it("recovers a missing proof and retries an authentication-rejected delete once", async () => {
    window.sessionStorage.removeItem("pvlog.csrf-token");
    const path = "/api/v1/systems/temporary";
    const fetchMock = vi.fn(async (resource: string, init?: RequestInit) => {
      if (resource === "/api/v1/session") {
        return Response.json(
          { authenticated: true },
          { headers: { "x-csrf-token": "recovered" } },
        );
      }
      const headers = new Headers(init?.headers);
      expect(init?.method).toBe("DELETE");
      expect(headers.get("x-confirm-delete")).toBe("true");
      expect(headers.get("if-match")).toBe('"1"');
      return headers.get("x-csrf-token") === "recovered"
        ? new Response(null, { status: 204 })
        : Response.json({ title: "authentication_failed" }, { status: 401 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      sessionJsonRequest(path, {
        method: "DELETE",
        headers: { "x-confirm-delete": "true", "if-match": '"1"' },
      }),
    ).resolves.toBeNull();
    expect(fetchMock.mock.calls.map(([resource]) => resource)).toEqual([
      path,
      "/api/v1/session",
      path,
    ]);
    expect(window.sessionStorage.getItem("pvlog.csrf-token")).toBe("recovered");
  });
});
