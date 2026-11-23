import { Component, type ErrorInfo, type ReactNode } from "react";
import { BackupButton } from "./banners/BackupButton.tsx";

interface State { error: Error | undefined }

/** One per panel (§6): a panel that throws shows this instead of taking the page down. */
export class ErrorBoundary extends Component<{ name: string; children: ReactNode }, State> {
  override state: State = { error: undefined };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`The ${this.props.name} panel failed`, error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="panel-error" role="alert">
        <p>
          <span aria-hidden="true">✖</span> The {this.props.name} panel stopped working: {error.message}
        </p>
        <p>Your cards are still in the workspace. To be safe, back them up before reloading.</p>
        <p>
          <BackupButton />{" "}
          <button type="button" onClick={() => this.setState({ error: undefined })}>Try again</button>
        </p>
      </div>
    );
  }
}
