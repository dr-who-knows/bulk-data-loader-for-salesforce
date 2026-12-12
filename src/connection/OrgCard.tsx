import type { Org, OrgKind } from "../salesforce/org";
import type { User } from "../salesforce/user";

const LABELS: Record<OrgKind, string> = {
  production: "Production",
  sandbox: "Sandbox",
  developer: "Developer Edition",
};

/** Holds a line of the card open until its text is known. */
const BLANK = "\u00a0";

interface Props {
  /** Until it is read, the card is blank, at the size it is about to have. */
  org?: Org;
  host: string;
  user?: User;
}

export function OrgCard({ org, host, user }: Props) {
  return (
    <div className={org ? "org" : "org loading"} title={host} aria-busy={!org}>
      <strong>{org?.name ?? BLANK}</strong>
      <small>{org ? LABELS[org.kind] : BLANK}</small>
      <small>{user?.username ?? BLANK}</small>
    </div>
  );
}
