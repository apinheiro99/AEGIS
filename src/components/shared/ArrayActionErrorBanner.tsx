/** Shared array-action error banner - Dashboard and Disks pages both let the user start/stop the
 *  array (and Disks also unassigns/restores disks), and both need the same plain-error display. */
interface ArrayActionErrorBannerProps {
  actionError: string;
}

export function ArrayActionErrorBanner({ actionError }: ArrayActionErrorBannerProps) {
  return <div className="status-note status-note--error">{actionError}</div>;
}
