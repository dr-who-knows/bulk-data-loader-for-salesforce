import { useEffect, useState } from "react";
import { isApiHost } from "../../src/connection/host";
import { OrgHeader } from "../../src/connection/OrgHeader";
import { getSessionId } from "../../src/connection/session";
import { ExportPage } from "../../src/export/ExportPage";
import { JobsPage } from "../../src/jobs/JobsPage";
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

const TABS = { load: "Load", export: "Export", jobs: "Jobs" } as const;

function OrgPage({ connection }: { connection: Connection }) {
  const [org, setOrg] = useState<Org & { apiPath: string }>();
  const [error, setError] = useState("");
  const [loadNumber, setLoadNumber] = useState(0);
  const [tab, setTab] = useState<keyof typeof TABS>("load");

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
          <nav className="tabs">
            {Object.entries(TABS).map(([key, label]) => (
              <button
                key={key}
                aria-current={tab === key ? "page" : undefined}
                onClick={() => setTab(key as keyof typeof TABS)}
              >
                {label}
              </button>
            ))}
          </nav>
          {/* All stay mounted, so switching tabs never interrupts a run or a download. */}
          <div hidden={tab !== "load"}>
            {/* A new key clears every choice made for the previous load. */}
            <LoadPage
              key={loadNumber}
              connection={connection}
              apiPath={org.apiPath}
              org={org}
              onNewLoad={() => setLoadNumber((n) => n + 1)}
            />
          </div>
          <div hidden={tab !== "export"}>
            <ExportPage connection={connection} apiPath={org.apiPath} />
          </div>
          <div hidden={tab !== "jobs"}>
            <JobsPage connection={connection} apiPath={org.apiPath} active={tab === "jobs"} />
          </div>
        </>
      ) : (
        !error && <p>Connecting to {connection.host}…</p>
      )}
    </main>
  );
}
