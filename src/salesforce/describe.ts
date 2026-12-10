import { type Connection, request } from "./http";

export interface SObject {
  name: string;
  label: string;
  createable: boolean;
  updateable: boolean;
  deletable: boolean;
  /** The first three characters of the object's record IDs. */
  keyPrefix: string | null;
}

export interface Field {
  name: string;
  label: string;
  createable: boolean;
  updateable: boolean;
  externalId: boolean;
  idLookup: boolean;
  relationshipName: string | null;
  referenceTo: string[];
}

export async function listObjects(connection: Connection, apiPath: string): Promise<SObject[]> {
  const response = await request(connection, `${apiPath}/sobjects`);
  const { sobjects } = await response.json();
  return (sobjects as SObject[]).filter((o) => o.createable || o.updateable || o.deletable);
}

export async function describeFields(
  connection: Connection,
  apiPath: string,
  object: string,
): Promise<Field[]> {
  const response = await request(connection, `${apiPath}/sobjects/${object}/describe`);
  return (await response.json()).fields;
}
