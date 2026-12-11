import { describe, expect, it } from "vitest";
import {
  autoMap,
  findIdColumn,
  planColumns,
  planDelete,
  resolveTarget,
  suggestField,
} from "../src/load/mapping";
import type { Field } from "../src/salesforce/describe";

const field = (name: string, extra: Partial<Field> = {}): Field => ({
  type: "string",
  name,
  label: name,
  createable: true,
  updateable: true,
  externalId: false,
  idLookup: false,
  relationshipName: null,
  referenceTo: [],
  ...extra,
});

const fields = [
  field("Id", { createable: false, updateable: false, idLookup: true }),
  field("Name", { label: "Account Name" }),
  field("Code__c", { externalId: true }),
  field("CreatedDate", { createable: false, updateable: false }),
  field("ParentId", { relationshipName: "Parent", referenceTo: ["Account"] }),
  field("WhoId", { relationshipName: "Who", referenceTo: ["Contact", "Lead"] }),
];

describe("autoMap", () => {
  it("matches API names, labels and relationships, and skips the rest", () => {
    const header = ["id", " Account Name ", "parent.Code__c", "CreatedDate", "Nope"];
    expect(autoMap(header, fields, "update", "")).toEqual([
      "Id",
      "Name",
      "Parent.Code__c",
      "",
      "",
    ]);
    expect(autoMap(["Id"], fields, "insert", "")).toEqual([""]);
  });

  it("does not map two columns to one field", () => {
    expect(autoMap(["Name", "Account Name"], fields, "insert", "")).toEqual(["Name", ""]);
  });
});

describe("resolveTarget", () => {
  it.each([
    ["Lead:Who.Email", { target: "Lead:Who.Email" }],
    ["Who.Email", { error: "Write it as Type:Who.Email" }],
    ["Account:Parent.Name", { error: 'Remove "Account:"' }],
    ["Boss.Name", { error: "No relationship called Boss" }],
    ["Nope", { error: "No such field" }],
  ])("reads %s", (text, expected) => {
    expect(resolveTarget(text, fields, "insert", "")).toEqual(expected);
  });
});

describe("planColumns", () => {
  const problems = (mapping: string[], operation: "insert" | "update" | "upsert", key = "") =>
    planColumns(mapping, fields, operation, key, false).problems;

  it("requires the key column", () => {
    expect(problems(["Name"], "update")).toEqual(["Map a column to Id."]);
    expect(problems(["Name"], "upsert")).toEqual(["Choose the external ID field."]);
    expect(problems(["Name"], "upsert", "Code__c")).toEqual(["Map a column to Code__c."]);
    expect(problems(["Id", "Name"], "upsert", "Id")).toEqual([]);
  });

  it("reports empty, duplicate and unwritable mappings", () => {
    expect(problems(["", ""], "insert")).toEqual(["Map at least one column."]);
    expect(problems(["Name", "name"], "insert")).toEqual(["Name is mapped twice."]);
    expect(problems(["CreatedDate", "Name"], "insert")).toEqual([
      "CreatedDate: CreatedDate cannot be set by insert.",
    ]);
  });

  it("never clears the key column, and clears nothing on insert", () => {
    const clears = (operation: "insert" | "update") =>
      planColumns(
        operation === "insert" ? ["", "Name"] : ["Id", "Name"],
        fields,
        operation,
        "",
        true,
      ).columns.map((c) => c.blankClears);
    expect(clears("update")).toEqual([false, true]);
    expect(clears("insert")).toEqual([false]);
  });
});

describe("delete", () => {
  it("takes the Id column and sends nothing else", () => {
    expect(findIdColumn(["Name", " ID "])).toBe(1);
    expect(findIdColumn(["sf__Id", "AccountId"])).toBe(-1);
    expect(planDelete(1).columns).toEqual([{ index: 1, target: "Id", blankClears: false }]);
    expect(planDelete(-1).problems).toEqual(["Choose the column with the record IDs."]);
  });
});

describe("suggestField", () => {
  const address = [
    field("BillingStreet", { label: "Billing Street" }),
    field("ShippingStreet", { label: "Shipping Street" }),
    field("AnnualRevenue", { label: "Annual Revenue" }),
    field("Revenue_Code__c", { label: "Revenue" }),
    field("CreatedDate", { label: "Created Date", createable: false }),
  ];
  const suggest = (column: string, used: string[] = []) =>
    suggestField(column, address, "insert", "", used)?.name;

  it("takes the first field that includes the column's words", () => {
    expect(suggest("Street")).toBe("BillingStreet");
    expect(suggest("Street", ["BillingStreet"])).toBe("ShippingStreet");
  });

  it("prefers the same words over a field that has more", () => {
    expect(suggest("revenue")).toBe("Revenue_Code__c");
    expect(suggest("annual_revenue")).toBe("AnnualRevenue");
  });

  it("suggests nothing it cannot back up", () => {
    expect(suggest("Region (legacy)")).toBeUndefined();
    expect(suggest("Billing Street Number")).toBeUndefined();
    expect(suggest("Created")).toBeUndefined();
    expect(suggest("%")).toBeUndefined();
  });
});
