import { describe, expect, it } from "vitest";
import { isApiHost, toApiHost } from "../src/connection/host";

describe("toApiHost", () => {
  it.each([
    ["https://acme.lightning.force.com/lightning/page/home", "acme.my.salesforce.com"],
    ["https://acme.my.salesforce.com/001", "acme.my.salesforce.com"],
    ["https://acme.my.salesforce-setup.com/lightning/setup/x", "acme.my.salesforce.com"],
    ["https://acme--uat.sandbox.lightning.force.com/", "acme--uat.sandbox.my.salesforce.com"],
    ["https://acme-dev-ed.develop.lightning.force.com/", "acme-dev-ed.develop.my.salesforce.com"],
    ["https://x.trailblaze.my.salesforce-setup.com/", "x.trailblaze.my.salesforce.com"],
  ])("maps %s", (url, host) => {
    expect(toApiHost(url)).toBe(host);
  });

  it.each([
    "https://example.com/",
    "http://acme.my.salesforce.com/",
    "https://acme.my.salesforce.com.evil.com/",
    "https://evil.com/acme.my.salesforce.com",
    "chrome://extensions",
    "not a url",
  ])("rejects %s", (url) => {
    expect(toApiHost(url)).toBeNull();
  });
});

describe("isApiHost", () => {
  it("rejects anything but a bare My Domain host", () => {
    expect(isApiHost("evil.com/?.my.salesforce.com")).toBe(false);
    expect(isApiHost("a@evil.com#.my.salesforce.com")).toBe(false);
  });
});
