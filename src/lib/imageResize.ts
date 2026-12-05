/**
 * Client-side image resize & WebP conversion (PRIMO_SPEC.md §2: max 1600px WebP).
 * Only JPG, PNG, and WebP inputs are accepted (no SVG/HTML).
 */
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_DIMENSION = 1600;
const MAX_BYTES = 5 * 1024 * 1024;

export async function resizeImageToWebp(file: File): Promise<Blob> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('INVALID_IMAGE_TYPE');
  }
  if (file.size > MAX_BYTES * 2) {
    throw new Error('FILE_TOO_LARGE');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      el.src = bitmapUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.86);
    });

    if (!blob) return file;
    if (blob.size > MAX_BYTES) {
      throw new Error('FILE_TOO_LARGE');
    }
    return blob;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
