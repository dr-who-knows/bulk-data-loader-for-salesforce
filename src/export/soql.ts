/*
 * Just enough of SOQL to colour it, suggest what comes next, know which columns
 * a query returns and tell what the Bulk API cannot run. Salesforce remains the
 * judge of whether a query is right.
 */
import type { Field, ObjectDescribe } from "../salesforce/describe";
import type { Schema } from "../salesforce/schema";

export interface Token {
  type: "keyword" | "word" | "string" | "number" | "symbol";
  text: string;
  from: number;
  to: number;
  /** On the bracket that opens a subquery. */
  scope?: Scope;
}

const KEYWORDS = new Set(
  (
    "SELECT FROM WHERE AND OR NOT IN LIKE ORDER BY GROUP HAVING LIMIT OFFSET ASC DESC NULLS " +
    "FIRST LAST WITH FOR VIEW REFERENCE UPDATE TYPEOF WHEN THEN ELSE END USING SCOPE INCLUDES " +
    "EXCLUDES ALL ROWS ROLLUP CUBE NULL TRUE FALSE"
  ).split(" "),
);

const DATE_LITERALS = (
  "TODAY YESTERDAY TOMORROW THIS_WEEK LAST_WEEK NEXT_WEEK THIS_MONTH LAST_MONTH NEXT_MONTH " +
  "THIS_QUARTER LAST_QUARTER NEXT_QUARTER THIS_YEAR LAST_YEAR NEXT_YEAR THIS_FISCAL_QUARTER " +
  "LAST_FISCAL_QUARTER THIS_FISCAL_YEAR LAST_FISCAL_YEAR LAST_90_DAYS NEXT_90_DAYS"
).split(" ");
const COUNTED_DATE_LITERALS = ["LAST_N_DAYS", "NEXT_N_DAYS", "LAST_N_MONTHS", "LAST_N_YEARS"];

export const isDateLiteral = (word: string) =>
  [...DATE_LITERALS, ...COUNTED_DATE_LITERALS].includes(word.toUpperCase());

const AGGREGATES = new Set(["COUNT", "COUNT_DISTINCT", "SUM", "AVG", "MIN", "MAX"]);
/** Functions whose result keeps the field's own name. */
const SAME_NAME = new Set(["TOLABEL", "FORMAT", "CONVERTCURRENCY"]);

const upper = (token?: Token) => token?.text.toUpperCase() ?? "";
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function tokenize(query: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\s+|'(?:\\.|[^'\\])*'?|\d[\w:.+-]*|[A-Za-z_][\w.]*|<=|>=|!=|<>|[^\s]/g;
  for (const match of query.matchAll(pattern)) {
    const text = match[0];
    if (/^\s/.test(text)) continue;
    let type: Token["type"] = "symbol";
    if (text.startsWith("'")) type = "string";
    else if (/^\d/.test(text)) type = "number";
    else if (/^[A-Za-z_]/.test(text)) {
      // What follows FROM names an object, even Order or Group.
      const named = upper(tokens.at(-1)) === "FROM";
      type = !named && KEYWORDS.has(text.toUpperCase()) ? "keyword" : "word";
    }
    tokens.push({ type, text, from: match.index, to: match.index + text.length });
  }
  return tokens;
}

/** The query, or one subquery: its own tokens, with inner subqueries left out. */
export interface Scope {
  /** "select": reads a child relationship. "condition": reads an object, as in `IN (SELECT …)`. */
  kind: "top" | "select" | "condition";
  parent?: Scope;
  tokens: Token[];
  from: number;
  to: number;
}

export function parse(query: string): Scope {
  const tokens = tokenize(query);
  const root: Scope = { kind: "top", tokens: [], from: 0, to: query.length };
  let scope = root;
  /** Brackets of each open scope that are not subqueries. */
  const depth = [0];

  tokens.forEach((token, i) => {
    if (token.text === "(" && upper(tokens[i + 1]) === "SELECT") {
      const kind = scope.tokens.some((t) => upper(t) === "FROM") ? "condition" : "select";
      const inner: Scope = { kind, parent: scope, tokens: [], from: token.to, to: query.length };
      scope.tokens.push({ ...token, scope: inner });
      scope = inner;
      depth.push(0);
      return;
    }
    if (token.text === "(") depth[depth.length - 1]!++;
    if (token.text === ")") {
      if (depth.at(-1)) depth[depth.length - 1]!--;
      else if (scope.parent) {
        scope.to = token.from;
        scope = scope.parent;
        depth.pop();
      }
    }
    scope.tokens.push(token);
  });
  return root;
}

function scopeAt(scope: Scope, position: number): Scope {
  for (const { scope: inner } of scope.tokens) {
    if (inner && position >= inner.from && position <= inner.to) return scopeAt(inner, position);
  }
  return scope;
}

/** The word after this scope's FROM. */
export function fromName(scope: Scope): string | undefined {
  const at = scope.tokens.findIndex((t) => upper(t) === "FROM");
  return at < 0 ? undefined : scope.tokens[at + 1]?.text;
}

// ---- which columns a query returns

export type Item =
  | { kind: "field"; path: string[] }
  /** An alias, or the expr0, expr1… Salesforce names an unaliased function. */
  | { kind: "named"; key: string }
  /** FIELDS(…): whatever the records turn out to hold. */
  | { kind: "all" }
  /** `COUNT()`: a number and no records. */
  | { kind: "count" }
  | { kind: "child"; relationship: string; items: Item[] };

export function selectList(query: string | Scope): Item[] {
  const scope = typeof query === "string" ? parse(query) : query;
  const parts: Token[][] = [[]];
  let depth = 0;
  let typeOf = false;
  const start = scope.tokens.findIndex((t) => upper(t) === "SELECT");
  for (const token of scope.tokens.slice(start + 1)) {
    if (!depth && !typeOf && upper(token) === "FROM") break;
    if (token.text === "(") depth++;
    if (token.text === ")") depth--;
    if (upper(token) === "TYPEOF") typeOf = true;
    if (upper(token) === "END") typeOf = false;
    if (token.text === "," && !depth && !typeOf) parts.push([]);
    else parts.at(-1)!.push(token);
  }

  let expressions = 0;
  return parts.flatMap((part): Item[] => {
    const [first, second] = part;
    if (!first) return [];
    if (first.scope) {
      const relationship = fromName(first.scope);
      return relationship
        ? [{ kind: "child", relationship, items: selectList(first.scope) }]
        : [];
    }
    if (upper(first) === "TYPEOF") return typeOfItems(part);
    if (second?.text === "(") {
      const name = upper(first);
      if (name === "FIELDS") return [{ kind: "all" }];
      const close = part.findLastIndex((t) => t.text === ")");
      const alias = close < 0 ? undefined : part[close + 1]?.text;
      if (alias) return [{ kind: "named", key: alias }];
      if (SAME_NAME.has(name) && part[3]?.text === ")") {
        return [{ kind: "field", path: part[2]!.text.split(".") }];
      }
      if (name === "COUNT" && part[2]?.text === ")") return [{ kind: "count" }];
      return [{ kind: "named", key: `expr${expressions++}` }];
    }
    if (second) return [{ kind: "named", key: second.text }];
    return [{ kind: "field", path: first.text.split(".") }];
  });
}

/** `TYPEOF What WHEN Account THEN Phone … END`: every field any branch names. */
function typeOfItems(part: Token[]): Item[] {
  const relationship = part[1]?.text;
  const names = new Set<string>();
  let listing = false;
  for (const token of part.slice(2)) {
    if (upper(token) === "THEN" || upper(token) === "ELSE") listing = true;
    else if (upper(token) === "WHEN" || upper(token) === "END") listing = false;
    else if (listing && token.text !== ",") names.add(token.text);
  }
  return relationship
    ? [...names].map((name) => ({ kind: "field", path: [relationship, name] }))
    : [];
}

// ---- what the Bulk API cannot run

const COMPOUND = new Set(["address", "location"]);

/** Why the Bulk API would refuse the query; empty when it should run it. */
export function bulkBlockers(query: string, fields: Field[] = []): string[] {
  const root = parse(query);
  const has = (word: string) => root.tokens.some((t) => t.type === "keyword" && upper(t) === word);
  const blockers: string[] = [];
  if (root.tokens.some((t) => t.scope?.kind === "select")) blockers.push("a subquery in SELECT");
  if (has("GROUP")) blockers.push("GROUP BY");
  if (has("OFFSET")) blockers.push("OFFSET");
  if (has("TYPEOF")) blockers.push("TYPEOF");
  if (root.tokens.some((t, i) => AGGREGATES.has(upper(t)) && root.tokens[i + 1]?.text === "(")) {
    blockers.push("aggregate functions such as COUNT()");
  }
  const compound = selectList(root).flatMap((item) => {
    if (item.kind !== "field" || item.path.length !== 1) return [];
    const field = fields.find((f) => same(f.name, item.path[0]!));
    return field && COMPOUND.has(field.type) ? [field.name] : [];
  });
  if (compound.length) blockers.push(`compound fields (${compound.join(", ")})`);
  return blockers;
}

// ---- suggestions

export interface Suggestion {
  label: string;
  /** What is inserted, when not the label. */
  insert?: string;
  detail?: string;
  /** A "lookup" asks for more right away; a "subquery" also puts the cursor inside it. */
  kind: "field" | "lookup" | "object" | "value" | "keyword" | "subquery";
}

export interface Suggestions {
  /** Where the word being replaced starts. */
  from: number;
  options: Suggestion[];
}

const keywords = (...words: string[]): Suggestion[] =>
  words.map((label) => ({ label, kind: "keyword" }));

const OPERATORS = ["=", "!=", "<", ">", "<=", ">=", "<>"];
const OPERAND_AFTER = ["SELECT", "WHERE", "AND", "OR", "NOT", "BY", "HAVING", ",", "("];
const CLAUSES = ["SELECT", "FROM", "WHERE", "ORDER", "GROUP", "HAVING", "LIMIT", "OFFSET"];

async function describeScope(scope: Scope, schema: Schema): Promise<ObjectDescribe | undefined> {
  const name = fromName(scope);
  if (!name) return;
  if (scope.kind !== "select") return schema.describe(name);
  const parent = await describeScope(scope.parent!, schema);
  const child = parent?.childRelationships.find(
    (r) => r.relationshipName && same(r.relationshipName, name),
  );
  return child && schema.describe(child.childSObject);
}

/** The object reached by following lookups, as in `Owner.Manager`. */
async function follow(
  object: ObjectDescribe | undefined,
  path: string[],
  schema: Schema,
): Promise<ObjectDescribe | undefined> {
  for (const name of path) {
    const field = object?.fields.find(
      (f) => f.relationshipName && same(f.relationshipName, name),
    );
    if (!field) return;
    // A lookup to several kinds of record offers what they share.
    const target = field.referenceTo.length > 1 ? "Name" : field.referenceTo[0];
    object = target ? await schema.describe(target) : undefined;
  }
  return object;
}

const fieldsAndLookups = (object: ObjectDescribe | undefined): Suggestion[] =>
  (object?.fields ?? []).flatMap((field) => {
    const own: Suggestion = { label: field.name, detail: field.label, kind: "field" };
    if (!field.relationshipName) return [own];
    return [own, { label: `${field.relationshipName}.`, detail: "lookup", kind: "lookup" }];
  });

/** What can come next at `position`, or null when there is nothing to offer. */
export async function suggest(
  query: string,
  position: number,
  schema: Schema,
  /** Asked for with Ctrl+Space rather than by typing. */
  explicit: boolean,
): Promise<Suggestions | null> {
  const word = /[\w.]*$/.exec(query.slice(0, position))![0];
  const start = position - word.length;
  const inString = tokenize(query).some(
    (t) =>
      t.type === "string" &&
      position > t.from &&
      (position < t.to || !t.text.slice(1).endsWith("'")),
  );
  if (inString) return null;

  const scope = scopeAt(parse(query), start);
  const before = scope.tokens.filter((t) => t.to <= start);
  const previous = before.at(-1);
  const last = upper(previous);
  const clause = before.map(upper).findLast((w) => CLAUSES.includes(w));
  const operand = OPERAND_AFTER.includes(last);
  const comparing = OPERATORS.includes(last) || last === "LIKE";
  const result = (from: number, options: Suggestion[]): Suggestions | null => {
    // Nothing to do for a word that is already there as it would be inserted.
    const typed = query.slice(from, position);
    const useful = options.filter((o) => (o.insert ?? o.label) !== typed);
    return useful.length ? { from, options: useful } : null;
  };

  const dot = word.lastIndexOf(".");
  if (dot >= 0) {
    const path = word.slice(0, dot).split(".");
    const object = await describeScope(scope, schema);
    const name = fromName(scope);
    // `Account.Name FROM Account` names the object itself, which is not a lookup.
    if (name && path[0] && same(path[0], name)) path.shift();
    return result(start + dot + 1, fieldsAndLookups(await follow(object, path, schema)));
  }

  // Without a word being typed, speak up only where something has to follow.
  const expecting = operand || comparing || ["FROM", "ORDER", "GROUP"].includes(last);
  const asking = explicit || word !== "" || (expecting && /[\s(]$/.test(query.slice(0, position)));
  if (!asking) return null;

  if (!clause) return before.length ? null : result(start, keywords("SELECT"));

  if (last === "FROM") {
    if (scope.kind === "select") {
      const parent = await describeScope(scope.parent!, schema);
      return result(
        start,
        (parent?.childRelationships ?? []).flatMap((r) =>
          r.relationshipName
            ? [{ label: r.relationshipName, detail: r.childSObject, kind: "object" as const }]
            : [],
        ),
      );
    }
    return result(
      start,
      (await schema.objects())
        .filter((o) => o.queryable)
        .map((o) => ({ label: o.name, detail: o.label, kind: "object" })),
    );
  }

  if (last === "(" && upper(before.at(-2)) === "IN") return result(start, keywords("SELECT"));
  if (last === "ORDER" || last === "GROUP") return result(start, keywords("BY"));

  const object = await describeScope(scope, schema);

  if (clause === "SELECT") {
    if (!operand) return result(start, keywords("FROM"));
    const options = fieldsAndLookups(object);
    const startsItem = last === "SELECT" || last === ",";
    if (startsItem && object) {
      const names = object.fields.filter((f) => !COMPOUND.has(f.type)).map((f) => f.name);
      options.push({
        label: "All fields",
        insert: names.join(", "),
        detail: `${names.length} fields`,
        kind: "keyword",
      });
      if (scope.kind === "top" && object.childRelationships.some((r) => r.relationshipName)) {
        options.push({
          label: "(SELECT",
          insert: "(SELECT Id FROM )",
          detail: "child records",
          kind: "subquery",
        });
      }
    }
    if (startsItem) options.push(...keywords("COUNT()", "FROM"));
    if (last === "(") options.push(...keywords("SELECT"));
    return result(start, options);
  }

  if (clause === "FROM") {
    const clauses =
      scope.kind === "select"
        ? ["WHERE", "ORDER BY", "LIMIT"]
        : ["WHERE", "WITH", "GROUP BY", "ORDER BY", "LIMIT", "OFFSET"];
    return result(start, keywords(...clauses));
  }

  if (clause === "WHERE" || clause === "HAVING") {
    if (comparing) {
      const path = before.at(-2)?.text.split(".") ?? [];
      const name = path.pop() ?? "";
      const holder = await follow(object, path, schema);
      const type = holder?.fields.find((f) => same(f.name, name))?.type;
      const values: string[] = [];
      if (type === "date" || type === "datetime") {
        values.push(...DATE_LITERALS, ...COUNTED_DATE_LITERALS.map((l) => `${l}:`), "NULL");
      } else if (type === "boolean") values.push("TRUE", "FALSE");
      // Text and numbers are typed by hand.
      else if (explicit || word) values.push("NULL", "TRUE", "FALSE");
      return result(start, values.map((label) => ({ label, kind: "value" })));
    }
    if (operand) return result(start, [...fieldsAndLookups(object), ...keywords("NOT")]);
    const afterField =
      previous?.type === "word" && ["WHERE", "AND", "OR", "NOT", "(", "HAVING"].includes(upper(before.at(-2)));
    return result(
      start,
      afterField
        ? keywords("LIKE", "IN", "NOT IN", "INCLUDES", "EXCLUDES")
        : keywords("AND", "OR", "GROUP BY", "ORDER BY", "LIMIT", "OFFSET"),
    );
  }

  if (clause === "ORDER") {
    if (operand) return result(start, fieldsAndLookups(object));
    return result(start, keywords("ASC", "DESC", "NULLS FIRST", "NULLS LAST", "LIMIT", "OFFSET"));
  }
  if (clause === "GROUP") {
    if (operand) return result(start, fieldsAndLookups(object));
    return result(start, keywords("HAVING", "ORDER BY", "LIMIT"));
  }
  if (clause === "LIMIT" && previous?.type === "number") return result(start, keywords("OFFSET"));
  return null;
}
