import type { Org, OrgKind } from "../salesforce/org";

const LABELS: Record<OrgKind, string> = {
  production: "Production",
  sandbox: "Sandbox",
  developer: "Developer Edition",
};

export function OrgHeader({ org, host }: { org: Org; host: string }) {
  return (
    <p>
      <span className={`badge ${org.kind}`}>{LABELS[org.kind]}</span> <strong>{org.name}</strong> (
      {host})
    </p>
  );
}
