import { useEffect, useState } from "react";
import { isApiHost } from "../../src/connection/host";
import { getSessionId } from "../../src/connection/session";
import { runJob } from "../../src/load/run";
import type { Connection } from "../../src/salesforce/http";
import { ingestApi, type Job } from "../../src/salesforce/ingest";
import { getOrg, latestApiPath, type Org } from "../../src/salesforce/org";

const host = new URLSearchParams(location.search).get("host");
const connection: Connection | null =
  host && isApiHost(host) ? { host, getSessionId: () => getSessionId(host) } : null;

const TEST_CSV = "Name\nPelican test 1\nPelican test 2\nPelican test 3\n";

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
          <p>
            <span className={org.isSandbox ? "badge" : "badge production"}>
              {org.isSandbox ? "Sandbox" : "Production"}
            </span>{" "}
            <strong>{org.name}</strong> ({connection.host})
          </p>
          <TestInsert
            connection={connection}
            apiPath={org.apiPath}
            allowed={org.isSandbox || org.isDeveloperEdition}
          />
        </>
      ) : (
        !error && <p>Connecting to {connection.host}…</p>
      )}
    </main>
  );
}

/** Proof of concept; replaced later by the Load page. */
function TestInsert(props: { connection: Connection; apiPath: string; allowed: boolean }) {
  const [status, setStatus] = useState("");
  const [results, setResults] = useState("");
  const [running, setRunning] = useState(false);

  async function insert() {
    setRunning(true);
    setResults("");
    setStatus("Creating job…");
    try {
      const api = ingestApi(props.connection, props.apiPath);
      const onUpdate = (job: Job) => setStatus(`Job ${job.id}: ${job.state}`);
      const job = await runJob(api, "Account", "insert", TEST_CSV, { onUpdate });
      const failed = job.numberRecordsFailed ?? 0;
      setStatus(
        `Job ${job.id}: ${job.state}. Processed ${job.numberRecordsProcessed ?? 0}, failed ${failed}. ` +
          (job.errorMessage ?? ""),
      );
      setResults(await api.getResults(job.id, failed ? "failedResults" : "successfulResults"));
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  if (!props.allowed) {
    return <p>The test insert is disabled here: use a sandbox or Developer Edition org.</p>;
  }
  return (
    <>
      <button onClick={insert} disabled={running}>
        Insert 3 test accounts
      </button>
      {status && <p>{status}</p>}
      {results && <pre>{results}</pre>}
    </>
  );
}
