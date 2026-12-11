import { describeObject, listObjects, type ObjectDescribe, type SObject } from "./describe";
import type { Connection } from "./http";

/** What the org holds, read once and kept while the tab is open. */
export interface Schema {
  objects(): Promise<SObject[]>;
  /** Undefined when there is no such object. Names are matched without case. */
  describe(name: string): Promise<ObjectDescribe | undefined>;
}

export function schemaCache(connection: Connection, apiPath: string): Schema {
  const cache = new Map<string, Promise<unknown>>();

  /** A failed read is forgotten, so that it is tried again next time. */
  function once<T>(key: string, read: () => Promise<T>): Promise<T> {
    let found = cache.get(key) as Promise<T> | undefined;
    if (!found) {
      found = read();
      cache.set(key, found);
      found.catch(() => cache.delete(key));
    }
    return found;
  }

  const objects = () => once("", () => listObjects(connection, apiPath));

  return {
    objects,
    async describe(name) {
      const wanted = name.toLowerCase();
      const object = (await objects()).find((o) => o.name.toLowerCase() === wanted);
      return object && once(object.name, () => describeObject(connection, apiPath, object.name));
    },
  };
}
