import { type Connection, request } from "./http";

export interface User {
  id: string;
  name: string;
  username: string;
}

/** Who the session belongs to. */
export async function getUser(connection: Connection, apiPath: string): Promise<User> {
  // The REST root names the user as .../id/<org id>/<user id>.
  const { identity } = await (await request(connection, `${apiPath}/`)).json();
  const id = String(identity).split("/").at(-1)!;
  if (!/^[a-zA-Z0-9]{15,18}$/.test(id)) throw new Error("Salesforce did not say who you are.");
  const soql = `SELECT Name, Username FROM User WHERE Id = '${id}'`;
  const response = await request(connection, `${apiPath}/query?q=${encodeURIComponent(soql)}`);
  const [user] = (await response.json()).records;
  return { id, name: user.Name, username: user.Username };
}
