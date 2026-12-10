import { ExcelPreviewError } from './error'
import { EXCEL_LIMITS, type ExcelWorkerReply } from './model'
import { convertXlsx } from './xlsx'

self.onmessage = async (event: MessageEvent<ArrayBuffer>): Promise<void> => {
  let result: ExcelWorkerReply
  try {
    if (event.data.byteLength > EXCEL_LIMITS.maxBytes) throw new ExcelPreviewError('tooLarge')
    result = { preview: await convertXlsx(new Uint8Array(event.data), EXCEL_LIMITS) }
  } catch (error) {
    result = {
      error:
        error instanceof ExcelPreviewError && error.code === 'tooLarge' ? 'tooLarge' : 'invalid'
    }
  }
  self.postMessage(result)
}
