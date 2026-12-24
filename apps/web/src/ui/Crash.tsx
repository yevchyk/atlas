import { Component, type ErrorInfo, type ReactNode } from "react";
import { Report } from "./Report";
import "../battle3d/battle3d.css";
import "./ui.css";

interface State {
  error: Error | null;
  report: boolean;
}

/** Whatever breaks on a screen, the player gets words and a way out instead of an empty page. */
export class Crash extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null, report: false };
  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("screen failed", error, info.componentStack);
  }
  private readonly away = () => this.setState({ error: null });
  override componentDidMount(): void {
    window.addEventListener("hashchange", this.away);
  }
  override componentWillUnmount(): void {
    window.removeEventListener("hashchange", this.away);
  }
  override render(): ReactNode {
    const { error, report } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="fb ui-splash ui-crash">
        <div role="alert">
          <h1>Цей екран зламався</h1>
          <p>Твої битви й військо на сервері, з ними все гаразд.</p>
          <button type="button" className="fb-main" onClick={() => window.location.reload()}>
            Відкрити гру заново
          </button>
          <a href="#/">На мапу</a>
          <button type="button" className="fb-quiet" onClick={() => this.setState({ report: true })}>
            Повідомити про проблему
          </button>
        </div>
        {report && (
          <Report
            error={(error.stack ?? error.message).slice(0, 480)}
            onClose={() => this.setState({ report: false })}
          />
        )}
      </main>
    );
  }
}

const RELOADED = "atlas.reloaded";

/**
 * After an update of the game an open page asks for parts that are no longer there. It is loaded anew, but not
 * twice in a row: then the trouble is something else, and the error is shown.
 */
export function reloadOnUpdate(): void {
  window.addEventListener("vite:preloadError", (event) => {
    const last = Number(sessionStorage.getItem(RELOADED) ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(RELOADED, String(Date.now()));
    event.preventDefault();
    window.location.reload();
  });
}
