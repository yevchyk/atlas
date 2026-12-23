import { useMemo } from "react";
import { fakeModerationClient } from "../moderation/fakeClient";
import { ModerationScreen } from "../moderation/ModerationScreen";

/** The moderator screen on an in-memory queue: approve, edit, reject with a reason, read feedback. */
export function ModerationModule() {
  const client = useMemo(() => fakeModerationClient(), []);
  return (
    <div className="lab-preview">
      <ModerationScreen client={client} />
    </div>
  );
}
