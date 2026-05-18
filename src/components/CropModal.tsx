import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';

type CropRect = { x: number; y: number; w: number; h: number };
type DragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

interface CropModalProps {
  imageUrl: string;
  initialCrop?: CropRect;
  onClose: () => void;
  onApply: (crop: CropRect, naturalSize: { width: number; height: number }) => void;
}

const presets: { label: string; ratio: number | null }[] = [
  { label: '16:9', ratio: 16 / 9 },
  { label: '1:1', ratio: 1 },
  { label: '9:16', ratio: 9 / 16 },
  { label: '21:9', ratio: 21 / 9 },
  { label: 'Free', ratio: null },
];

export const CropModal: React.FC<CropModalProps> = ({ imageUrl, initialCrop, onClose, onApply }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0, naturalWidth: 0, naturalHeight: 0 });
  const [crop, setCrop] = useState<CropRect>(initialCrop || { x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const [preset, setPreset] = useState('Free');
  const [dragging, setDragging] = useState<{ type: DragHandle; startX: number; startY: number; startCrop: CropRect } | null>(null);
  const [isCropping, setIsCropping] = useState(false);

  useEffect(() => {
    if (initialCrop) setCrop(initialCrop);
  }, [initialCrop?.x, initialCrop?.y, initialCrop?.w, initialCrop?.h]);

  const applyPreset = (ratio: number | null, label: string) => {
    setPreset(label);
    if (!ratio || imageSize.width <= 0 || imageSize.height <= 0) return;
    const imageAspect = imageSize.width / imageSize.height;
    let nextW: number;
    let nextH: number;
    if (ratio > imageAspect) {
      nextW = 0.9;
      nextH = (nextW * imageSize.width) / (ratio * imageSize.height);
    } else {
      nextH = 0.9;
      nextW = (nextH * imageSize.height * ratio) / imageSize.width;
    }
    nextW = Math.min(nextW, 0.98);
    nextH = Math.min(nextH, 0.98);
    setCrop({ x: (1 - nextW) / 2, y: (1 - nextH) / 2, w: nextW, h: nextH });
  };

  const startDrag = (event: React.MouseEvent, type: DragHandle) => {
    event.stopPropagation();
    event.preventDefault();
    setDragging({ type, startX: event.clientX, startY: event.clientY, startCrop: { ...crop } });
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return;
      const dx = (event.clientX - dragging.startX) / rect.width;
      const dy = (event.clientY - dragging.startY) / rect.height;
      const start = dragging.startCrop;

      if (dragging.type === 'move') {
        setCrop({
          ...start,
          x: Math.max(0, Math.min(1 - start.w, start.x + dx)),
          y: Math.max(0, Math.min(1 - start.h, start.y + dy)),
        });
        return;
      }

      let nextX = start.x;
      let nextY = start.y;
      let nextW = start.w;
      let nextH = start.h;
      if (dragging.type.includes('n')) { nextY = start.y + dy; nextH = start.h - dy; }
      if (dragging.type.includes('s')) nextH = start.h + dy;
      if (dragging.type.includes('w')) { nextX = start.x + dx; nextW = start.w - dx; }
      if (dragging.type.includes('e')) nextW = start.w + dx;
      if (nextX < 0) { nextW += nextX; nextX = 0; }
      if (nextY < 0) { nextH += nextY; nextY = 0; }
      nextW = Math.max(0.03, Math.min(1 - nextX, nextW));
      nextH = Math.max(0.03, Math.min(1 - nextY, nextH));
      setCrop({ x: nextX, y: nextY, w: nextW, h: nextH });
    };
    const onUp = () => setDragging(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging]);

  const applyCrop = async () => {
    if (isCropping || imageSize.naturalWidth <= 0 || imageSize.naturalHeight <= 0) return;
    setIsCropping(true);
    try {
      onApply(crop, { width: imageSize.naturalWidth, height: imageSize.naturalHeight });
    } catch (error) {
      console.error('Crop failed', error);
      alert('Crop failed for this image.');
    } finally {
      setIsCropping(false);
    }
  };

  return (
    <div className="crop-modal" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <button type="button" className="crop-modal-close" onClick={onClose} aria-label="Close crop"><X size={20} /></button>
      <div className="crop-preset-row">
        {presets.map(item => (
          <button
            key={item.label}
            type="button"
            className={preset === item.label ? 'is-active' : ''}
            onClick={() => applyPreset(item.ratio, item.label)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div ref={containerRef} className="crop-stage">
        <img
          src={imageUrl}
          alt="Crop"
          onLoad={(event) => {
            const img = event.currentTarget;
            setImageSize({
              width: img.clientWidth,
              height: img.clientHeight,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
            });
          }}
        />
        <div className="crop-shade" aria-hidden="true">
          <span style={{ top: 0, left: 0, right: 0, height: `${crop.y * 100}%` }} />
          <span style={{ bottom: 0, left: 0, right: 0, height: `${(1 - crop.y - crop.h) * 100}%` }} />
          <span style={{ top: `${crop.y * 100}%`, left: 0, width: `${crop.x * 100}%`, height: `${crop.h * 100}%` }} />
          <span style={{ top: `${crop.y * 100}%`, right: 0, width: `${(1 - crop.x - crop.w) * 100}%`, height: `${crop.h * 100}%` }} />
        </div>
        <div
          className="crop-box"
          onMouseDown={(event) => startDrag(event, 'move')}
          style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }}
        >
          {(['nw', 'ne', 'sw', 'se'] as const).map(corner => (
            <i
              key={corner}
              className={`crop-corner ${corner}`}
              onMouseDown={(event) => startDrag(event, corner)}
            />
          ))}
          {(['n', 's', 'w', 'e'] as const).map(edge => (
            <i
              key={edge}
              className={`crop-edge ${edge}`}
              onMouseDown={(event) => startDrag(event, edge)}
            />
          ))}
          <b className="v v1" />
          <b className="v v2" />
          <b className="h h1" />
          <b className="h h2" />
        </div>
      </div>
      <div className="crop-apply-row">
        <span>{imageSize.naturalWidth > 0 ? `${Math.round(crop.w * imageSize.naturalWidth)} x ${Math.round(crop.h * imageSize.naturalHeight)} px` : ''}</span>
        <button type="button" className="crop-reset" onClick={() => { setPreset('Free'); setCrop({ x: 0, y: 0, w: 1, h: 1 }); }} title="Reset crop">
          <RotateCcw size={18} />
        </button>
        <button type="button" className="crop-apply" onClick={applyCrop} disabled={isCropping} title="Apply crop">
          {isCropping ? '...' : <Check size={20} />}
        </button>
      </div>
    </div>
  );
};
