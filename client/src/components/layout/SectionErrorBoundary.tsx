import { Component, type ErrorInfo, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

interface SectionErrorBoundaryProps {
  resetKey: string
  onGoHome?: () => void
  children: ReactNode
}

interface SectionErrorBoundaryState {
  error: Error | null
}

export class SectionErrorBoundary extends Component<SectionErrorBoundaryProps, SectionErrorBoundaryState> {
  state: SectionErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): SectionErrorBoundaryState {
    return { error }
  }

  componentDidUpdate(prevProps: SectionErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Section render error:", error, info)
  }

  private handleRetry = () => {
    this.setState({ error: null })
  }

  private handleGoHome = () => {
    this.setState({ error: null })
    this.props.onGoHome?.()
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-4 px-6 py-12 text-center"
      >
        <div className="max-w-md space-y-2">
          <h2 className="font-display text-xl font-semibold text-foreground">
            Something went wrong in this view
          </h2>
          {error.message && (
            <p className="text-sm text-muted-foreground">{error.message}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="outline" onClick={this.handleRetry}>
            Try again
          </Button>
          {this.props.onGoHome && (
            <Button onClick={this.handleGoHome}>
              Back to Logs
            </Button>
          )}
        </div>
      </div>
    )
  }
}
