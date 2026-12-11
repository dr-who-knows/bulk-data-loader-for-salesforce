import { describe, expect, it } from "vitest";
import { exact, search } from "../src/ui/search";

const options = [
  { value: "Account", label: "Account" },
  { value: "AccountHistory", label: "Account History" },
  { value: "Invoice__c", label: "Invoice" },
  { value: "OpportunityLineItem", label: "Product" },
  { value: "Product2", label: "Product" },
];
const names = (text: string) => search(options, text).map((o) => o.value);

describe("search", () => {
  it("matches the API name or the label, those starting with the text first", () => {
    expect(names("oun")).toEqual(["Account", "AccountHistory"]);
    expect(names("pro")).toEqual(["OpportunityLineItem", "Product2"]);
    expect(names("history")).toEqual(["AccountHistory"]);
    expect(names("Opportunity")).toEqual(["OpportunityLineItem"]);
    expect(names("zzz")).toEqual([]);
    expect(names(" ")).toHaveLength(options.length);
  });
});

describe("exact", () => {
  it("takes the API name, or a label that only one option has", () => {
    expect(exact(options, "account")?.value).toBe("Account");
    expect(exact(options, "Invoice")?.value).toBe("Invoice__c");
    expect(exact(options, "Product")).toBeUndefined();
    expect(exact(options, "Acc")).toBeUndefined();
  });
});
