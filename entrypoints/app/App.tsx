import { useEffect, useState } from "react";
import { isApiHost } from "../../src/connection/host";
import { OrgHeader } from "../../src/connection/OrgHeader";
import { getSessionId } from "../../src/connection/session";
import { LoadPage } from "../../src/load/LoadPage";
import type { Connection } from "../../src/salesforce/http";
import { getOrg, latestApiPath, type Org } from "../../src/salesforce/org";

const host = new URLSearchParams(location.search).get("host");
const connection: Connection | null =
  host && isApiHost(host) ? { host, getSessionId: () => getSessionId(host) } : null;

export function App() {
  if (!connection) {
    return (
      <main>
        <h1>Pelican Data Loader</h1>
        <p>Open a Salesforce Lightning or Setup page, then click the Pelican toolbar icon there.</p>
      </main>
    );
  }
  return <OrgPage connection={connection} />;
}

function OrgPage({ connection }: { connection: Connection }) {
  const [org, setOrg] = useState<Org & { apiPath: string }>();
  const [error, setError] = useState("");
  const [loadNumber, setLoadNumber] = useState(0);

  useEffect(() => {
    (async () => {
      const apiPath = await latestApiPath(connection);
      setOrg({ ...(await getOrg(connection, apiPath)), apiPath });
    })().catch((e: Error) => setError(e.message));
  }, [connection]);

  return (
    <main>
      <h1>Pelican Data Loader</h1>
      {error && <p className="error">{error}</p>}
      {org ? (
        <>
          <OrgHeader org={org} host={connection.host} />
          {/* A new key clears every choice made for the previous load. */}
          <LoadPage
            key={loadNumber}
            connection={connection}
            apiPath={org.apiPath}
            org={org}
            onNewLoad={() => setLoadNumber((n) => n + 1)}
          />
        </>
      ) : (
        !error && <p>Connecting to {connection.host}…</p>
      )}
    </main>
  );
}
