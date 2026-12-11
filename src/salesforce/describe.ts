import { type Connection, request } from "./http";

export interface SObject {
  name: string;
  label: string;
  createable: boolean;
  updateable: boolean;
  deletable: boolean;
  queryable: boolean;
  /** The first three characters of the object's record IDs. */
  keyPrefix: string | null;
}

export interface Field {
  name: string;
  label: string;
  /** "string", "date", "boolean", "address" and so on. */
  type: string;
  createable: boolean;
  updateable: boolean;
  externalId: boolean;
  idLookup: boolean;
  relationshipName: string | null;
  referenceTo: string[];
}

export interface ChildRelationship {
  /** The name a subquery reads from; null when it cannot be queried that way. */
  relationshipName: string | null;
  childSObject: string;
}

export interface ObjectDescribe {
  fields: Field[];
  childRelationships: ChildRelationship[];
}

export async function listObjects(connection: Connection, apiPath: string): Promise<SObject[]> {
  const response = await request(connection, `${apiPath}/sobjects`);
  return (await response.json()).sobjects;
}

export async function describeObject(
  connection: Connection,
  apiPath: string,
  object: string,
): Promise<ObjectDescribe> {
  const response = await request(connection, `${apiPath}/sobjects/${object}/describe`);
  return response.json();
}
