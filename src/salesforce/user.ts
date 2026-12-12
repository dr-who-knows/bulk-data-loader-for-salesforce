import { type Connection, request } from "./http";

export interface User {
  id: string;
  name: string;
  username: string;
}

const ID = /^[a-zA-Z0-9]{15,18}$/;

/** User names by ID, asked 200 at a time to keep the address short. */
export async function getUserNames(
  connection: Connection,
  apiPath: string,
  ids: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const valid = ids.filter((id) => ID.test(id));
  for (let i = 0; i < valid.length; i += 200) {
    const list = valid.slice(i, i + 200).map((id) => `'${id}'`);
    const soql = `SELECT Id, Name FROM User WHERE Id IN (${list.join(",")})`;
    const response = await request(connection, `${apiPath}/query?q=${encodeURIComponent(soql)}`);
    for (const user of (await response.json()).records) names.set(user.Id, user.Name);
  }
  return names;
}

/** Who the session belongs to. */
export async function getUser(connection: Connection, apiPath: string): Promise<User> {
  // The REST root names the user as .../id/<org id>/<user id>.
  const { identity } = await (await request(connection, `${apiPath}/`)).json();
  const id = String(identity).split("/").at(-1)!;
  if (!ID.test(id)) throw new Error("Salesforce did not say who you are.");
  const soql = `SELECT Name, Username FROM User WHERE Id = '${id}'`;
  const response = await request(connection, `${apiPath}/query?q=${encodeURIComponent(soql)}`);
  const [user] = (await response.json()).records;
  return { id, name: user.Name, username: user.Username };
}
