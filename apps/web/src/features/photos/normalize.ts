export async function normalize(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 ** 2) {
    throw new Error('Choisissez une image JPEG, PNG ou WebP de 12 Mo maximum.')
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Photo illisible. Essayez une autre image.')
  })
  try {
    if (bitmap.width * bitmap.height > 50_000_000) throw new Error('Photo trop grande (50 mégapixels maximum).')
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Conversion indisponible dans ce navigateur.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.88))
    if (blob?.type !== 'image/webp' || blob.size > 5 * 1024 ** 2) {
      throw new Error('Conversion WebP impossible. Essayez une image plus petite.')
    }
    return blob
  } finally {
    bitmap.close()
  }
}
