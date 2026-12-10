export type PresentationFrame = {
  x: number
  y: number
  width: number
  height: number
}

export type PresentationElement = {
  id: string
  name: string
  frame: PresentationFrame
  hyperlink?: string
}

export type PresentationSlide = {
  id: string
  number: number
  name: string
  elements: readonly PresentationElement[]
}

export type PresentationDocument = {
  width: number
  height: number
  slides: readonly PresentationSlide[]
}

export type PresentationWorkerRequest = {
  type: 'parse'
  requestId: string
  bytes: ArrayBuffer
}

export type PresentationWorkerResponse =
  | { type: 'parsed'; requestId: string; result: PresentationDocument }
  | { type: 'error'; requestId: string; message: string }
