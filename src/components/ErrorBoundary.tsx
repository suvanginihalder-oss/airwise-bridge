import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Catches unexpected rendering or lazy-chunk errors inside view subtrees
 * so the application fails gracefully without a blank screen.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn("UI boundary caught render error:", error.message, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="p-6 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-sm text-center"
        >
          <p className="font-semibold">
            {this.props.fallbackTitle ?? "Something went wrong loading this section."}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-3 px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus:outline-none"
          >
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
