import { PDFDocument } from 'pdf-lib'

/** Splits a PDF into small page ranges so each AI call stays under output limits. */
export async function splitPdf(
  bytes: Uint8Array,
  pagesPerChunk = 5,
): Promise<{ chunks: Uint8Array[]; pageCount: number }> {
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const pageCount = source.getPageCount()
  if (pageCount === 0) throw new Error('This PDF has no pages.')

  const chunks: Uint8Array[] = []
  for (let start = 0; start < pageCount; start += pagesPerChunk) {
    const end = Math.min(start + pagesPerChunk, pageCount)
    const document = await PDFDocument.create()
    const copied = await document.copyPages(
      source,
      Array.from({ length: end - start }, (_, index) => start + index),
    )
    for (const page of copied) document.addPage(page)
    chunks.push(await document.save())
  }
  return { chunks, pageCount }
}

export interface AdaptivePdfBatch {
  bytes: Uint8Array
  /** 1-based inclusive start page. */
  startPage: number
  /** 1-based inclusive end page. */
  endPage: number
  /** 0-based page index where the next batch should begin. */
  nextIndex: number
  /** True if even a single page exceeded maxChunkBytes. */
  oversized: boolean
}

/** Loads a PDF once so adaptive batches can be streamed out one at a time. */
export async function loadPdfDocument(bytes: Uint8Array): Promise<{ doc: PDFDocument; pageCount: number }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const pageCount = doc.getPageCount()
  if (pageCount === 0) throw new Error('This PDF has no pages.')
  return { doc, pageCount }
}

/**
 * Extracts the next batch of pages starting at `start` (0-based), shrinking the
 * page count (e.g. 10 → 5 → 2 → 1) whenever a chunk would exceed `maxChunkBytes`
 * so base64 uploads stay safely under serverless request limits.
 */
export async function buildAdaptivePdfBatch(
  source: PDFDocument,
  start: number,
  pageCount: number,
  maxPages = 10,
  maxChunkBytes = 2_600_000,
): Promise<AdaptivePdfBatch> {
  let size = Math.min(maxPages, pageCount - start)
  while (size >= 1) {
    const end = start + size
    const subset = await PDFDocument.create()
    const copied = await subset.copyPages(
      source,
      Array.from({ length: size }, (_, offset) => start + offset),
    )
    for (const page of copied) subset.addPage(page)
    const bytes = await subset.save()
    if (bytes.byteLength <= maxChunkBytes || size === 1) {
      return {
        bytes,
        startPage: start + 1,
        endPage: end,
        nextIndex: end,
        oversized: bytes.byteLength > maxChunkBytes,
      }
    }
    size = size > 5 ? 5 : size > 2 ? 2 : 1
  }
  throw new Error('Could not extract page batch from PDF.')
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const batchSize = 8192
  for (let index = 0; index < bytes.length; index += batchSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + batchSize))
  }
  return btoa(binary)
}
