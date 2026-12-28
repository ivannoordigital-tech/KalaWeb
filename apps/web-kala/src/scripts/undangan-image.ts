/**
 * Kompres gambar di browser sebelum upload ke editor undangan (Fase 3).
 *
 * - Validasi MIME & ukuran mentah (maks 15 MB) lebih awal.
 * - Resize sisi terpanjang maksimal 1600 px lewat Canvas.
 * - Encode WebP kualitas 0.85; fallback JPEG bila WebP tidak didukung.
 * - Hasil wajib <= 5 MB; server tetap memvalidasi magic bytes & memproses ulang (`sharp`).
 */
import { EDITOR_IMAGE_LIMITS } from '../lib/invitations/editor-common'

export class ImageCompressError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImageCompressError'
  }
}

export type ProgressStage = 'validate' | 'decode' | 'resize' | 'encode' | 'done'

export interface CompressedImage {
  blob: Blob
  dataBase64: string
  contentType: 'image/jpeg' | 'image/png' | 'image/webp'
  filename: string
  width: number
  height: number
  originalSize: number
  outputSize: number
}

export interface CompressImageOptions {
  maxDimension?: number
  quality?: number
  onProgress?: (stage: ProgressStage, percent?: number) => void
  /** Hook test/alternatif; default memakai createImageBitmap/HTMLImageElement. */
  loadSource?: (file: Blob) => Promise<LoadImageSource>
}

export interface LoadImageSource {
  width: number
  height: number
  source: CanvasImageSource
  close?: () => void
}

const ALLOWED_TYPES = new Set<string>([
  ...EDITOR_IMAGE_LIMITS.allowedTypes,
  'image/jpg',
])

export function normalizeImageMimeType(type: unknown): string {
  if (typeof type !== 'string') return ''
  const value = type.trim().toLowerCase()
  if (value === 'image/jpg') return 'image/jpeg'
  return value
}

/** Validasi awal File sebelum decode/kompres. */
export function validateRawImageFile(file: { type?: string; size?: number }): void {
  const mime = normalizeImageMimeType(file?.type)
  if (!ALLOWED_TYPES.has(mime)) {
    throw new ImageCompressError(
      'Hanya foto JPG, PNG, atau WebP yang didukung.'
    )
  }
  const size = typeof file?.size === 'number' ? file.size : 0
  if (size <= 0) {
    throw new ImageCompressError('File foto kosong atau tidak terbaca.')
  }
  if (size > EDITOR_IMAGE_LIMITS.maxRawBytes) {
    throw new ImageCompressError(
      'Ukuran foto asli terlalu besar. Maksimal 15 MB sebelum dikompres.'
    )
  }
}

export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension: number = EDITOR_IMAGE_LIMITS.maxDimension
): { width: number; height: number } {
  const w = Math.max(0, Math.floor(width))
  const h = Math.max(0, Math.floor(height))
  if (w === 0 || h === 0) return { width: 0, height: 0 }
  const max = Math.max(1, Math.floor(maxDimension))
  const longest = Math.max(w, h)
  if (longest <= max) return { width: w, height: h }
  const scale = max / longest
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  const btoaFn: ((data: string) => string) | undefined =
    typeof globalThis !== 'undefined' ? (globalThis as any).btoa : undefined
  if (typeof btoaFn !== 'function') {
    throw new ImageCompressError('Browser tidak mendukung konversi base64.')
  }
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode.apply(null, Array.from(chunk) as any)
  }
  return btoaFn(binary)
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  return bytesToBase64(new Uint8Array(buffer))
}

function sanitizeBaseName(name: unknown): string {
  const raw = typeof name === 'string' ? name : ''
  const withoutExt = raw.replace(/\.[A-Za-z0-9]{1,8}$/, '')
  const clean = withoutExt
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return clean || 'foto'
}

async function loadDefaultImageSource(file: Blob): Promise<LoadImageSource> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      close: () => bitmap.close(),
    }
  }
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new ImageCompressError('Gambar tidak dapat dibaca di perangkat ini.')
  }
  return await new Promise<LoadImageSource>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        source: img,
      })
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new ImageCompressError('Gambar tidak dapat dibaca atau rusak.'))
    }
    img.src = objectUrl
  })
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality)
  })
}

export async function compressImageFile(
  file: Blob,
  options: CompressImageOptions = {}
): Promise<CompressedImage> {
  const onProgress = options.onProgress || (() => {})
  onProgress('validate', 0)
  validateRawImageFile(file as any)

  const originalSize = file.size
  const maxDimension = options.maxDimension ?? EDITOR_IMAGE_LIMITS.maxDimension
  const quality = options.quality ?? EDITOR_IMAGE_LIMITS.quality
  const loadSource = options.loadSource || loadDefaultImageSource

  onProgress('decode', 15)
  let loaded: LoadImageSource
  try {
    loaded = await loadSource(file)
  } catch (err: any) {
    if (err instanceof ImageCompressError) throw err
    throw new ImageCompressError('Gambar tidak dapat dibaca atau rusak.')
  }

  if (!loaded.width || !loaded.height) {
    loaded.close?.()
    throw new ImageCompressError('Ukuran gambar tidak dapat dibaca.')
  }

  onProgress('resize', 40)
  const target = computeTargetDimensions(loaded.width, loaded.height, maxDimension)
  if (!target.width || !target.height) {
    loaded.close?.()
    throw new ImageCompressError('Ukuran gambar tidak valid.')
  }

  if (typeof document === 'undefined') {
    loaded.close?.()
    throw new ImageCompressError('Browser tidak mendukung pengolahan gambar.')
  }

  const canvas = document.createElement('canvas')
  canvas.width = target.width
  canvas.height = target.height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    loaded.close?.()
    throw new ImageCompressError('Browser tidak mendukung Canvas.')
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, target.width, target.height)
  ctx.drawImage(loaded.source, 0, 0, target.width, target.height)
  loaded.close?.()

  onProgress('encode', 70)
  let blob = await canvasToBlob(canvas, 'image/webp', quality)
  let contentType: CompressedImage['contentType'] = 'image/webp'
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', quality)
    contentType = 'image/jpeg'
  }
  if (!blob) {
    throw new ImageCompressError('Foto gagal dikompres. Coba gambar lain.')
  }
  if (blob.size > EDITOR_IMAGE_LIMITS.maxOutputBytes) {
    throw new ImageCompressError(
      'Ukuran foto setelah dikompres masih lebih dari 5 MB. Gunakan foto lain yang lebih kecil.'
    )
  }

  const dataBase64 = await blobToBase64(blob)
  if (dataBase64.length > EDITOR_IMAGE_LIMITS.maxBase64Length) {
    throw new ImageCompressError('Ukuran foto terlalu besar untuk diunggah.')
  }

  const filenameBase = sanitizeBaseName(
    typeof (file as any).name === 'string' ? (file as any).name : 'foto'
  )
  const extension = contentType === 'image/webp' ? '.webp' : '.jpg'

  onProgress('done', 100)
  return {
    blob,
    dataBase64,
    contentType,
    filename: `${filenameBase}${extension}`,
    width: target.width,
    height: target.height,
    originalSize,
    outputSize: blob.size,
  }
}
