import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";

/**
 * Notes on the phone while the game is closed.
 * `install`: an iPhone allows them only to a game that was put on the home screen.
 */
export type PushState = "unknown" | "unsupported" | "install" | "denied" | "off" | "on";

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** The key of the server in the form the browser wants. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const plain = atob(key.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

const same = (a: ArrayBuffer | null, b: Uint8Array) => {
  if (!a || a.byteLength !== b.length) return false;
  const bytes = new Uint8Array(a);
  return b.every((x, i) => x === bytes[i]);
};

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Subscribes this browser, or renews what it has, and tells the server. */
async function connect(): Promise<void> {
  const worker = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const key = keyBytes((await api<{ key: string }>("/push")).key);
  let subscription = await worker.pushManager.getSubscription();
  // Another server, for example after its database was made anew: its notes would not be accepted.
  if (subscription && !same(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  await api("/push/subscription", { method: "PUT", body: { endpoint, keys } });
}

async function disconnect(): Promise<void> {
  const worker = await navigator.serviceWorker.getRegistration();
  const subscription = await worker?.pushManager.getSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  await api("/push/subscription", { method: "DELETE", body: { endpoint: subscription.endpoint } });
}

async function current(): Promise<PushState> {
  if (!supported()) return isApple() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const worker = await navigator.serviceWorker.getRegistration();
  const subscription = await worker?.pushManager.getSubscription();
  if (!subscription || Notification.permission !== "granted") return "off";
  // After a new login the server must learn whose browser this is now.
  await connect();
  return "on";
}

export interface Push {
  state: PushState;
  busy: boolean;
  trouble: boolean;
  turn: (on: boolean) => Promise<void>;
}

/** The switch «tell me when the game is closed». `onNote` runs when a note comes while the game is open. */
export function usePush(onNote: () => void): Push {
  const [state, setState] = useState<PushState>("unknown");
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState(false);

  useEffect(() => {
    let gone = false;
    current()
      .catch((): PushState => "off")
      .then((s) => !gone && setState(s));
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const listen = (event: MessageEvent<{ type?: string; ref?: string }>) => {
      if (event.data?.type === "note") onNote();
    };
    navigator.serviceWorker.addEventListener("message", listen);
    return () => navigator.serviceWorker.removeEventListener("message", listen);
  }, [onNote]);

  const turn = useCallback(async (on: boolean) => {
    setBusy(true);
    setTrouble(false);
    try {
      // Browsers ask the player only in answer to a tap, so this comes first.
      if (on && (await Notification.requestPermission()) !== "granted") {
        setState(Notification.permission === "denied" ? "denied" : "off");
        return;
      }
      await (on ? connect() : disconnect());
      setState(on ? "on" : "off");
    } catch {
      setTrouble(true);
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, trouble, turn };
}

/** A tap on a note leads to its battle, wherever in the game the player was. */
export function followNotes(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent<{ type?: string; ref?: string }>) => {
    if (event.data?.type === "open")
      window.location.hash = event.data.ref ? `#/battles/${event.data.ref}` : "#/battles";
  });
}
