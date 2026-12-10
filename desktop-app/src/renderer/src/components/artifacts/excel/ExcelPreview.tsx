import { Workbook } from '@fortune-sheet/react'
import sheetStyles from '@fortune-sheet/react/dist/index.css?inline'
import { useEffect, useRef, useState } from 'react'

import { base64ToBytes } from '@/lib/base64ToBytes'
import { EXCEL_LIMITS, type ExcelWorkerReply } from './model'

const scopedStyles = `@scope ([data-excel-preview]) { ${sheetStyles} }`
const featureLabels = {
  charts: '图表',
  images: '图片',
  shapes: '形状',
  conditionalFormatting: '条件格式'
}
const errorMessages = {
  invalid: '无法读取此 Excel 工作簿。',
  tooLarge: 'Excel 预览支持最大 16 MiB、合计 25 万格的工作簿。',
  timeout: 'Excel 工作簿解析超时。'
}
type PreviewState = ExcelWorkerReply | { error: 'timeout' }

export default function ExcelPreview({ base64 }: { base64: string }): React.JSX.Element {
  const [result, setResult] = useState<PreviewState>()
  const grid = useRef<HTMLDivElement>(null)
  const tooLarge = base64.length > Math.ceil(EXCEL_LIMITS.maxBytes / 3) * 4
  const state: PreviewState | undefined = tooLarge ? { error: 'tooLarge' } : result
  const ready = state !== undefined && 'preview' in state

  useEffect(() => {
    if (tooLarge) return
    const worker = new Worker(new URL('./excel.worker.ts', import.meta.url), { type: 'module' })
    const finish = (result: PreviewState): void => {
      clearTimeout(timer)
      worker.terminate()
      setResult(result)
    }
    const timer = window.setTimeout(() => finish({ error: 'timeout' }), EXCEL_LIMITS.timeoutMs)
    worker.onmessage = (event: MessageEvent<ExcelWorkerReply>) => finish(event.data)
    worker.onerror = () => finish({ error: 'invalid' })
    try {
      const buffer = base64ToBytes(base64).buffer
      worker.postMessage(buffer, [buffer])
    } catch {
      finish({ error: 'invalid' })
    }
    return () => {
      clearTimeout(timer)
      worker.terminate()
    }
  }, [base64, tooLarge])

  useEffect(() => {
    const element = grid.current
    if (!ready || !element || typeof ResizeObserver === 'undefined') return
    // FortuneSheet measures its canvas on window resize, including when the pane width changes.
    const observer = new ResizeObserver(() => window.dispatchEvent(new Event('resize')))
    observer.observe(element)
    return () => observer.disconnect()
  }, [ready])

  if (!state) return <p className="p-4 text-sm text-muted-foreground">正在读取 Excel 工作表…</p>
  if ('error' in state) {
    return (
      <p role="alert" className="p-6 text-center text-sm text-muted-foreground">
        {errorMessages[state.error]}
      </p>
    )
  }
  const { sheets, unsupportedFeatures } = state.preview
  const hasFormulas = sheets.some((sheet) =>
    sheet.celldata?.some((cell) => cell.v?.f !== undefined)
  )
  return (
    <section
      data-excel-preview
      aria-label="Excel 工作簿预览"
      className="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <style>{scopedStyles}</style>
      {(unsupportedFeatures.length > 0 || hasFormulas) && (
        <div
          role="note"
          className="shrink-0 space-y-1 border-b border-border px-3 py-2 text-xs text-muted-foreground"
        >
          {unsupportedFeatures.length > 0 && (
            <p>
              预览未显示{unsupportedFeatures.map((feature) => featureLabels[feature]).join('、')}
              。可用系统应用查看原件。
            </p>
          )}
          {hasFormulas && <p>公式显示工作簿上次保存的结果，结果可能过期或缺失。</p>}
        </div>
      )}
      <div ref={grid} data-slot="excel-grid" className="min-h-0 min-w-0 flex-1 bg-white text-black">
        <Workbook
          data={sheets}
          lang="zh"
          allowEdit={false}
          showToolbar={false}
          showFormulaBar
          showSheetTabs
          forceCalculation={false}
          cellContextMenu={['copy']}
          headerContextMenu={[]}
          sheetTabContextMenu={[]}
          filterContextMenu={[]}
        />
      </div>
    </section>
  )
}
