import { afterEach, describe, expect, it, vi } from "vitest";
import type { Connection } from "../src/salesforce/http";
import { getOrg, latestApiPath, orgKind } from "../src/salesforce/org";

const connection: Connection = { host: "acme.my.salesforce.com", getSessionId: async () => "SID" };
const reply = (body: unknown) =>
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body)));

afterEach(() => vi.unstubAllGlobals());

describe("orgKind", () => {
  it.each([
    [true, "Enterprise Edition", "sandbox"],
    [true, "Developer Edition", "sandbox"],
    [false, "Developer Edition", "developer"],
    [false, "Enterprise Edition", "production"],
    [false, "Professional Edition", "production"],
  ])("sandbox=%s, %s is %s", (isSandbox, type, kind) => {
    expect(orgKind(isSandbox, type)).toBe(kind);
  });
});

describe("org lookup", () => {
  it("picks the newest API version by number, not by text", async () => {
    reply([
      { version: "68.0", url: "/services/data/v68.0" },
      { version: "9.0", url: "/services/data/v9.0" },
    ]);
    expect(await latestApiPath(connection)).toBe("/services/data/v68.0");
  });

  it("reads the org name and kind", async () => {
    reply({ records: [{ Name: "Acme", IsSandbox: false, OrganizationType: "Developer Edition" }] });
    expect(await getOrg(connection, "/services/data/v68.0")).toEqual({
      name: "Acme",
      kind: "developer",
    });
  });
});
