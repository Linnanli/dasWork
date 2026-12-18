export function WorkspaceRestoreFailure({ title }: { title: string }): React.JSX.Element {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-sm text-muted-foreground">无法恢复“{title}”工作区内容。</p>
      <p className="text-xs text-muted-foreground">可以关闭此标签后重新打开。</p>
    </div>
  )
}
