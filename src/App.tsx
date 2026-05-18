import React from 'react';
import { Toolbar } from './components/Toolbar';
import { CanvasWorkspace } from './components/CanvasWorkspace';
import { CanvasHUD } from './components/CanvasHUD';
import { CanvasRail } from './components/CanvasRail';
import { CropModal } from './components/CropModal';
import { useCanvasStore } from './store/useCanvasStore';
import './index.css';

export default function App() {
  const { activeTool, selectedId, images, updateImage, setActiveTool, canvasRailWidth } = useCanvasStore();
  const selectedImage = images.find(image => image.id === selectedId);
  const selectedCrop = selectedImage?.crop || { left: 0, right: 0, top: 0, bottom: 0 };
  const selectedCropRect = {
    x: selectedCrop.left,
    y: selectedCrop.top,
    w: Math.max(0.03, 1 - selectedCrop.left - selectedCrop.right),
    h: Math.max(0.03, 1 - selectedCrop.top - selectedCrop.bottom),
  };

  return (
    <div className="app-container">
      <div
        className="canvas-area"
        style={{ '--canvas-rail-space': `${canvasRailWidth + 36}px` } as React.CSSProperties}
      >
        <CanvasWorkspace />
        <CanvasHUD />
        <CanvasRail />
        <Toolbar />
        {activeTool === 'crop' && selectedImage && (
          <CropModal
            imageUrl={selectedImage.url}
            initialCrop={selectedCropRect}
            onClose={() => setActiveTool('select')}
            onApply={(crop) => {
              const currentW = selectedCropRect.w;
              const currentH = selectedCropRect.h;
              const fullWidth = selectedImage.width / currentW;
              const fullHeight = selectedImage.height / currentH;
              const fullX = selectedImage.x - fullWidth * selectedCropRect.x;
              const fullY = selectedImage.y - fullHeight * selectedCropRect.y;
              updateImage(selectedImage.id, {
                x: fullX + fullWidth * crop.x,
                y: fullY + fullHeight * crop.y,
                width: Math.max(5, fullWidth * crop.w),
                height: Math.max(5, fullHeight * crop.h),
                crop: {
                  left: crop.x,
                  top: crop.y,
                  right: Math.max(0, 1 - crop.x - crop.w),
                  bottom: Math.max(0, 1 - crop.y - crop.h),
                },
              });
              setActiveTool('select');
            }}
          />
        )}
      </div>
    </div>
  );
}
