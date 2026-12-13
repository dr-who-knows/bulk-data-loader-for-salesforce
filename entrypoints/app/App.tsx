import { useEffect, useState } from "react";
import { isApiHost } from "../../src/connection/host";
import { OrgCard } from "../../src/connection/OrgCard";
import { getSessionId } from "../../src/connection/session";
import { ExportPage } from "../../src/export/ExportPage";
import { JobsPage } from "../../src/jobs/JobsPage";
import { type Choices, LoadPage } from "../../src/load/LoadPage";
import type { Connection } from "../../src/salesforce/http";
import { getOrg, latestApiPath, type Org } from "../../src/salesforce/org";
import { getUser, type User } from "../../src/salesforce/user";
import { applyPalette } from "../../src/settings/palettes";
import {
  JOB_UPDATES,
  loadPreferences,
  type Preferences,
  savePreferences,
  TEXT_SIZES,
} from "../../src/settings/preferences";
import { SettingsPage } from "../../src/settings/SettingsPage";
import { PelicanIcon } from "../../src/ui/PelicanIcon";
import { Spinner } from "../../src/ui/Spinner";

const host = new URLSearchParams(location.search).get("host");
const connection: Connection | null =
  host && isApiHost(host) ? { host, getSessionId: () => getSessionId(host) } : null;

const PAGES = { load: "Load", export: "Export", jobs: "Jobs", settings: "Settings" } as const;
type Page = keyof typeof PAGES;

export function App() {
  const [preferences, setPreferences] = useState(loadPreferences);

  useEffect(() => applyPalette(preferences.palette), [preferences.palette]);

  useEffect(() => {
    document.documentElement.style.fontSize = `${TEXT_SIZES[preferences.textSize].px}px`;
  }, [preferences.textSize]);

  function change(next: Preferences) {
    setPreferences(next);
    savePreferences(next);
  }

  if (!connection) {
    return (
      <main className="welcome">
        <div className="card">
          <h1>Pelican Data Loader</h1>
          <p>Open a Salesforce Lightning or Setup page, then click the Pelican toolbar icon there.</p>
        </div>
      </main>
    );
  }
  return <OrgPage connection={connection} preferences={preferences} onPreferences={change} />;
}

interface OrgPageProps {
  connection: Connection;
  preferences: Preferences;
  onPreferences: (preferences: Preferences) => void;
}

function OrgPage({ connection, preferences, onPreferences }: OrgPageProps) {
  const [org, setOrg] = useState<Org & { apiPath: string }>();
  const [user, setUser] = useState<User>();
  const [error, setError] = useState("");
  const [load, setLoad] = useState<{ number: number; initial?: Choices }>({ number: 0 });
  const [page, setPage] = useState<Page>("load");

  useEffect(() => {
    (async () => {
      const apiPath = await latestApiPath(connection);
      setOrg({ ...(await getOrg(connection, apiPath)), apiPath });
      // Without a name the app still works, so a failure here stays quiet.
      getUser(connection, apiPath).then(setUser, () => {});
    })().catch((e: Error) => setError(e.message));
  }, [connection]);

  return (
    <div className="layout" data-kind={org?.kind}>
      <aside>
        <h1>
          <PelicanIcon />
          Pelican <span>Data Loader</span>
        </h1>
        {!error && <OrgCard org={org} host={connection.host} user={user} />}
        <nav>
          {(Object.keys(PAGES) as Page[]).map((key) => (
            <button
              key={key}
              aria-current={page === key ? "page" : undefined}
              onClick={() => setPage(key)}
            >
              {PAGES[key]}
            </button>
          ))}
        </nav>
      </aside>
      <main>
        {error && <p className="error">{error}</p>}
        {!org && !error && (
          <p>
            <Spinner />
            Connecting to {connection.host}…
          </p>
        )}
        {org && (
          <>
            {/* All stay mounted, so changing page never interrupts a run or a download. */}
            <section hidden={page !== "load"}>
              {/* A new key clears every choice made for the previous load. */}
              <LoadPage
                key={load.number}
                connection={connection}
                apiPath={org.apiPath}
                org={org}
                active={page === "load"}
                initial={load.initial}
                onNewLoad={(initial) => setLoad(({ number }) => ({ number: number + 1, initial }))}
              />
            </section>
            <section className="fill" hidden={page !== "export"}>
              <ExportPage
                connection={connection}
                apiPath={org.apiPath}
                childRows={preferences.childRows}
              />
            </section>
            <section className="fill" hidden={page !== "jobs"}>
              <JobsPage
                connection={connection}
                apiPath={org.apiPath}
                userId={user?.id}
                active={page === "jobs"}
                columns={preferences.jobColumns}
                updateSeconds={JOB_UPDATES[preferences.jobUpdates].seconds}
                joinResults={preferences.joinResults}
              />
            </section>
            <section hidden={page !== "settings"}>
              <SettingsPage preferences={preferences} onChange={onPreferences} />
            </section>
          </>
        )}
      </main>
    </div>
  );
}
