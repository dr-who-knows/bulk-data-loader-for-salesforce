import { describe, expect, it } from "vitest";
import { bulkBlockers, parse, selectList, suggest, tokenize } from "../src/export/soql";
import type { Field, ObjectDescribe, SObject } from "../src/salesforce/describe";
import type { Schema } from "../src/salesforce/schema";

const field = (name: string, extra: Partial<Field> = {}): Field => ({
  name,
  label: name,
  type: "string",
  createable: true,
  updateable: true,
  externalId: false,
  idLookup: false,
  relationshipName: null,
  referenceTo: [],
  ...extra,
});

const OBJECTS: Record<string, ObjectDescribe> = {
  Account: {
    fields: [
      field("Id", { type: "id" }),
      field("Name"),
      field("CreatedDate", { type: "datetime" }),
      field("IsDeleted", { type: "boolean" }),
      field("BillingAddress", { type: "address" }),
      field("OwnerId", { type: "reference", relationshipName: "Owner", referenceTo: ["User"] }),
    ],
    childRelationships: [
      { relationshipName: "Contacts", childSObject: "Contact" },
      { relationshipName: null, childSObject: "Case" },
    ],
  },
  Contact: { fields: [field("LastName"), field("Email")], childRelationships: [] },
  User: {
    fields: [
      field("Username"),
      field("ManagerId", { type: "reference", relationshipName: "Manager", referenceTo: ["User"] }),
    ],
    childRelationships: [],
  },
};

const schema: Schema = {
  objects: async () =>
    Object.keys(OBJECTS).map((name) => ({ name, label: name, queryable: true }) as SObject),
  describe: async (name) =>
    Object.entries(OBJECTS).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1],
};

/** Labels offered where `|` stands. */
async function offered(marked: string, explicit = false): Promise<string[]> {
  const position = marked.indexOf("|");
  const query = marked.slice(0, position) + marked.slice(position + 1);
  const found = await suggest(query, position, schema, explicit);
  return found?.options.map((o) => o.label) ?? [];
}

describe("tokenize", () => {
  it("tells keywords, names, strings and numbers apart", () => {
    const types = tokenize("select Name FROM Order WHERE x = 'from \\' here' limit 5").map(
      (t) => [t.type, t.text],
    );
    expect(types).toEqual([
      ["keyword", "select"],
      ["word", "Name"],
      ["keyword", "FROM"],
      ["word", "Order"],
      ["keyword", "WHERE"],
      ["word", "x"],
      ["symbol", "="],
      ["string", "'from \\' here'"],
      ["keyword", "limit"],
      ["number", "5"],
    ]);
  });
});

describe("parse", () => {
  it("separates subqueries by where they stand", () => {
    const root = parse(
      "SELECT Id, (SELECT Id FROM Contacts) FROM Account WHERE Id IN (SELECT AccountId FROM Contact)",
    );
    expect(root.tokens.flatMap((t) => (t.scope ? [t.scope.kind] : []))).toEqual([
      "select",
      "condition",
    ]);
  });
});

describe("selectList", () => {
  it("names the columns as Salesforce does", () => {
    expect(selectList("SELECT Id, Owner.Name, toLabel(Type), FORMAT(Amount) a FROM X")).toEqual([
      { kind: "field", path: ["Id"] },
      { kind: "field", path: ["Owner", "Name"] },
      { kind: "field", path: ["Type"] },
      { kind: "named", key: "a" },
    ]);
  });

  it("numbers unaliased totals and keeps aliases", () => {
    expect(
      selectList("SELECT Account.Name, COUNT(Id), SUM(Amount) total, MAX(Amount) FROM X"),
    ).toEqual([
      { kind: "field", path: ["Account", "Name"] },
      { kind: "named", key: "expr0" },
      { kind: "named", key: "total" },
      { kind: "named", key: "expr1" },
    ]);
  });

  it("knows COUNT(), FIELDS(), subqueries and TYPEOF", () => {
    expect(selectList("SELECT COUNT() FROM Account")).toEqual([{ kind: "count" }]);
    expect(selectList("SELECT FIELDS(STANDARD) FROM Account")).toEqual([{ kind: "all" }]);
    expect(
      selectList(
        "SELECT (SELECT LastName FROM Contacts WHERE x = 1), TYPEOF What WHEN Account THEN Name, Phone ELSE Name END FROM Task",
      ),
    ).toEqual([
      { kind: "child", relationship: "Contacts", items: [{ kind: "field", path: ["LastName"] }] },
      { kind: "field", path: ["What", "Name"] },
      { kind: "field", path: ["What", "Phone"] },
    ]);
  });
});

describe("bulkBlockers", () => {
  const fields = OBJECTS.Account!.fields;

  it("passes what the Bulk API runs", () => {
    expect(
      bulkBlockers(
        "SELECT Id, Owner.Name FROM Account WHERE Id IN (SELECT AccountId FROM Contact) " +
          "AND Name = 'GROUP BY OFFSET (' ORDER BY Name LIMIT 5",
        fields,
      ),
    ).toEqual([]);
  });

  it("names everything that stands in the way", () => {
    expect(
      bulkBlockers(
        "SELECT billingaddress, COUNT(Id), (SELECT Id FROM Contacts) FROM Account GROUP BY Name OFFSET 1",
        fields,
      ),
    ).toEqual([
      "a subquery in SELECT",
      "GROUP BY",
      "OFFSET",
      "aggregate functions such as COUNT()",
      "compound fields (BillingAddress)",
    ]);
  });
});

describe("suggest", () => {
  it("starts with SELECT", async () => {
    expect(await offered("sel|")).toEqual(["SELECT"]);
    expect(await offered("|")).toEqual([]);
    expect(await offered("|", true)).toEqual(["SELECT"]);
  });

  it("offers objects after FROM", async () => {
    expect(await offered("SELECT Id FROM |")).toEqual(["Account", "Contact", "User"]);
  });

  it("offers fields, lookups and all fields in the SELECT list", async () => {
    const labels = await offered("SELECT | FROM Account");
    expect(labels).toEqual(
      expect.arrayContaining(["Id", "Name", "OwnerId", "Owner.", "All fields", "(SELECT"]),
    );
  });

  it("leaves compound fields out of All fields", async () => {
    const found = await suggest("SELECT  FROM Account", 7, schema, false);
    expect(found!.options.find((o) => o.label === "All fields")!.insert).toBe(
      "Id, Name, CreatedDate, IsDeleted, OwnerId",
    );
  });

  it("follows lookups through dots", async () => {
    expect(await offered("SELECT Owner.| FROM Account")).toEqual([
      "Username",
      "ManagerId",
      "Manager.",
    ]);
    expect(await offered("SELECT Owner.Manager.Us| FROM Account")).toContain("Username");
    expect(await offered("SELECT Account.| FROM Account")).toContain("Name");
    expect(await offered("SELECT Nope.| FROM Account")).toEqual([]);
  });

  it("offers child relationships and then their fields in a subquery", async () => {
    expect(await offered("SELECT Id, (SELECT Id FROM |) FROM Account")).toEqual(["Contacts"]);
    expect(await offered("SELECT Id, (SELECT La| FROM Contacts) FROM Account")).toContain(
      "LastName",
    );
  });

  it("offers objects in a semi-join", async () => {
    expect(await offered("SELECT Id FROM Account WHERE Id IN (|")).toEqual(["SELECT"]);
    expect(await offered("SELECT Id FROM Account WHERE Id IN (SELECT Id FROM |)")).toContain(
      "Contact",
    );
  });

  it("offers values that suit the field", async () => {
    expect(await offered("SELECT Id FROM Account WHERE CreatedDate = |")).toEqual(
      expect.arrayContaining(["TODAY", "THIS_YEAR", "LAST_N_DAYS:", "NULL"]),
    );
    expect(await offered("SELECT Id FROM Account WHERE IsDeleted = |")).toEqual(["TRUE", "FALSE"]);
    expect(await offered("SELECT Id FROM Account WHERE Name = |")).toEqual([]);
  });

  it("offers the next keyword", async () => {
    expect(await offered("SELECT Id fr|")).toEqual(["FROM"]);
    expect(await offered("SELECT Id FROM Account wh|")).toContain("WHERE");
    expect(await offered("SELECT Id FROM Account WHERE Name li|")).toContain("LIKE");
    expect(await offered("SELECT Id FROM Account WHERE Name = 'a' an|")).toContain("AND");
    expect(await offered("SELECT Id FROM Account ORDER |")).toEqual(["BY"]);
    expect(await offered("SELECT Id FROM Account ORDER BY Name de|")).toContain("DESC");
    expect(await offered("SELECT Id FROM Account LIMIT 5 of|")).toEqual(["OFFSET"]);
  });

  it("stays quiet inside a string and for a word already complete", async () => {
    expect(await offered("SELECT Id FROM Account WHERE Name = 'Ac|", true)).toEqual([]);
    expect(await offered("SELECT Id FROM|")).toEqual([]);
  });
});
