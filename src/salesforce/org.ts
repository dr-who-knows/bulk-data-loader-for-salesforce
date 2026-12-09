import { type Connection, request } from "./http";

export type OrgKind = "production" | "sandbox" | "developer";

export interface Org {
  name: string;
  kind: OrgKind;
}

/** Anything that is neither a sandbox nor Developer Edition counts as production. */
export function orgKind(isSandbox: boolean, organizationType: string): OrgKind {
  if (isSandbox) return "sandbox";
  return organizationType === "Developer Edition" ? "developer" : "production";
}

/** Path prefix of the newest REST API version the org supports. */
export async function latestApiPath(connection: Connection): Promise<string> {
  const response = await request(connection, "/services/data/");
  const versions: { version: string; url: string }[] = await response.json();
  versions.sort((a, b) => Number(b.version) - Number(a.version));
  return versions[0]!.url;
}

export async function getOrg(connection: Connection, apiPath: string): Promise<Org> {
  const soql = "SELECT Name, IsSandbox, OrganizationType FROM Organization";
  const response = await request(connection, `${apiPath}/query?q=${encodeURIComponent(soql)}`);
  const [record] = (await response.json()).records;
  return { name: record.Name, kind: orgKind(record.IsSandbox, record.OrganizationType) };
}
