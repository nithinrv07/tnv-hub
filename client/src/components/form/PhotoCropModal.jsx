import { useEffect, useRef, useState } from 'react';

// Zero-dependency 4:5 portrait crop, pan, zoom & rotate modal (outputs 480x600 JPEG)
const OUT_W = 480;
const OUT_H = 600;
const BOX_W = 240;
const BOX_H = 300;

export default function PhotoCropModal({ src, onCancel, onSave }) {
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  useEffect(() => {
    if (!src) return;
    const image = new Image();
    image.onload = () => {
      setImg(image);
      setZoom(1);
      setRotate(0);
      setOffset({ x: 0, y: 0 });
    };
    image.src = src;
  }, [src]);

  if (!src) return null;

  const isRotated = rotate % 180 !== 0;
  const natW = img ? (isRotated ? img.height : img.width) : 1;
  const natH = img ? (isRotated ? img.width : img.height) : 1;
  const baseScale = img ? Math.max(BOX_W / natW, BOX_H / natH) : 1;
  const scale = baseScale * zoom;

  const clampOffset = (nx, ny, nextScale = scale) => {
    if (!img) return { x: 0, y: 0 };
    const maxX = Math.max(0, (natW * nextScale - BOX_W) / 2);
    const maxY = Math.max(0, (natH * nextScale - BOX_H) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny))
    };
  };

  const onPointerDown = e => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const onPointerMove = e => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setOffset(clampOffset(dragRef.current.ox + dx, dragRef.current.oy + dy));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const handleZoom = nextZoom => {
    setZoom(nextZoom);
    setOffset(prev => clampOffset(prev.x, prev.y, baseScale * nextZoom));
  };

  const handleRotate = () => {
    setRotate(r => (r + 90) % 360);
    setOffset({ x: 0, y: 0 });
  };

  const handleSave = () => {
    if (!img) return;
    const canvas = document.createElement('canvas');
    canvas.width = OUT_W;
    canvas.height = OUT_H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUT_W, OUT_H);

    const outFactor = OUT_W / BOX_W;
    ctx.save();
    ctx.translate(OUT_W / 2 + offset.x * outFactor, OUT_H / 2 + offset.y * outFactor);
    ctx.rotate((rotate * Math.PI) / 180);
    const drawScale = scale * outFactor;
    ctx.drawImage(
      img,
      (-img.width * drawScale) / 2,
      (-img.height * drawScale) / 2,
      img.width * drawScale,
      img.height * drawScale
    );
    ctx.restore();
    onSave(canvas.toDataURL('image/jpeg', 0.88));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Edit and crop portrait photo">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-brand-green-dark">Adjust Portrait Photo</h3>
            <p className="text-xs text-neutral-muted">Drag to position, zoom or rotate for your ID card.</p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close" className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100">
            ✕
          </button>
        </div>

        <div className="flex justify-center">
          <div
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            style={{ width: BOX_W, height: BOX_H }}
            className="relative overflow-hidden rounded-xl border-2 border-brand-green bg-neutral-900 cursor-grab active:cursor-grabbing touch-none select-none"
          >
            {img && (
              <img
                src={src}
                alt="Crop preview"
                draggable={false}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: img.width,
                  height: img.height,
                  maxWidth: 'none',
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotate}deg) scale(${scale})`,
                  transformOrigin: 'center center'
                }}
              />
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <label htmlFor="photo-crop-zoom" className="text-xs font-bold text-neutral-700 w-12">Zoom</label>
            <input
              id="photo-crop-zoom"
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={zoom}
              onChange={e => handleZoom(Number(e.target.value))}
              className="flex-1 accent-brand-green"
            />
            <button
              type="button"
              onClick={handleRotate}
              className="rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
            >
              Rotate 90°
            </button>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="rounded-xl border border-neutral-300 px-4 py-2 text-xs font-bold text-neutral-700 hover:bg-neutral-50">
            Cancel
          </button>
          <button type="button" onClick={handleSave} className="rounded-xl bg-brand-green px-4 py-2 text-xs font-bold text-white hover:bg-brand-green-dark">
            Apply &amp; Save
          </button>
        </div>
      </div>
    </div>
  );
}
