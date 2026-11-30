import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

// In-page QR scanner. Kept deliberately light so it is safe on low-end phones
// (an earlier version that decoded 1280x720 frames ~60 times a second could
// overheat or crash them):
// - asks for a small 640x480 stream
// - checks for a code about 4 times a second, not every frame
// - uses the browser's built-in BarcodeDetector where available, otherwise
//   jsQR on a small centre crop
// - turns the camera off as soon as a code is read, when the page is hidden,
//   on unmount, and after IDLE_MS without a code
const SCAN_EVERY_MS = 250;
const IDLE_MS = 60_000;
const CROP_PX = 360;

function cameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera permission was blocked. Allow camera access for this site in your browser settings, or use the camera app option below.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found on this device. Use the camera app option or type the ticket code.';
  }
  if (name === 'NotReadableError') {
    return 'The camera is being used by another app. Close it and try again.';
  }
  return 'The camera could not start. Use the camera app option below, or type the ticket code.';
}

export default function LiveQrScanner({ onResult, onClose }) {
  const videoRef = useRef(null);
  const [status, setStatus] = useState('starting'); // starting | scanning | error
  const [error, setError] = useState('');

  // Keep the latest callbacks without restarting the camera
  const onResultRef = useRef(onResult);
  const onCloseRef = useRef(onClose);
  onResultRef.current = onResult;
  onCloseRef.current = onClose;

  useEffect(() => {
    let stopped = false;
    let stream = null;
    let timer = 0;
    let idleTimer = 0;
    let detector = null;
    const canvas = document.createElement('canvas');
    canvas.width = CROP_PX;
    canvas.height = CROP_PX;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(idleTimer);
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const found = text => {
      stop();
      navigator.vibrate?.(120);
      onResultRef.current?.(text.trim());
    };

    const readFrame = async () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth) return null;
      if (detector) {
        const codes = await detector.detect(video);
        return codes?.[0]?.rawValue || null;
      }
      // jsQR on a centred square crop, scaled down to CROP_PX
      const side = Math.min(video.videoWidth, video.videoHeight);
      const sx = (video.videoWidth - side) / 2;
      const sy = (video.videoHeight - side) / 2;
      ctx.drawImage(video, sx, sy, side, side, 0, 0, CROP_PX, CROP_PX);
      const img = ctx.getImageData(0, 0, CROP_PX, CROP_PX);
      return jsQR(img.data, CROP_PX, CROP_PX, { inversionAttempts: 'dontInvert' })?.data || null;
    };

    const loop = async () => {
      if (stopped) return;
      try {
        const text = await readFrame();
        if (text && !stopped) {
          found(text);
          return;
        }
      } catch {
        // A failed frame is not fatal; try the next one
      }
      if (!stopped) timer = setTimeout(loop, SCAN_EVERY_MS);
    };

    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        stop();
        onCloseRef.current?.();
      }
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setError('This browser cannot open the camera inside the page. Use the camera app option below.');
        return;
      }
      try {
        if ('BarcodeDetector' in window) {
          const formats = await window.BarcodeDetector.getSupportedFormats?.();
          if (!formats || formats.includes('qr_code')) {
            detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          }
        }
      } catch {
        detector = null;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }
        });
        if (stopped) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        setStatus('scanning');
        idleTimer = setTimeout(() => {
          stop();
          onCloseRef.current?.('idle');
        }, IDLE_MS);
        loop();
      } catch (err) {
        if (stopped) return;
        stop();
        setStatus('error');
        setError(cameraError(err));
      }
    })();

    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      stop();
    };
  }, []);

  return (
    <div className="mx-auto w-full max-w-sm">
      <div className="relative aspect-square overflow-hidden rounded-3xl bg-neutral-900 shadow-md">
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" aria-label="Camera view" />

        {status !== 'error' && (
          <>
            {/* Aiming frame */}
            <div className="pointer-events-none absolute inset-[14%] rounded-2xl border-4 border-white/90 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" aria-hidden="true" />
            <p className="absolute inset-x-0 bottom-3 text-center text-sm font-bold text-white drop-shadow">
              {status === 'starting' ? 'Starting camera…' : 'Point at the QR pass'}
            </p>
          </>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 grid place-items-center p-5 text-center">
            <p className="text-sm font-semibold text-white">{error}</p>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onCloseRef.current?.()}
        className="mt-3 min-h-tap w-full rounded-xl border-2 border-neutral-300 bg-white px-4 py-2.5 text-sm font-bold text-neutral-700 hover:bg-neutral-50"
      >
        Stop camera
      </button>
    </div>
  );
}
