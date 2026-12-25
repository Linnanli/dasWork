export declare function openApprovalFixture(): Promise<{
  config: string
  requests: Array<{ instructions: string; tools: string[] }>
  release(): void
  close(): void
}>
