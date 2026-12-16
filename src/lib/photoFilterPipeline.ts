/**
 * Lazy-loaded photo filter orchestration pipeline (P07d + P07d2).
 *
 * Dynamically imported ONLY when an owner selects a photo in Studio so customer
 * routes carry zero MediaPipe / filter bundle weight.
 *
 * Pipeline:
 *  1. Validate image MIME (JPG/PNG/WebP) & size (<= 5 MB)
 *  2. Decode onto fresh Canvas -> EXIF/GPS stripped -> resize (1600px media / 800px avatar)
 *  3. Run local MediaPipe Selfie Segmenter ONCE on working canvas:
 *     - Person detected -> remove background
 *     - No person (product/dish/room) -> apply filter to full frame, no cutout
 *  4. Precompute shared PopArtPreparedSource ONCE so switching across 4 styles x 5 variants
 *     (4 fixed palettes + 1 Look-derived variant) and updating Stripverhaal bubble text is instant.
 *  5. Encode WebP/JPEG (~80%) Blob lazily ONLY for the chosen result (and optional 4-vak grid) on save.
 */

import {
  applyFilterAPlusToPixels,
  canvasToWebpOrJpegBlob,
  composePopArtGridCanvas,
  decodeImageFile,
  DEFAULT_POP_ART_BUBBLE_TEXT,
  derivePopArtStylePalettes,
  drawComicSpeechBubble,
  hexToRgb,
  HOST_AVATAR_MAX_PX,
  MEDIA_PHOTO_MAX_PX,
  preparePopArtSource,
  renderPopArtVariantFromPrepared,
  sanitizePopArtBubbleText,
  type PopArtPalette,
  type PopArtStyleId,
} from '@/lib/cartoonFilter';
import {
  DEFAULT_POPART_CHOICE,
  DEFAULT_POPART_STYLE,
  isPopArtChoice,
  makePopArtChoice,
  parsePopArtChoice,
  type PhotoFilterChoice,
  type PopArtChoice,
  type PopArtVariantIndex,
} from '@/lib/photoFilterSession';
import { segmentPersonInCanvas } from '@/lib/selfieSegmenter';

export {
  DEFAULT_POPART_CHOICE,
  DEFAULT_POPART_STYLE,
  isPopArtChoice,
  makePopArtChoice,
  parsePopArtChoice,
  type PhotoFilterChoice,
  type PopArtChoice,
  type PopArtStyleId,
  type PopArtVariantIndex,
};

export interface PopArtVariantPreview {
  choice: PopArtChoice;
  style: PopArtStyleId;
  variantIndex: PopArtVariantIndex;
  palette: PopArtPalette;
  dataUrl: string;
}

export interface FilteredPhotoCandidateSet {
  width: number;
  height: number;
  personDetected: boolean;
  personRatio: number;
  originalDataUrl: string;
  cartoonDataUrl: string;
  /** 1 live thumbnail preview per Pop Art style for the 4 Step-1 style buttons. */
  popArtStylePreviews: Readonly<Record<PopArtStyleId, string>>;
  /** Returns the 5 variants (4 fixed A–D + 1 Look-derived) for a chosen Pop Art style. */
  getPopArtVariants: (style: PopArtStyleId, bubbleText?: string) => readonly PopArtVariantPreview[];
  /** Resolves the preview data URL for the owner's selected filter. */
  getDataUrlForChoice: (choice: PhotoFilterChoice, bubbleText?: string) => string;
  /** Lazily encodes the Blob ONLY for the owner's selected filter (never uploads unselected variants). */
  getBlobForChoice: (choice: PhotoFilterChoice, bubbleText?: string) => Promise<Blob>;
  /**
   * On-demand builder for the 2x2 Pop Art 4-vak grid Blob (max 800px, EXIF-free).
   * Uses [A, B, C, D] when A–D is selected, or [Look, A, B, C] when the Look variant (index 4) is selected.
   */
  buildPopArtGridBlob: (
    style: PopArtStyleId,
    selectedVariantIndex: PopArtVariantIndex,
    bubbleText?: string,
  ) => Promise<Blob>;
}

export interface BuildFilteredPhotosOptions {
  maxDimension?: number;
  squareCrop?: boolean;
  lookSlug?: string | null;
  scheme?: string | null;
  accentHex?: string | null;
  lookBgHex?: string | null;
  /** Initial Stripverhaal speech bubble text (defaults to "HALLO!"). */
  initialBubbleText?: string;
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

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = src.width;
  copy.height = src.height;
  const ctx = copy.getContext('2d');
  if (!ctx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  ctx.drawImage(src, 0, 0);
  return copy;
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

  // 2. Working canvas (<= 440px) for fast client-side segmentation + Filter A+ + Pop Art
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

  // 5. Shared Pop Art precomputation (done ONCE for all 4 styles x 5 variants)
  const preparedPopArt = preparePopArtSource(srcPixels, {
    personMask: seg.mask,
  });

  const lookOpts = {
    lookSlug: options?.lookSlug,
    scheme: options?.scheme,
    accentHex: options?.accentHex,
  };

  // Cache of base (bubble-free) canvases per style & variant index
  const baseCanvasCache = new Map<string, HTMLCanvasElement>();
  const palettesByStyle: Record<
    PopArtStyleId,
    readonly [PopArtPalette, PopArtPalette, PopArtPalette, PopArtPalette, PopArtPalette]
  > = {
    kleurblokken: derivePopArtStylePalettes('kleurblokken', lookOpts),
    stripverhaal: derivePopArtStylePalettes('stripverhaal', lookOpts),
    poster: derivePopArtStylePalettes('poster', lookOpts),
    neon: derivePopArtStylePalettes('neon', lookOpts),
  };

  const getBaseVariantCanvas = (
    style: PopArtStyleId,
    variantIndex: PopArtVariantIndex,
  ): HTMLCanvasElement => {
    const key = `${style}:${variantIndex}`;
    const cached = baseCanvasCache.get(key);
    if (cached) return cached;
    const pal = palettesByStyle[style][variantIndex];
    const pixels = renderPopArtVariantFromPrepared(preparedPopArt, pal);
    const canvas = renderPixelsToCanvas(pixels, workW, workH, dstW, dstH);
    baseCanvasCache.set(key, canvas);
    return canvas;
  };

  const getFinalVariantCanvas = (
    style: PopArtStyleId,
    variantIndex: PopArtVariantIndex,
    bubbleText?: string,
  ): HTMLCanvasElement => {
    const base = getBaseVariantCanvas(style, variantIndex);
    if (style !== 'stripverhaal') {
      return base;
    }
    const clean = sanitizePopArtBubbleText(bubbleText);
    if (!clean) {
      return base;
    }
    const copy = cloneCanvas(base);
    drawComicSpeechBubble(copy, clean);
    return copy;
  };

  // Cache of rendered variant preview arrays keyed by `${style}:${cleanBubbleText}`
  const variantPreviewCache = new Map<string, readonly PopArtVariantPreview[]>();

  const getPopArtVariants = (
    style: PopArtStyleId,
    bubbleText: string = DEFAULT_POP_ART_BUBBLE_TEXT,
  ): readonly PopArtVariantPreview[] => {
    const cleanBubble = style === 'stripverhaal' ? sanitizePopArtBubbleText(bubbleText) : '';
    const cacheKey = `${style}:${cleanBubble}`;
    const existing = variantPreviewCache.get(cacheKey);
    if (existing) return existing;

    const palettes = palettesByStyle[style];
    const list: PopArtVariantPreview[] = [];
    for (let idx = 0; idx < 5; idx += 1) {
      const variantIndex = idx as PopArtVariantIndex;
      const canvas = getFinalVariantCanvas(style, variantIndex, cleanBubble);
      list.push({
        choice: makePopArtChoice(style, variantIndex),
        style,
        variantIndex,
        palette: palettes[variantIndex],
        dataUrl: safeDataUrl(canvas, 0.82),
      });
    }
    variantPreviewCache.set(cacheKey, list);
    return list;
  };

  // Pre-generate 1 fast thumbnail per style for the 4 Step-1 style buttons
  const initialBubble = options?.initialBubbleText ?? DEFAULT_POP_ART_BUBBLE_TEXT;
  const popArtStylePreviews: Record<PopArtStyleId, string> = {
    kleurblokken: safeDataUrl(getFinalVariantCanvas('kleurblokken', 0), 0.78),
    stripverhaal: safeDataUrl(getFinalVariantCanvas('stripverhaal', 0, initialBubble), 0.78),
    poster: safeDataUrl(getFinalVariantCanvas('poster', 0), 0.78),
    neon: safeDataUrl(getFinalVariantCanvas('neon', 0), 0.78),
  };

  const originalDataUrl = safeDataUrl(origCanvas, 0.8);
  const cartoonDataUrl = safeDataUrl(cartoonCanvas, 0.82);

  const getDataUrlForChoice = (
    choice: PhotoFilterChoice,
    bubbleText: string = DEFAULT_POP_ART_BUBBLE_TEXT,
  ): string => {
    if (choice === 'plain') return originalDataUrl;
    if (choice === 'cartoon') return cartoonDataUrl;
    const parsed = parsePopArtChoice(choice);
    if (!parsed) return originalDataUrl;
    const variants = getPopArtVariants(parsed.style, bubbleText);
    return variants[parsed.variantIndex]?.dataUrl ?? originalDataUrl;
  };

  const getBlobForChoice = async (
    choice: PhotoFilterChoice,
    bubbleText: string = DEFAULT_POP_ART_BUBBLE_TEXT,
  ): Promise<Blob> => {
    if (choice === 'plain') {
      return canvasToWebpOrJpegBlob(origCanvas, 0.8);
    }
    if (choice === 'cartoon') {
      return canvasToWebpOrJpegBlob(cartoonCanvas, 0.82);
    }
    const parsed = parsePopArtChoice(choice);
    if (!parsed) {
      return canvasToWebpOrJpegBlob(origCanvas, 0.8);
    }
    const canvas = getFinalVariantCanvas(parsed.style, parsed.variantIndex, bubbleText);
    return canvasToWebpOrJpegBlob(canvas, 0.82);
  };

  const buildPopArtGridBlob = async (
    style: PopArtStyleId,
    selectedVariantIndex: PopArtVariantIndex,
    bubbleText: string = DEFAULT_POP_ART_BUBBLE_TEXT,
  ): Promise<Blob> => {
    // [Look, A, B, C] when Look variant (4) is chosen; [A, B, C, D] when A–D (0..3) is chosen
    const indices: readonly [
      PopArtVariantIndex,
      PopArtVariantIndex,
      PopArtVariantIndex,
      PopArtVariantIndex,
    ] = selectedVariantIndex === 4 ? [4, 0, 1, 2] : [0, 1, 2, 3];

    const panels: readonly [
      HTMLCanvasElement,
      HTMLCanvasElement,
      HTMLCanvasElement,
      HTMLCanvasElement,
    ] = [
      getFinalVariantCanvas(style, indices[0], bubbleText),
      getFinalVariantCanvas(style, indices[1], bubbleText),
      getFinalVariantCanvas(style, indices[2], bubbleText),
      getFinalVariantCanvas(style, indices[3], bubbleText),
    ];

    const gridCanvas = composePopArtGridCanvas(panels, HOST_AVATAR_MAX_PX);
    return canvasToWebpOrJpegBlob(gridCanvas, 0.82);
  };

  return {
    width: dstW,
    height: dstH,
    personDetected: seg.personDetected,
    personRatio: seg.personRatio,
    originalDataUrl,
    cartoonDataUrl,
    popArtStylePreviews,
    getPopArtVariants,
    getDataUrlForChoice,
    getBlobForChoice,
    buildPopArtGridBlob,
  };
}
