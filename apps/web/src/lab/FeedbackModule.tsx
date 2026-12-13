import { useState } from "react";
import { FeedbackForm, type FeedbackPayload } from "../feedback/FeedbackForm";

/** The feedback form without a server: shows what would be sent. */
export function FeedbackModule() {
  const [last, setLast] = useState<FeedbackPayload | null>(null);
  return (
    <div className="lab-preview">
      <FeedbackForm
        send={async (payload) => {
          setLast(payload);
        }}
      />
      {last && (
        <>
          <h3>Що пішло б на сервер</h3>
          <pre>{JSON.stringify(last, null, 2)}</pre>
        </>
      )}
    </div>
  );
}
