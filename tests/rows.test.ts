import { describe, expect, it, vi } from "vitest";
import { fillChildren, hasMoreChildren, headers, shapeOf, toRows } from "../src/export/rows";
import { queryPages } from "../src/export/run";
import { selectList } from "../src/export/soql";
import { parseBatch, restQueryApi } from "../src/salesforce/query";
import type { ChildRows } from "../src/settings/preferences";

const batch = (records: string, extra = '"done":true') =>
  `{"totalSize":2,${extra},"records":${records}}`;

const contacts = (names: string[], extra = '"done":true') =>
  `{"totalSize":9,${extra},"records":[${names.map((n) => `{"attributes":{},"LastName":"${n}"}`)}]}`;

/** Headers and rows for a query's JSON records. */
function table(query: string, records: string, childRows: ChildRows = "row-per-child") {
  const parsed = parseBatch(batch(records)).records;
  const shape = shapeOf(selectList(query), parsed);
  return [headers(shape, childRows), ...parsed.flatMap((r) => toRows(r, shape, childRows))];
}

describe("columns and values", () => {
  it("keeps numbers digit for digit and spells names as Salesforce does", () => {
    expect(
      table(
        "SELECT name, amount, owner.name, active__c FROM Account",
        `[{"attributes":{},"Name":"a","Amount":1.50,"Owner":null,"Active__c":true},
          {"attributes":{},"Name":null,"Amount":12345678901234567890,
           "Owner":{"attributes":{},"Name":"Jo"},"Active__c":false}]`,
      ),
    ).toEqual([
      ["Name", "Amount", "Owner.Name", "Active__c"],
      ["a", "1.50", "", "true"],
      ["", "12345678901234567890", "Jo", "false"],
    ]);
  });

  it("reads totals, where a lookup is flattened to its last name", () => {
    expect(
      table(
        "SELECT Account.Name, COUNT(Id), SUM(x) s FROM Contact GROUP BY Account.Name",
        '[{"attributes":{},"Name":"a","expr0":3,"s":1.5E7}]',
      ),
    ).toEqual([
      ["Name", "expr0", "s"],
      ["a", "3", "1.5E7"],
    ]);
  });

  it("takes FIELDS() columns from the record", () => {
    expect(
      table(
        "SELECT FIELDS(ALL), Owner.Name FROM Account",
        `[{"attributes":{},"Id":"1","BillingAddress":{"city":"Riga"},
          "Owner":{"attributes":{},"Name":"Jo"}}]`,
      ),
    ).toEqual([
      ["Id", "BillingAddress", "Owner.Name"],
      ["1", '{"city":"Riga"}', "Jo"],
    ]);
  });
});

describe("subqueries", () => {
  const query = "SELECT Name, (SELECT LastName FROM Contacts), (SELECT Id FROM Cases) FROM Account";
  const records = `[
    {"attributes":{},"Name":"Acme","Contacts":${contacts(["Smith", "Jones"])},
     "Cases":{"totalSize":1,"done":true,"records":[{"attributes":{},"Id":"500"}]}},
    {"attributes":{},"Name":"Globex","Contacts":null,"Cases":null}]`;

  it("writes one row per child, without combining two subqueries", () => {
    expect(table(query, records)).toEqual([
      ["Name", "Contacts.LastName", "Cases.Id"],
      ["Acme", "Smith", ""],
      ["Acme", "Jones", ""],
      ["Acme", "", "500"],
      ["Globex", "", ""],
    ]);
  });

  it("writes one row per parent with the children as JSON", () => {
    expect(table(query, records, "row-per-parent")).toEqual([
      ["Name", "Contacts", "Cases"],
      ["Acme", '[{"LastName":"Smith"},{"LastName":"Jones"}]', '[{"Id":"500"}]'],
      ["Globex", "", ""],
    ]);
  });

  it("keeps exact numbers inside that JSON", () => {
    const [, row] = table(
      "SELECT (SELECT Amount FROM Opportunities) FROM Account",
      `[{"attributes":{},"Opportunities":{"totalSize":1,"done":true,
        "records":[{"attributes":{},"Amount":1.50}]}}]`,
      "row-per-parent",
    );
    expect(row).toEqual(['[{"Amount":1.50}]']);
  });

  it("reads the child records Salesforce held back", async () => {
    const [record] = parseBatch(
      batch(`[{"Contacts":${contacts(["a"], '"done":false,"nextRecordsUrl":"/n1"')}}]`),
    ).records;
    const shape = shapeOf(selectList("SELECT (SELECT LastName FROM Contacts) FROM X"), [record!]);
    const more = vi.fn(async (url: string) =>
      parseBatch(
        url === "/n1"
          ? contacts(["b"], '"done":false,"nextRecordsUrl":"/n2"')
          : contacts(["c"]),
      ),
    );

    expect(hasMoreChildren(record!, shape)).toBe(true);
    await fillChildren(record!, shape, more);
    expect(hasMoreChildren(record!, shape)).toBe(false);
    expect(toRows(record!, shape, "row-per-child")).toEqual([["a"], ["b"], ["c"]]);
    expect(more.mock.calls.flat()).toEqual(["/n1", "/n2"]);
  });
});

describe("queryPages", () => {
  it("reads every batch, each with the same header", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url.replace("https://a.my.salesforce.com/v/", ""));
      return new Response(
        url.includes("?q=")
          ? batch('[{"Name":"a,b"}]', '"done":false,"nextRecordsUrl":"/v/query/next"')
          : batch('[{"Name":"c"}]'),
      );
    });
    const api = restQueryApi({ host: "a.my.salesforce.com", getSessionId: async () => "s" }, "/v");
    let total = 0;
    const counts: number[] = [];
    const pages: string[] = [];
    for await (const page of queryPages(api, "SELECT name FROM A", true, "row-per-child", {
      onTotal: (n) => (total = n),
      onRecords: (n) => counts.push(n),
    })) {
      pages.push(await page.text());
    }

    expect(pages).toEqual(['Name\n"a,b"\n', "Name\nc\n"]);
    expect([total, counts]).toEqual([2, [1, 1]]);
    expect(calls).toEqual(["queryAll?q=SELECT%20name%20FROM%20A", "query/next"]);
    vi.unstubAllGlobals();
  });

  it("writes the header when nothing matches", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"totalSize":0,"done":true,"records":[]}'));
    const api = restQueryApi({ host: "a.my.salesforce.com", getSessionId: async () => "s" }, "/v");
    const pages: string[] = [];
    for await (const page of queryPages(api, "SELECT Id, Name FROM A", false, "row-per-child")) {
      pages.push(await page.text());
    }
    expect(pages).toEqual(["Id,Name\n"]);
    vi.unstubAllGlobals();
  });
});
