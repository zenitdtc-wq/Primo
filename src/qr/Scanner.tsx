import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import {
  parsePrimoQr,
  type ParsePrimoQrContext,
  type ParsedPrimoQr,
  type QrParseErrorKey,
} from '@/qr/parse';

export interface QrScannerProps {
  /** Context for side (staff/customer) and venue validation. */
  context?: ParsePrimoQrContext;
  /** Called immediately when a valid Primo QR or typed short code is decoded. Camera is already stopped. */
  onDecoded: (parsed: ParsedPrimoQr) => void;
  /** Called when the user closes the scanner. */
  onClose?: () => void;
  /** Optional error message from parent (e.g. server returned expired / other venue). */
  externalErrorKey?: string | null;
}

type CameraStatus = 'starting' | 'active' | 'denied' | 'unavailable' | 'stopped';

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

function playSoftTick(): void {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.06);
    setTimeout(() => void ctx.close(), 120);
  } catch {
    // Ignore audio failures when blocked by autoplay policy
  }
}

function triggerHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(35);
    }
  } catch {
    // Ignore unsupported platforms
  }
}

/**
 * Shared Primo QR Scanner (§16.7.19).
 * Always import lazily (`React.lazy(() => import('@/qr/Scanner'))`) so neither the scanner
 * nor jsQR enters the first-page bundle.
 *
 * Camera frames never leave the device and are never stored.
 * Stops all camera tracks immediately on valid scan, unmount, or hidden tab.
 */
export function QrScanner({
  context,
  onDecoded,
  onClose,
  externalErrorKey = null,
}: QrScannerProps) {
  const intl = useIntl();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef<boolean>(false);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('starting');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false); // Sound OFF by default (DESIGN_STANDARD §7)
  const [typedCode, setTypedCode] = useState('');
  const [errorKey, setErrorKey] = useState<QrParseErrorKey | null>(null);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const contextRef = useRef(context);
  contextRef.current = context;
  const onDecodedRef = useRef(onDecoded);
  onDecodedRef.current = onDecoded;

  const stopCamera = useCallback(() => {
    activeRef.current = false;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleRawValue = useCallback(
    (raw: string) => {
      const parsed = parsePrimoQr(raw, contextRef.current);
      if (!parsed.ok) {
        setErrorKey(parsed.errorKey);
        return false;
      }
      setErrorKey(null);
      stopCamera();
      setCameraStatus('stopped');
      triggerHaptic();
      if (soundEnabledRef.current) {
        playSoftTick();
      }
      onDecodedRef.current(parsed);
      return true;
    },
    [stopCamera],
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    setErrorKey(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraStatus('unavailable');
      return;
    }

    setCameraStatus('starting');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setCameraStatus('denied');
      } else {
        setCameraStatus('unavailable');
      }
      return;
    }

    streamRef.current = stream;
    activeRef.current = true;

    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay may resolve asynchronously
      }
    }

    const track = stream.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function') {
      const caps = track.getCapabilities() as { torch?: boolean };
      if (caps.torch) {
        setTorchSupported(true);
      }
    }

    setCameraStatus('active');

    // Prefer native BarcodeDetector when it explicitly supports qr_code; else lazy-load jsQR
    let detector: BarcodeDetectorLike | null = null;
    const DetectorCtor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
      .BarcodeDetector;
    if (typeof DetectorCtor === 'function') {
      try {
        const supported =
          typeof DetectorCtor.getSupportedFormats === 'function'
            ? await DetectorCtor.getSupportedFormats()
            : [];
        if (supported.includes('qr_code')) {
          detector = new DetectorCtor({ formats: ['qr_code'] });
        }
      } catch {
        detector = null;
      }
    }

    let jsQrFn:
      | ((
          data: Uint8ClampedArray,
          width: number,
          height: number,
          opts?: { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' },
        ) => { data: string } | null)
      | null = null;

    if (!detector) {
      try {
        const mod = await import('jsqr');
        jsQrFn = mod.default;
      } catch {
        jsQrFn = null;
      }
    }

    const scanFrame = async () => {
      if (!activeRef.current) return;
      const vid = videoRef.current;
      if (vid && vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
        try {
          let raw: string | null = null;
          if (detector) {
            const found = await detector.detect(vid);
            raw = found[0]?.rawValue ?? null;
          } else if (jsQrFn) {
            const canvas = canvasRef.current ?? document.createElement('canvas');
            canvasRef.current = canvas;
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(vid.videoWidth, vid.videoHeight));
            const w = Math.max(1, Math.round(vid.videoWidth * scale));
            const h = Math.max(1, Math.round(vid.videoHeight * scale));
            if (canvas.width !== w) canvas.width = w;
            if (canvas.height !== h) canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(vid, 0, 0, w, h);
              const img = ctx.getImageData(0, 0, w, h);
              const decoded = jsQrFn(img.data, w, h, { inversionAttempts: 'dontInvert' });
              raw = decoded?.data ?? null;
            }
          }

          if (raw && handleRawValue(raw)) {
            return;
          }
        } catch {
          // Ignore single frame errors and keep scanning
        }
      }

      if (activeRef.current) {
        timerRef.current = setTimeout(() => {
          void scanFrame();
        }, 200);
      }
    };

    timerRef.current = setTimeout(() => {
      void scanFrame();
    }, 200);
  }, [handleRawValue, stopCamera]);

  useEffect(() => {
    void startCamera();

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopCamera();
        setCameraStatus('stopped');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore if device refuses torch constraint
    }
  };

  const handleManualSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    handleRawValue(typedCode);
  };

  const shownErrorKey = externalErrorKey || errorKey;
  const showCameraView = cameraStatus === 'starting' || cameraStatus === 'active';

  return (
    <div className="primo-scanner" data-testid="qr-scanner">
      <div className="primo-row" style={{ justifyContent: 'space-between' }}>
        <h2 className="primo-heading" style={{ fontSize: 18 }}>
          <FormattedMessage id="qr.scan.title" />
        </h2>
        {onClose && (
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="qr-scanner-close"
            onClick={() => {
              stopCamera();
              onClose();
            }}
          >
            <FormattedMessage id="common.close" />
          </button>
        )}
      </div>

      {shownErrorKey && (
        <div className="primo-banner primo-banner--err" role="alert" data-testid="qr-scan-error">
          <FormattedMessage id={shownErrorKey} />
        </div>
      )}

      {showCameraView ? (
        <div className="primo-scanner-viewport">
          <video
            ref={videoRef}
            className="primo-scanner-video"
            muted
            playsInline
            aria-label={intl.formatMessage({ id: 'qr.scan.aim' })}
          />
          <div className="primo-scanner-reticle" aria-hidden="true">
            <span className="primo-scanner-corner primo-scanner-corner--tl" />
            <span className="primo-scanner-corner primo-scanner-corner--tr" />
            <span className="primo-scanner-corner primo-scanner-corner--bl" />
            <span className="primo-scanner-corner primo-scanner-corner--br" />
          </div>
          <div className="primo-scanner-aim-label">
            <FormattedMessage id="qr.scan.aim" />
          </div>
        </div>
      ) : cameraStatus === 'denied' ? (
        <div className="primo-banner primo-banner--warn" role="status" data-testid="qr-camera-denied">
          <FormattedMessage id="qr.scan.denied" />
        </div>
      ) : cameraStatus === 'unavailable' ? (
        <div className="primo-banner primo-banner--warn" role="status" data-testid="qr-camera-unavailable">
          <FormattedMessage id="qr.scan.noCamera" />
        </div>
      ) : null}

      <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {torchSupported && (
          <button
            type="button"
            className="primo-kchip"
            data-testid="qr-torch-toggle"
            aria-pressed={torchOn}
            onClick={() => void toggleTorch()}
          >
            <FormattedMessage id="qr.scan.torch" />
          </button>
        )}
        <button
          type="button"
          className="primo-kchip"
          data-testid="qr-sound-toggle"
          aria-pressed={soundEnabled}
          onClick={() => setSoundEnabled((v) => !v)}
        >
          <FormattedMessage id={soundEnabled ? 'qr.scan.soundOn' : 'qr.scan.soundOff'} />
        </button>
        {cameraStatus === 'stopped' && (
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="qr-scan-next"
            onClick={() => void startCamera()}
          >
            <FormattedMessage id="qr.scan.next" />
          </button>
        )}
      </div>

      {/* Always present: manual code fallback (becomes the main screen if camera is denied/missing) */}
      <form onSubmit={handleManualSubmit} className="primo-stack" style={{ gap: 8 }}>
        <label className="primo-field">
          <FormattedMessage id="qr.scan.typeCode" />
          <input
            type="text"
            className="primo-input"
            data-testid="scan-typed-code"
            value={typedCode}
            onChange={(ev) => {
              setTypedCode(ev.target.value);
              if (errorKey) setErrorKey(null);
            }}
            placeholder="PR 7K4Q 2M / 7K4Q / 4829"
            autoComplete="off"
            autoCapitalize="characters"
          />
        </label>
        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="scan-submit"
          disabled={!typedCode.trim()}
        >
          <FormattedMessage id="qr.scan.confirm" />
        </button>
      </form>
    </div>
  );
}

export default QrScanner;
