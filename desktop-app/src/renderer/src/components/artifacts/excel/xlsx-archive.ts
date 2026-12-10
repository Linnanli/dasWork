// Adapted from @deepseek-ai/dsh-client-ui-sidebar-documentpreview 0.2.2-rc.5.
// See resources/licenses/bisheng-office-preview.txt for the MIT license.
/** Prepare an ExcelJS-compatible preview copy while preserving the original file bytes. */
import { unzipSync, zipSync, type Unzipped } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import { ExcelPreviewError } from './error'
import type { ExcelUnsupportedFeature } from './model'

/** Owns the unpacked preview copy and its detected unsupported content. */
export class XlsxPreviewArchive {
  /** Detected workbook content that the preview does not display. */
  readonly unsupportedFeatures = new Set<ExcelUnsupportedFeature>()
  private readonly files: Unzipped
  private readonly parts = new Map<string, Uint8Array>()

  /**
   * Read an archive without modifying the borrowed source buffer.
   * @param bytes - Complete XLSX source bytes.
   * @throws When ZIP entries have ASCII case-equivalent names.
   */
  constructor(private readonly bytes: Uint8Array<ArrayBuffer>) {
    // Bound workspace files before ExcelJS inflates the archive in the worker.
    let expanded = 0
    let entries = 0
    this.files = unzipSync(bytes, {
      filter: ({ originalSize }) => {
        expanded += originalSize
        entries += 1
        if (expanded > 128 * 1024 * 1024 || entries > 10_000)
          throw new ExcelPreviewError('tooLarge')
        return true
      }
    })
    for (const [path, bytes] of Object.entries(this.files)) {
      if (path.endsWith('/')) continue
      const key = partKey(path)
      if (this.parts.has(key)) throw new Error(`Ambiguous XLSX part: ${path}`)
      this.parts.set(key, bytes)
    }
  }

  /**
   * Omit DrawingML and normalize legacy XML before ExcelJS parses the workbook.
   * @returns Source bytes when no changes are needed, otherwise an uncompressed temporary ZIP.
   */
  previewBytes(maxCells: number): Uint8Array<ArrayBuffer> {
    const entries = Object.entries(this.files)
    const omitted = new Set<string>()
    for (const [path, bytes] of entries) {
      // ExcelJS expects an unprefixed Properties root. Extended properties are
      // optional for the grid, so omit the incompatible part from this copy.
      if (
        partKey(path) === 'docprops/app.xml' &&
        /<[\w.-]+:Properties(?:\s|>)/u.test(decodeXml(bytes))
      ) {
        omitted.add(partKey(path))
      }
      // ExcelJS also discovers unreferenced drawings in its conventional directory.
      if (/^xl\/drawings\/(?:[^/]+\.xml|_rels\/[^/]+\.xml\.rels)$/i.test(path))
        omitted.add(partKey(path))
      const match = /^(.*\/)?_rels\/([^/]+)\.rels$/i.exec(path)
      if (match === null) continue
      const owner = `${match[1] ?? ''}${match[2]}`
      new XMLParser({
        removeNSPrefix: true,
        processEntities: false,
        ignoreAttributes: false,
        attributeNamePrefix: '',
        parseAttributeValue: false,
        updateTag: (tag: string, _path, attributes: Record<string, unknown>) => {
          const type =
            typeof attributes.Type === 'string'
              ? attributes.Type.replace(
                  /^http:\/\/purl\.oclc\.org\/ooxml\/officeDocument\/relationships\//,
                  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
                )
              : undefined
          if (tag !== 'Relationship' || attributes.TargetMode === 'External') return tag
          const drawing =
            type === 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing'
          if (
            !drawing &&
            type !== 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet'
          )
            return tag
          if (typeof attributes.Target !== 'string')
            throw new Error('Missing XLSX relationship target')
          const target = resolvePart(owner, attributes.Target)
          const content = this.parts.get(partKey(target))
          if (content === undefined) throw new Error(`Missing XLSX part: ${target}`)
          this.inspectContent(content, maxCells)
          if (drawing) {
            omitted.add(partKey(target))
            const split = target.lastIndexOf('/')
            omitted.add(
              partKey(`${target.slice(0, split + 1)}_rels/${target.slice(split + 1)}.rels`)
            )
          }
          return tag
        }
      }).parse(decodeXml(bytes))
    }
    const retained = entries
      .filter(([path]) => !omitted.has(partKey(path)))
      .map(
        ([path, bytes]) =>
          [path, /^xl\/.*\.xml$/iu.test(path) ? excelJsWorksheetXml(bytes) : bytes] as const
      )
    const changed =
      retained.length !== entries.length ||
      retained.some(([path, bytes]) => bytes !== this.files[path])
    return changed
      ? new Uint8Array(zipSync(Object.fromEntries(retained), { level: 0 }))
      : this.bytes
  }

  private inspectContent(bytes: Uint8Array, maxCells: number): void {
    new XMLParser({
      removeNSPrefix: true,
      processEntities: false,
      parseTagValue: false,
      stopNodes: ['*.sheetData'],
      ignoreAttributes: false,
      updateTag: (tag: string, _path, attributes: Record<string, unknown>) => {
        if (tag === 'mergeCell' && typeof attributes['@_ref'] === 'string') {
          // ExcelJS expands each merge on load. Check its lower-right cell before that allocation.
          const corner = /([A-Z]+)([1-9]\d*)$/iu.exec(attributes['@_ref'])
          if (corner) {
            const column = [...corner[1].toUpperCase()].reduce(
              (n, c) => n * 26 + c.charCodeAt(0) - 64,
              0
            )
            if (column * Number(corner[2]) > maxCells) throw new ExcelPreviewError('tooLarge')
          }
        }
        if (tag === 'chart') this.unsupportedFeatures.add('charts')
        if (tag === 'pic' || tag === 'picture') this.unsupportedFeatures.add('images')
        if (tag === 'sp' || tag === 'grpSp' || tag === 'cxnSp')
          this.unsupportedFeatures.add('shapes')
        if (tag === 'conditionalFormatting') this.unsupportedFeatures.add('conditionalFormatting')
        if (tag === 'sheetData') return false
        return tag
      }
    }).parse(decodeXml(bytes))
  }
}

// Some older workbooks prefix all SpreadsheetML elements. ExcelJS matches
// bare element names and still needs qualified attributes such as r:id.
function excelJsWorksheetXml(bytes: Uint8Array): Uint8Array {
  const xml = decodeXml(bytes)
  const prefix =
    /xmlns:([\w.-]+)\s*=\s*(['"])http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main\2/u.exec(
      xml
    )?.[1]
  if (!prefix) return bytes
  return new TextEncoder().encode(
    xml
      .replace(/(<\/?)([\w.-]+):/gu, (tag, opener, owner) => (owner === prefix ? opener : tag))
      .replace(/^<\?xml[^?]*\?>/u, (header) =>
        header.replace(/encoding\s*=\s*(['"])[^'"]+\1/iu, 'encoding="UTF-8"')
      )
  )
}

/** OPC compares part names using ASCII case equivalence, leaving ZIP names intact. */
function partKey(path: string): string {
  return path.replace(/[A-Z]/g, (character) => character.toLowerCase())
}

/** Decode the mandatory XML encodings without rewriting the archived bytes. */
function decodeXml(bytes: Uint8Array): string {
  const encoding =
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0)
      ? 'utf-16le'
      : (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c)
        ? 'utf-16be'
        : 'utf-8'
  return new TextDecoder(encoding, { fatal: true }).decode(bytes)
}

/** Resolve internal relationship targets without accepting traversal above the package root. */
function resolvePart(owner: string, target: string): string {
  const parts = target.startsWith('/') ? [] : owner.split('/').slice(0, -1)
  for (const segment of target.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (parts.length === 0) throw new Error('XLSX relationship escapes package')
      parts.pop()
    } else parts.push(segment)
  }
  return parts.join('/')
}
