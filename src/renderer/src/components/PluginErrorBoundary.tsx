import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "../ui";
import { Icon } from "./Icon";

interface BoundaryProps {
  pluginId: string;
  children: ReactNode;
}

interface BoundaryState {
  error: string | null;
  resetKey: number;
}

export function PluginErrorCard({
  pluginId,
  message,
  onRetry,
  retrying = false,
}: {
  pluginId: string;
  message: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <div className="plugin-error-card">
      <span className="plugin-error-icon">
        <Icon name="spark" size={18} />
      </span>
      <div>
        <strong>插件 {pluginId} 无法运行</strong>
        <p>{message}</p>
      </div>
      <Button variant="secondary" disabled={retrying} onClick={onRetry}>
        {retrying ? "重试中…" : "重试"}
      </Button>
    </div>
  );
}

export class PluginErrorBoundary extends Component<
  BoundaryProps,
  BoundaryState
> {
  state: BoundaryState = { error: null, resetKey: 0 };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return {
      error: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    void window.toolbox
      .reportLog("error", `插件 ${this.props.pluginId} 渲染失败`, {
        pluginId: this.props.pluginId,
        error:
          error instanceof Error
            ? {
                name: error.name,
                message: error.message,
                stack: error.stack,
              }
            : String(error),
        componentStack: info.componentStack,
      })
      .catch(() => undefined);
    console.error(`插件 ${this.props.pluginId} 渲染失败`, error, info);
  }

  componentDidUpdate(previous: BoundaryProps): void {
    if (previous.pluginId !== this.props.pluginId && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <PluginErrorCard
          pluginId={this.props.pluginId}
          message={this.state.error}
          onRetry={() =>
            this.setState((current) => ({
              error: null,
              resetKey: current.resetKey + 1,
            }))
          }
        />
      );
    }
    return (
      <div key={this.state.resetKey} className="plugin-boundary-content">
        {this.props.children}
      </div>
    );
  }
}
