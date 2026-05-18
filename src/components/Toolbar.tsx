import React, { useRef } from 'react';
import { Move, Wand2, Sun, Settings2, Download, Image as ImageIcon, Loader2, Aperture, Waves, Scissors, Sparkles, Lightbulb, Wrench, Camera, Expand, Combine } from 'lucide-react';
import { useCanvasStore } from '../store/useCanvasStore';
import { removeBackground } from '../services/aiBackgroundRemoval';
import { loadImageElement, saveImageFileToServer } from '../services/fileUpload';
import { cleanGeneratedLayerState } from '../services/layerState';

export const Toolbar: React.FC = () => {
  const {
    activeTool,
    setActiveTool,
    setMagicGrabMode,
    addImage,
    addUploadedAsset,
    images,
    selectedId,
    updateImage,
    setIsProcessing,
    processingTool,
    setProcessingTool,
    setShowLightGizmo,
    lights,
    addLight,
    selectLight,
    updateLight,
  } = useCanvasStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedImage = images.find(img => img.id === selectedId);
  const selectedLightTargetId = selectedImage?.groupId || selectedImage?.id;
  const selectedGroupSize = selectedImage?.groupId
    ? images.filter(img => img.groupId === selectedImage.groupId).length
    : 0;
  const selectedIsGroup = selectedGroupSize > 1;
  const canUseSingleLayerTools = Boolean(selectedId && !selectedIsGroup);
  const makeDefaultCameraGuide = () => selectedImage ? ({
    cameraX: selectedImage.width * 0.18,
    cameraY: selectedImage.height * 0.18,
    targetX: selectedImage.width * 0.58,
    targetY: selectedImage.height * 0.52,
    angle: 0,
    zoom: 0,
    height: 'eye' as const,
  }) : null;

  const ensureSelectedImageLight = () => {
    if (!selectedLightTargetId) return;
    const existingLight = lights.find(light => light.targetId === selectedLightTargetId);
    if (existingLight) {
      selectLight(existingLight.id);
      if (existingLight.intensity <= 0) updateLight(existingLight.id, { intensity: 0.35 });
      return;
    }
    addLight(selectedLightTargetId);
  };

  const addFileToCanvas = async (file: File, index = 0) => {
    if (!file.type.startsWith('image/')) return;
    try {
      const url = await saveImageFileToServer(file);
      const imgObj = await loadImageElement(url);
      const fitScale = Math.min(1, 520 / Math.max(imgObj.width, imgObj.height));
      addUploadedAsset({
        id: `upload_${Date.now()}_${index}`,
        name: file.name,
        url,
        width: imgObj.width,
        height: imgObj.height,
        createdAt: Date.now(),
      });
      addImage({
        id: `img_${Date.now()}_${index}`,
        name: file.name,
        url,
        originalUrl: url,
        x: 1280 / 2 - (imgObj.width * fitScale) / 2 + index * 32,
        y: 720 / 2 - (imgObj.height * fitScale) / 2 + index * 32,
        width: imgObj.width * fitScale,
        height: imgObj.height * fitScale,
        rotation: 0,
        isBackground: false,
        filters: {},
        eraserLines: []
      });
    } catch (error) {
      console.error(error);
      alert(`Could not add ${file.name}: ${error instanceof Error ? error.message : 'upload failed'}`);
    }
  };

  const handleAddImageFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    files.forEach((file, index) => void addFileToCanvas(file, index));
    event.target.value = '';
  };

  const handleRemoveBackground = async () => {
    if (!selectedId) return;
    const selectedImage = images.find(img => img.id === selectedId);
    if (!selectedImage) return;

    try {
      setIsProcessing(true);
      setProcessingTool('background');
      const newUrl = await removeBackground(selectedImage.url);
      updateImage(selectedId, {
        ...cleanGeneratedLayerState(),
        originalUrl: selectedImage.originalUrl || selectedImage.url,
        url: newUrl,
      });
    } catch (error) {
      console.error("Failed to remove background", error);
      alert(`Failed to remove background. Ensure WebGPU/WASM is supported and model downloads aren't blocked by CORS.\n\nError: ${error}`);
    } finally {
      setIsProcessing(false);
      setProcessingTool(null);
    }
  };

  return (
    <div className="toolbar glass-panel">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={handleAddImageFiles}
      />
      <button 
        className={`glass-button ${activeTool === 'select' ? 'active' : ''}`} 
        onClick={() => setActiveTool('select')} 
        title="Move & Transform"
      >
        <Move size={18} />
      </button>
      <div style={{ width: '1px', background: 'rgba(255,255,255,0.1)', margin: '0 4px' }}></div>
      <button className="glass-button" onClick={() => fileInputRef.current?.click()} title="Add Image">
        <ImageIcon size={18} />
      </button>
      <button 
        className={`glass-button ${activeTool === 'instruments' || activeTool === 'crop' || activeTool === 'erase' || activeTool === 'restore' ? 'active' : ''}`} 
        onClick={() => setActiveTool(activeTool === 'instruments' ? 'select' : 'instruments')} 
        title="Image instruments"
      >
        <Wrench size={18} />
      </button>
      <button 
        className="glass-button" 
        style={{ color: canUseSingleLayerTools ? '#ffb0b0' : 'rgba(255,255,255,0.2)', cursor: canUseSingleLayerTools ? 'pointer' : 'not-allowed' }} 
        title={selectedIsGroup ? 'Ungroup before removing a background' : 'Remove Background (AI)'}
        onClick={handleRemoveBackground}
        disabled={!canUseSingleLayerTools || processingTool === 'background'}
      >
        {processingTool === 'background' ? <Loader2 className="hud-spin" size={18} /> : (
          <span className="compound-tool-icon bg-cut-icon">
            <Scissors size={17} />
            <Sparkles size={9} />
          </span>
        )}
      </button>
      <button 
        className={`glass-button ${activeTool === 'magic-grab' ? 'active' : ''}`}
        style={{ color: canUseSingleLayerTools ? '#d9a0ff' : 'rgba(255,255,255,0.2)', cursor: canUseSingleLayerTools ? 'pointer' : 'not-allowed' }} 
        title={selectedIsGroup ? 'Ungroup before Magic Grab' : 'Magic Grab (Detach Subject)'}
        onClick={() => {
          setMagicGrabMode('auto');
          setActiveTool('magic-grab');
        }}
        disabled={!canUseSingleLayerTools || processingTool === 'magic-grab'}
      >
        {processingTool === 'magic-grab' ? <Loader2 className="hud-spin hud-spin-violet" size={18} /> : (
          <span className="compound-tool-icon magic-grab-icon">
            <Wand2 size={18} />
            <Sparkles size={8} />
          </span>
        )}
      </button>
      <button
        className={`glass-button ${activeTool === 'inpaint' ? 'active' : ''}`}
        style={{ color: canUseSingleLayerTools ? '#9fe7ff' : 'rgba(255,255,255,0.2)', cursor: canUseSingleLayerTools ? 'pointer' : 'not-allowed' }}
        title={selectedIsGroup ? 'Ungroup before Inpaint' : 'Inpaint / swap marked area'}
        onClick={() => {
          if (activeTool === 'inpaint') {
            setActiveTool('select');
            return;
          }
          setMagicGrabMode('auto');
          setActiveTool('inpaint');
        }}
        disabled={!canUseSingleLayerTools}
      >
        <Sparkles size={18} />
      </button>
      <button
        className={`glass-button ${activeTool === 'camera' ? 'active' : ''}`}
        style={{ color: canUseSingleLayerTools ? '#f8d978' : 'rgba(255,255,255,0.2)', cursor: canUseSingleLayerTools ? 'pointer' : 'not-allowed' }}
        title={selectedIsGroup ? 'Ungroup before camera reposition' : 'Camera / character positioning'}
        onClick={() => {
          if (activeTool === 'camera') {
            setActiveTool('select');
            return;
          }
          const guide = makeDefaultCameraGuide();
          if (selectedImage && guide && !selectedImage.cameraGuide) {
            updateImage(selectedImage.id, { cameraGuide: guide });
          }
          setShowLightGizmo(false);
          setActiveTool('camera');
        }}
        disabled={!canUseSingleLayerTools}
      >
        <Camera size={18} />
      </button>
      <button
        className="glass-button"
        style={{ color: selectedId ? '#d8d8ff' : 'rgba(255,255,255,0.2)', cursor: selectedId ? 'pointer' : 'not-allowed' }}
        title="Extend image (coming through the same prompt panel)"
        disabled={!selectedId}
      >
        <Expand size={18} />
      </button>
      <button
        className="glass-button"
        style={{ color: selectedId ? '#f8d978' : 'rgba(255,255,255,0.2)', cursor: selectedId ? 'pointer' : 'not-allowed' }}
        title="Stitch collage into one clean AI image"
        disabled={!selectedId || processingTool === 'stitched'}
        onClick={() => window.dispatchEvent(new Event('aisha-stitch-collage'))}
      >
        {processingTool === 'stitched' ? <Loader2 className="hud-spin" size={18} /> : <span className="compound-tool-icon">
          <Combine size={17} />
          <Sparkles size={8} />
        </span>}
      </button>
      <div style={{ width: '1px', background: 'rgba(255,255,255,0.1)', margin: '0 4px' }}></div>
      <button
        className={`glass-button ${activeTool === 'shadow' ? 'active' : ''}`}
        style={{ color: selectedId ? '#d8d8ff' : 'rgba(255,255,255,0.2)', cursor: selectedId ? 'pointer' : 'not-allowed' }}
        title="Drop Shadow Controls"
        disabled={!selectedId}
        onClick={() => {
          if (!selectedId) return;
          updateImage(selectedId, { castShadow: true });
          setShowLightGizmo(false);
          setActiveTool(activeTool === 'shadow' ? 'select' : 'shadow');
        }}
      >
        <Sun size={18} />
      </button>
      <button 
        className={`glass-button ${activeTool === 'light' ? 'active' : ''}`} 
        title="Light Source"
        disabled={!selectedId}
        style={{ color: selectedId ? '#f8d978' : 'rgba(255,255,255,0.2)', cursor: selectedId ? 'pointer' : 'not-allowed' }}
        onClick={() => {
          if (!selectedId) return;
          const activating = activeTool !== 'light';
          if (activating) ensureSelectedImageLight();
          setActiveTool(activating ? 'light' : 'select');
          setShowLightGizmo(activating ? true : false);
        }}
      >
        <Lightbulb size={18} />
      </button>
      <button
        className={`glass-button ${activeTool === 'reflection' ? 'active' : ''}`}
        style={{ color: selectedId ? '#d8d8ff' : 'rgba(255,255,255,0.2)', cursor: selectedId ? 'pointer' : 'not-allowed' }}
        title="Floor Reflection"
        disabled={!selectedId}
        onClick={() => {
          if (!selectedId) return;
          updateImage(selectedId, { hasReflection: true });
          setShowLightGizmo(false);
          setActiveTool(activeTool === 'reflection' ? 'select' : 'reflection');
        }}
      >
        <Waves size={18} />
      </button>
      <button
        className={`glass-button ${activeTool === 'focus' ? 'active' : ''}`}
        style={{ color: selectedId && !selectedIsGroup ? '#d8d8ff' : 'rgba(255,255,255,0.2)', cursor: selectedId && !selectedIsGroup ? 'pointer' : 'not-allowed' }}
        title={selectedIsGroup ? 'Ungroup before Focus Blur' : 'Focus Blur'}
        disabled={!selectedId || selectedIsGroup}
        onClick={() => setActiveTool(activeTool === 'focus' ? 'select' : 'focus')}
      >
        <Aperture size={18} />
      </button>
      <button className="glass-button" title="Adjust Image" onClick={() => window.dispatchEvent(new Event('aisha-open-adjust-panel'))}>
        <Settings2 size={18} />
      </button>
      <div style={{ width: '1px', background: 'rgba(255,255,255,0.1)', margin: '0 4px' }}></div>
      <button className="glass-button" title="Export PNG" onClick={() => window.dispatchEvent(new Event('aisha-export-canvas'))}>
        <Download size={18} />
      </button>
    </div>
  );
};
