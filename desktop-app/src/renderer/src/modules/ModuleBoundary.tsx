import { Component, Suspense, type ReactNode } from 'react'

type Props = { name: string; children: ReactNode }

export class ModuleBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <p role="alert" className="m-auto p-5 text-sm text-muted-foreground">
          {this.props.name}加载失败，请关闭后重试。
        </p>
      )
    }
    return (
      <Suspense
        fallback={
          <p role="status" className="m-auto p-5 text-sm text-muted-foreground">
            正在加载{this.props.name}…
          </p>
        }
      >
        {this.props.children}
      </Suspense>
    )
  }
}
