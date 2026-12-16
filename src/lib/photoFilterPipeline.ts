/**
 * Lazy-loaded photo filter orchestration pipeline (P07d).
 *
 * Dynamically imported ONLY when an owner selects a photo in Studio so customer
 * routes carry zero MediaPipe / filter bundle weight.
 *
 * Pipeline:
 *  1. Validate image MIME (JPG/PNG/WebP) & size (<= 5 MB)
 *  2. Decode onto fresh Canvas -> EXIF/GPS stripped -> resize (1600px media / 800px avatar)
 *  3. Run local MediaPipe Selfie Segmenter on working canvas:
 *     - Person detected -> remove background (Filter A+ Look bg / Pop Art Ben-Day bg)
 *     - No person (product/dish/room) -> apply filter to full frame, no cutout
 *  4. Produce preview data URLs + ready-to-upload WebP/JPEG (~80%) Blobs for:
 *     - Plain (Geen filter)
 *     - Cartoon (Filter A+)
 *     - Pop Art (4 Look-derived color variants + on-demand 2x2 4-vak grid Blob)
 */

import {
  applyFilterAPlusToPixels,
  applyPopArtFilterToPixels,
  canvasToWebpOrJpegBlob,
  composePopArtGridCanvas,
  decodeImageFile,
  derivePopArtPalettes,
  hexToRgb,
  HOST_AVATAR_MAX_PX,
  MEDIA_PHOTO_MAX_PX,
  type PopArtPalette,
} from '@/lib/cartoonFilter';
import { segmentPersonInCanvas } from '@/lib/selfieSegmenter';

export type PhotoFilterChoice =
  | 'plain'
  | 'cartoon'
  | 'popart_0'
  | 'popart_1'
  | 'popart_2'
  | 'popart_3';

export interface PopArtVariantPreview {
  choice: 'popart_0' | 'popart_1' | 'popart_2' | 'popart_3';
  palette: PopArtPalette;
  dataUrl: string;
  blob: Blob;
}

export interface FilteredPhotoCandidateSet {
  width: number;
  height: number;
  personDetected: boolean;
  personRatio: number;
  originalDataUrl: string;
  originalBlob: Blob;
  cartoonDataUrl: string;
  cartoonBlob: Blob;
  popArtVariants: readonly [
    PopArtVariantPreview,
    PopArtVariantPreview,
    PopArtVariantPreview,
    PopArtVariantPreview,
  ];
  /** Resolves the Blob for the owner's selected filter (only the chosen result is uploaded). */
  getBlobForChoice: (choice: PhotoFilterChoice) => Blob;
  /** Resolves the preview data URL for the owner's selected filter. */
  getDataUrlForChoice: (choice: PhotoFilterChoice) => string;
  /** On-demand builder for the 2x2 Pop Art 4-vak grid Blob (max 800px, EXIF-free). */
  buildPopArtGridBlob: () => Promise<Blob>;
}

export interface BuildFilteredPhotosOptions {
  maxDimension?: number;
  squareCrop?: boolean;
  lookSlug?: string | null;
  scheme?: string | null;
  accentHex?: string | null;
  lookBgHex?: string | null;
  /** Skip MediaPipe in lightweight unit tests when desired (defaults to false). */
  skipSegmentation?: boolean;
}

function renderPixelsToCanvas(
  pixels: Uint8ClampedArray,
  workW: number,
  workH: number,
  dstW: number,
  dstH: number,
): HTMLCanvasElement {
  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  const imgData = workCtx.createImageData(workW, workH);
  imgData.data.set(pixels);
  workCtx.putImageData(imgData, 0, 0);

  if (workW === dstW && workH === dstH) {
    return workCanvas;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = dstW;
  outCanvas.height = dstH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  outCtx.drawImage(workCanvas, 0, 0, dstW, dstH);
  return outCanvas;
}

function safeDataUrl(canvas: HTMLCanvasElement, quality = 0.8): string {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) {
    return webp;
  }
  return canvas.toDataURL('image/jpeg', quality);
}

export async function buildFilteredPhotoCandidates(
  file: File,
  options?: BuildFilteredPhotosOptions,
): Promise<FilteredPhotoCandidateSet> {
  const img = await decodeImageFile(file);
  const squareCrop = Boolean(options?.squareCrop);
  const maxDim = options?.maxDimension ?? (squareCrop ? HOST_AVATAR_MAX_PX : MEDIA_PHOTO_MAX_PX);

  const srcW = Math.max(1, img.naturalWidth || img.width || 1);
  const srcH = Math.max(1, img.naturalHeight || img.height || 1);

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  let dstW = srcW;
  let dstH = srcH;

  if (squareCrop) {
    const side = Math.min(srcW, srcH);
    sx = Math.floor((srcW - side) / 2);
    sy = Math.floor((srcH - side) / 2);
    sw = side;
    sh = side;
    const targetSide = Math.min(maxDim, side);
    dstW = targetSide;
    dstH = targetSide;
  } else {
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    dstW = Math.max(1, Math.round(srcW * scale));
    dstH = Math.max(1, Math.round(srcH * scale));
  }

  // 1. Fresh canvas -> EXIF/GPS completely stripped
  const origCanvas = document.createElement('canvas');
  origCanvas.width = dstW;
  origCanvas.height = dstH;
  const origCtx = origCanvas.getContext('2d');
  if (!origCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  origCtx.drawImage(img, sx, sy, sw, sh, 0, 0, dstW, dstH);

  // 2. Working canvas (<= 440px) for fast client-side segmentation + Filter A+ + 4x Pop Art
  const workMax = Math.min(440, Math.max(dstW, dstH));
  const workScale = Math.min(1, workMax / Math.max(dstW, dstH));
  const workW = Math.max(1, Math.round(dstW * workScale));
  const workH = Math.max(1, Math.round(dstH * workScale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  workCtx.drawImage(origCanvas, 0, 0, workW, workH);

  // 3. Local MediaPipe Selfie Segmenter (removes background ONLY when a person is detected)
  const seg = options?.skipSegmentation
    ? { mask: null, width: workW, height: workH, personDetected: false, personRatio: 0 }
    : await segmentPersonInCanvas(workCanvas);

  const srcPixels = workCtx.getImageData(0, 0, workW, workH);
  const lookBgRgb = hexToRgb(options?.lookBgHex ?? options?.accentHex, [255, 182, 39]);

  // 4. Filter A+ ("geschilderd")
  const cartoonPixels = applyFilterAPlusToPixels(srcPixels, {
    personMask: seg.mask,
    backgroundColor: lookBgRgb,
  });
  const cartoonCanvas = renderPixelsToCanvas(cartoonPixels, workW, workH, dstW, dstH);

  // 5. Pop Art (4 Look-derived color variants)
  const palettes = derivePopArtPalettes({
    lookSlug: options?.lookSlug,
    scheme: options?.scheme,
    accentHex: options?.accentHex,
  });

  const popArtCanvases: HTMLCanvasElement[] = [];
  for (const pal of palettes) {
    const popPixels = applyPopArtFilterToPixels(srcPixels, pal, {
      personMask: seg.mask,
    });
    popArtCanvases.push(renderPixelsToCanvas(popPixels, workW, workH, dstW, dstH));
  }

  const [originalBlob, cartoonBlob, pop0Blob, pop1Blob, pop2Blob, pop3Blob] = await Promise.all([
    canvasToWebpOrJpegBlob(origCanvas, 0.8),
    canvasToWebpOrJpegBlob(cartoonCanvas, 0.82),
    canvasToWebpOrJpegBlob(popArtCanvases[0]!, 0.82),
    canvasToWebpOrJpegBlob(popArtCanvases[1]!, 0.82),
    canvasToWebpOrJpegBlob(popArtCanvases[2]!, 0.82),
    canvasToWebpOrJpegBlob(popArtCanvases[3]!, 0.82),
  ]);

  const popArtVariants: FilteredPhotoCandidateSet['popArtVariants'] = [
    {
      choice: 'popart_0',
      palette: palettes[0],
      dataUrl: safeDataUrl(popArtCanvases[0]!, 0.82),
      blob: pop0Blob,
    },
    {
      choice: 'popart_1',
      palette: palettes[1],
      dataUrl: safeDataUrl(popArtCanvases[1]!, 0.82),
      blob: pop1Blob,
    },
    {
      choice: 'popart_2',
      palette: palettes[2],
      dataUrl: safeDataUrl(popArtCanvases[2]!, 0.82),
      blob: pop2Blob,
    },
    {
      choice: 'popart_3',
      palette: palettes[3],
      dataUrl: safeDataUrl(popArtCanvases[3]!, 0.82),
      blob: pop3Blob,
    },
  ];

  const originalDataUrl = safeDataUrl(origCanvas, 0.8);
  const cartoonDataUrl = safeDataUrl(cartoonCanvas, 0.82);

  const getBlobForChoice = (choice: PhotoFilterChoice): Blob => {
    switch (choice) {
      case 'cartoon':
        return cartoonBlob;
      case 'popart_0':
        return popArtVariants[0].blob;
      case 'popart_1':
        return popArtVariants[1].blob;
      case 'popart_2':
        return popArtVariants[2].blob;
      case 'popart_3':
        return popArtVariants[3].blob;
      default:
        return originalBlob;
    }
  };

  const getDataUrlForChoice = (choice: PhotoFilterChoice): string => {
    switch (choice) {
      case 'cartoon':
        return cartoonDataUrl;
      case 'popart_0':
        return popArtVariants[0].dataUrl;
      case 'popart_1':
        return popArtVariants[1].dataUrl;
      case 'popart_2':
        return popArtVariants[2].dataUrl;
      case 'popart_3':
        return popArtVariants[3].dataUrl;
      default:
        return originalDataUrl;
    }
  };

  const buildPopArtGridBlob = async (): Promise<Blob> => {
    const gridCanvas = composePopArtGridCanvas(
      [popArtCanvases[0]!, popArtCanvases[1]!, popArtCanvases[2]!, popArtCanvases[3]!],
      HOST_AVATAR_MAX_PX,
    );
    return canvasToWebpOrJpegBlob(gridCanvas, 0.82);
  };

  return {
    width: dstW,
    height: dstH,
    personDetected: seg.personDetected,
    personRatio: seg.personRatio,
    originalDataUrl,
    originalBlob,
    cartoonDataUrl,
    cartoonBlob,
    popArtVariants,
    getBlobForChoice,
    getDataUrlForChoice,
    buildPopArtGridBlob,
  };
}
