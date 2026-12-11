import type { Org, OrgKind } from "../salesforce/org";
import type { User } from "../salesforce/user";

const LABELS: Record<OrgKind, string> = {
  production: "Production",
  sandbox: "Sandbox",
  developer: "Developer Edition",
};

export function OrgCard({ org, host, user }: { org: Org; host: string; user?: User }) {
  return (
    <div className="org" title={host}>
      <strong>{org.name}</strong>
      <small>{LABELS[org.kind]}</small>
      {user && <small>{user.username}</small>}
    </div>
  );
}
