// Adapted from @deepseek-ai/dsh-client-ui-sidebar-documentpreview 0.2.2-rc.5.
// See resources/licenses/bisheng-office-preview.txt for the MIT license.
/** Locale-independent spreadsheet parser failure categories. */
export class ExcelPreviewError extends Error {
  /** @param code - User-actionable parser failure. */
  constructor(
    readonly code: 'invalid' | 'tooLarge' | 'timeout' | 'encoding',
    options?: ErrorOptions
  ) {
    super(code, options)
    this.name = 'ExcelPreviewError'
  }
}
