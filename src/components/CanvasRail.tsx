import React, { useMemo } from 'react';
import { Grid2X2, Plus, X } from 'lucide-react';
import { useCanvasStore, CanvasImage, CanvasPage } from '../store/useCanvasStore';

const PREVIEW_CANVAS_WIDTH = 1280;
const PREVIEW_CANVAS_HEIGHT = 720;

const getPreviewBounds = (images: CanvasImage[]) => {
  if (!images.length) return { left: 0, top: 0, right: PREVIEW_CANVAS_WIDTH, bottom: PREVIEW_CANVAS_HEIGHT };
  const left = Math.min(0, ...images.map((image) => image.x));
  const top = Math.min(0, ...images.map((image) => image.y));
  const right = Math.max(PREVIEW_CANVAS_WIDTH, ...images.map((image) => image.x + image.width));
  const bottom = Math.max(PREVIEW_CANVAS_HEIGHT, ...images.map((image) => image.y + image.height));
  return { left, top, right, bottom };
};

const CanvasPreview = ({ canvas, overview = false, index }: { canvas: CanvasPage; overview?: boolean; index: number }) => {
  const {
    activeCanvasId,
    canvases,
    selectCanvas,
    removeCanvas,
    canvasDragImageId,
    setCanvasHoverId,
    moveCanvas,
    moveImageBetweenCanvases,
    setShowCanvasOverview,
  } = useCanvasStore();
  const bounds = useMemo(() => getPreviewBounds(canvas.images), [canvas.images]);
  const width = Math.max(1, bounds.right - bounds.left);
  const height = Math.max(1, bounds.bottom - bounds.top);
  const scale = Math.min(PREVIEW_CANVAS_WIDTH / width, PREVIEW_CANVAS_HEIGHT / height);
  const isActive = canvas.id === activeCanvasId;

  return (
    <button
      type="button"
      className={`canvas-rail-card ${isActive ? 'active' : ''}`}
      data-canvas-id={canvas.id}
      draggable
      onClick={() => {
        selectCanvas(canvas.id);
        if (overview) setShowCanvasOverview(false);
      }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-canvas-page', canvas.id);
      }}
      onPointerEnter={() => {
        if (canvasDragImageId) setCanvasHoverId(canvas.id);
      }}
      onPointerLeave={() => {
        if (canvasDragImageId) setCanvasHoverId(null);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (canvasDragImageId) setCanvasHoverId(canvas.id);
      }}
      onDrop={(event) => {
        event.preventDefault();
        const canvasPageId = event.dataTransfer.getData('application/x-canvas-page');
        if (canvasPageId && canvasPageId !== canvas.id) {
          moveCanvas(canvasPageId, index);
          return;
        }
        const canvasImageTransfer = event.dataTransfer.getData('application/x-canvas-image');
        if (canvasImageTransfer) {
          try {
            const { canvasId, imageId } = JSON.parse(canvasImageTransfer);
            if (canvasId && imageId && canvasId !== canvas.id) {
              moveImageBetweenCanvases(canvasId, canvas.id, imageId);
            }
          } catch {
            // Ignore malformed drags from outside the editor.
          }
        }
        setCanvasHoverId(null);
      }}
      title={canvas.name}
    >
      <div
        className="canvas-rail-preview"
        style={{
          backgroundColor: canvas.backgroundTransparent ? '#f8fafc' : canvas.backgroundColor,
          backgroundImage: canvas.backgroundTransparent
            ? 'linear-gradient(45deg, rgba(0,0,0,0.16) 25%, transparent 25%), linear-gradient(-45deg, rgba(0,0,0,0.16) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(0,0,0,0.16) 75%), linear-gradient(-45deg, transparent 75%, rgba(0,0,0,0.16) 75%)'
            : undefined,
        }}
      >
        {canvas.images.map((image) => (
          <img
            key={image.id}
            src={image.url}
            alt=""
            draggable
            onDragStart={(event) => {
              event.stopPropagation();
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('application/x-canvas-image', JSON.stringify({
                canvasId: canvas.id,
                imageId: image.id,
              }));
            }}
            style={{
              left: `${((image.x - bounds.left) * scale / PREVIEW_CANVAS_WIDTH) * 100}%`,
              top: `${((image.y - bounds.top) * scale / PREVIEW_CANVAS_HEIGHT) * 100}%`,
              width: `${(image.width * scale / PREVIEW_CANVAS_WIDTH) * 100}%`,
              height: `${(image.height * scale / PREVIEW_CANVAS_HEIGHT) * 100}%`,
              transform: `rotate(${image.rotation || 0}deg)`,
            }}
          />
        ))}
      </div>
      <span className="canvas-rail-title">{canvas.name}</span>
      {canvases.length > 1 && (
        <span
          className="canvas-rail-delete"
          onClick={(event) => {
            event.stopPropagation();
            removeCanvas(canvas.id);
          }}
          title="Delete canvas"
        >
          <X size={12} />
        </span>
      )}
    </button>
  );
};

export const CanvasRail: React.FC = () => {
  const {
    canvases,
    canvasRailWidth,
    showCanvasOverview,
    setCanvasRailWidth,
    addCanvas,
    setShowCanvasOverview,
  } = useCanvasStore();

  const startResize = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const handleMove = (moveEvent: MouseEvent) => {
      setCanvasRailWidth(window.innerWidth - moveEvent.clientX - 10);
    };
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  return (
    <>
      <aside className="canvas-rail" style={{ width: canvasRailWidth }}>
        <div className="canvas-rail-resizer" onMouseDown={startResize} title="Resize canvas strip" />
        <div className="canvas-rail-actions">
          <button
            type="button"
            className="canvas-rail-action"
            onClick={addCanvas}
            disabled={canvases.length >= 50}
            title={canvases.length >= 50 ? '50 canvases maximum' : 'Add canvas'}
          >
            <Plus size={21} />
          </button>
          <button
            type="button"
            className={`canvas-rail-action ${showCanvasOverview ? 'active' : ''}`}
            onClick={() => setShowCanvasOverview(!showCanvasOverview)}
            title="Canvas overview"
          >
            <Grid2X2 size={19} />
          </button>
        </div>
        <div className="canvas-rail-scroll">
          {canvases.map((canvas, index) => (
            <CanvasPreview key={canvas.id} canvas={canvas} index={index} />
          ))}
        </div>
      </aside>
      {showCanvasOverview && (
        <div className="canvas-overview-shell" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowCanvasOverview(false);
        }}>
          <div className="canvas-overview-panel glass-panel">
            <div className="canvas-overview-header">
              <strong>Canvases</strong>
              <span>{canvases.length}/50</span>
              <button type="button" onClick={() => setShowCanvasOverview(false)} title="Close overview">
                <X size={18} />
              </button>
            </div>
            <div className="canvas-overview-grid">
              {canvases.map((canvas, index) => (
                <CanvasPreview key={canvas.id} canvas={canvas} index={index} overview />
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
