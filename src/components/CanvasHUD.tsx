import React, { useEffect, useState } from 'react';
import {
  Check,
  CircleDot,
  Combine,
  Copy,
  Camera,
  Crop,
  FlipHorizontal,
  FlipVertical,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Trash2,
  Ungroup,
  Wand2,
  Loader2,
  NotebookPen,
  Paperclip,
  Plus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  SunMedium,
  Aperture,
  Mic,
  Wrench,
  X,
} from 'lucide-react';
import { CanvasAsset, CanvasImage, ResultCategory, useCanvasStore } from '../store/useCanvasStore';
import { createMarkedGuideFromSelection, magicGrabFromSelection } from '../services/magicGrab';
import { createForegroundMask } from '../services/aiBackgroundRemoval';
import { requestAiBackgroundHeal } from '../services/aiHeal';
import {
  boundsIntersect,
  buildCameraPrompt,
  buildInpaintPrompt,
  buildStitchPrompt,
  createCameraGuideImage,
  createCameraSourceImage,
  createStitchReferenceImage,
  readReferenceFiles,
  requestAiEditImage,
  requestCameraAgentPlan,
  unionBounds,
} from '../services/aiEdit';
import { cleanGeneratedLayerState } from '../services/layerState';

type Panel = 'background' | 'generator' | 'layers' | 'adjust' | 'uploads' | 'results' | null;

type SliderControl = {
  key: string;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
  track?: string;
};

export const CanvasHUD: React.FC = () => {
  const {
    images,
    uploadedAssets,
    resultAssets,
    selectedId,
    selectedIds,
    setSelectedId,
    toggleLayerSelection,
    groupSelectedImages,
    ungroupSelectedImages,
    removeImage,
    updateImage,
    addImage,
    removeUploadedAsset,
    removeResultAsset,
    duplicateImage,
    moveImageLayer,
    activeTool,
    magicGrabMode,
    setActiveTool,
    setMagicGrabMode,
    setIsProcessing,
    setProcessingTool,
    eraserSize,
    eraserHardness,
    setEraserSize,
    setEraserHardness,
    backgroundColor,
    backgroundTransparent,
    setBackgroundColor,
    setBackgroundTransparent,
    lights,
    selectedLightId,
    selectLight,
    addLight,
    updateLight,
    removeLight,
    resetLights,
  } = useCanvasStore();
  const [panel, setPanel] = useState<Panel>(null);
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('nano-banana-pro-2k');
  const [isWorking, setIsWorking] = useState(false);
  const [resultTab, setResultTab] = useState<ResultCategory>('healed');
  const selectedImage = images.find(image => image.id === selectedId);
  const selectedImageGroupSize = selectedImage?.groupId
    ? images.filter(image => image.groupId === selectedImage.groupId).length
    : 0;
  const selectedIsGroup = selectedImageGroupSize > 1;
  const selectedLightTargetId = selectedImage?.groupId || selectedImage?.id;
  const targetLights = selectedLightTargetId
    ? lights.filter(light => light.targetId === selectedLightTargetId)
    : lights;
  const selectedLight = targetLights.find(light => light.id === selectedLightId) || targetLights[0] || lights.find(light => light.id === selectedLightId) || lights[0];
  const defaultShadow = { distance: 38, angle: 90, blur: 28, opacity: 0.45, skewX: 0, scaleY: 1 };

  const togglePanel = (next: Panel) => setPanel(panel === next ? null : next);

  useEffect(() => {
    const openAdjust = () => setPanel(current => current === 'adjust' ? null : 'adjust');
    window.addEventListener('aisha-open-adjust-panel', openAdjust);
    return () => window.removeEventListener('aisha-open-adjust-panel', openAdjust);
  }, []);

  useEffect(() => {
    if (!panel) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.hud-popover, .hud-generator, .hud-quick-actions, .toolbar')) return;
      setPanel(null);
    };
    window.addEventListener('pointerdown', closeOnOutsideClick);
    return () => window.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [panel]);

  const setSelectedFilter = (key: string, value: any) => {
    if (!selectedImage) return;
    updateImage(selectedImage.id, { filters: { ...(selectedImage.filters || {}), [key]: value } });
  };
  const getSelectedFilter = (key: string, fallback = 0) => {
    if (!selectedImage) return fallback;
    const value = selectedImage.filters?.[key];
    return typeof value === 'number' ? value : fallback;
  };
  const renderAdjustSlider = (control: SliderControl) => {
    const min = control.min ?? -100;
    const max = control.max ?? 100;
    const step = control.step ?? 1;
    const value = getSelectedFilter(control.key, control.defaultValue ?? 0);
    return (
      <label key={control.key} className="hud-adjust-slider">
        <span>{control.label}</span>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          style={control.track ? { background: control.track } : undefined}
          onChange={(event) => setSelectedFilter(control.key, Number(event.target.value))}
        />
        <output>{Math.round(value)}</output>
      </label>
    );
  };

  const resultTabMeta: Record<ResultCategory, { label: string; color: string; icon: React.ReactNode }> = {
    healed: { label: 'Healed', color: '#d9a0ff', icon: <Wand2 size={14} /> },
    inpainted: { label: 'Inpaint', color: '#7dd3fc', icon: <Sparkles size={14} /> },
    extended: { label: 'Extend', color: '#f59e0b', icon: <Plus size={14} /> },
    camera: { label: 'Camera', color: '#ec4899', icon: <Camera size={14} /> },
    stitched: { label: 'Stitched', color: '#34d399', icon: <Combine size={14} /> },
  };

  const addAssetToCanvas = (asset: CanvasAsset) => {
    const fitScale = Math.min(1, 520 / Math.max(asset.width, asset.height));
    addImage({
      ...cleanGeneratedLayerState(),
      id: `img_${Date.now()}_${asset.category || 'asset'}`,
      name: asset.name,
      url: asset.url,
      originalUrl: asset.url,
      x: 1280 / 2 - (asset.width * fitScale) / 2,
      y: 720 / 2 - (asset.height * fitScale) / 2,
      width: asset.width * fitScale,
      height: asset.height * fitScale,
      rotation: 0,
      isBackground: false,
      filters: {},
      eraserLines: [],
    });
    setActiveTool('select');
  };

  const createPendingResultLayer = (
    sourceImage: CanvasImage,
    url: string,
    category: ResultCategory,
    name = `${resultTabMeta[category].label} result`,
  ) => {
    addImage({
      ...cleanGeneratedLayerState(),
      id: `img_${Date.now()}_${category}`,
      name,
      url,
      originalUrl: url,
      x: sourceImage.x,
      y: sourceImage.y,
      width: sourceImage.width,
      height: sourceImage.height,
      rotation: sourceImage.rotation,
      isBackground: false,
      filters: {},
      eraserLines: [],
      pendingResult: { sourceId: sourceImage.id, category },
    });
    updateImage(sourceImage.id, {
      isHealing: false,
      isSwapping: false,
      processingMode: null,
      editError: undefined,
    });
    setActiveTool('select');
  };

  const createMagicGrabLayer = async () => {
    if (!selectedId || !selectedImage?.magicMask?.length || isWorking) return;
    const sourceId = selectedId;
    const sourceImage = selectedImage;
    const selectionLines = selectedImage.magicMask.map(line => ({
      ...line,
      points: [...line.points],
    }));
    setIsWorking(true);
    setIsProcessing(true);
    setProcessingTool('magic-grab');
    setActiveTool('select');
    updateImage(sourceId, {
      isHealing: true,
      processingMode: 'healed',
      magicMask: [],
      magicMaskPreviewUrl: undefined,
      magicMaskPreviewStatus: 'idle',
      healingError: undefined,
    });
    try {
      const result = await magicGrabFromSelection(sourceImage, selectionLines);
      const scaleX = sourceImage.width / result.sourceWidth;
      const scaleY = sourceImage.height / result.sourceHeight;
      updateImage(sourceId, {
        isHealing: true,
        processingMode: 'healed',
        healingGuideUrl: result.healGuideUrl,
        healingError: undefined,
      });
      addImage({
        id: `img_${Date.now()}_grabbed`,
        name: `${sourceImage.name || 'Layer'} grab`,
        url: result.cutoutUrl,
        x: sourceImage.x + result.bbox.x * scaleX + 36,
        y: sourceImage.y + result.bbox.y * scaleY + 24,
        width: result.bbox.width * scaleX,
        height: result.bbox.height * scaleY,
        rotation: sourceImage.rotation,
        isBackground: false,
        filters: { ...sourceImage.filters },
        eraserLines: [],
        magicMask: [],
        magicMaskPreviewUrl: undefined,
        magicMaskPreviewStatus: 'idle',
      });
      requestAiBackgroundHeal(result.healGuideUrl)
        .then((healedUrl) => {
          const currentSource = useCanvasStore.getState().images.find(image => image.id === sourceId) || sourceImage;
          createPendingResultLayer(currentSource, healedUrl, 'healed', `${sourceImage.name || 'Layer'} healed`);
        })
        .catch((healError) => {
          console.warn('AI background heal failed; keeping local temporary heal.', healError);
          updateImage(sourceId, {
            isHealing: false,
            processingMode: null,
            healingError: healError instanceof Error ? healError.message : 'AI heal failed',
          });
        });
    } catch (error) {
      console.error(error);
      updateImage(sourceId, {
        isHealing: false,
        processingMode: null,
        magicMask: selectionLines,
        magicMaskPreviewUrl: undefined,
        magicMaskPreviewStatus: 'idle',
        healingError: error instanceof Error ? error.message : 'Magic Grab failed',
      });
      alert('Magic Grab failed. Try brushing/clicking more inside the object.');
    } finally {
      setIsWorking(false);
      setIsProcessing(false);
      setProcessingTool(null);
    }
  };

  const addEditReferences = async (kind: 'inpaint' | 'camera', files: FileList | null) => {
    if (!selectedImage || !files?.length) return;
    const max = kind === 'inpaint' ? 3 : 6;
    const nextRefs = await readReferenceFiles(files, max);
    const current = kind === 'inpaint' ? (selectedImage.inpaintRefs || []) : (selectedImage.cameraRefs || []);
    const updates = kind === 'inpaint'
      ? { inpaintRefs: [...current, ...nextRefs].slice(0, max) }
      : { cameraRefs: [...current, ...nextRefs].slice(0, max) };
    updateImage(selectedImage.id, updates);
  };

  const acceptPendingEdit = () => {
    if (!selectedImage?.pendingPreview) return;
    updateImage(selectedImage.id, {
      ...cleanGeneratedLayerState(),
      originalUrl: selectedImage.originalUrl || selectedImage.url,
      url: selectedImage.pendingPreview.url,
    });
    setActiveTool('select');
  };

  const rejectPendingEdit = () => {
    if (!selectedImage?.pendingPreview) return;
    updateImage(selectedImage.id, {
      pendingPreview: undefined,
      isSwapping: false,
      editError: undefined,
    });
  };

  const runInpaintSwap = async () => {
    if (!selectedImage || !selectedImage.inpaintMask?.length || isWorking) return;
    const sourceImage = selectedImage;
    const selectionLines = [...(sourceImage.inpaintMask || [])];
    setIsWorking(true);
    setIsProcessing(true);
    setProcessingTool('inpainted');
    updateImage(sourceImage.id, { isSwapping: true, processingMode: 'inpainted', editError: undefined, pendingPreview: undefined });
    try {
      const guide = await createMarkedGuideFromSelection(sourceImage, selectionLines);
      const editPrompt = buildInpaintPrompt(sourceImage.inpaintPrompt || '', sourceImage.inpaintRefs || []);
      const url = await requestAiEditImage({
        guideImageUrl: guide.guideUrl,
        prompt: editPrompt,
        references: sourceImage.inpaintRefs || [],
      });
      const currentSource = useCanvasStore.getState().images.find(image => image.id === sourceImage.id) || sourceImage;
      createPendingResultLayer(currentSource, url, 'inpainted', `${sourceImage.name || 'Layer'} inpainted`);
    } catch (error) {
      console.error(error);
      updateImage(sourceImage.id, {
        isSwapping: false,
        processingMode: null,
        editError: error instanceof Error ? error.message : 'Inpaint failed',
      });
      alert('Inpaint failed. The mask and prompt are still here so you can adjust and retry.');
    } finally {
      setIsWorking(false);
      setIsProcessing(false);
      setProcessingTool(null);
    }
  };

  const makeDefaultCameraGuide = () => {
    if (!selectedImage) return null;
    return {
      cameraX: selectedImage.width * 0.18,
      cameraY: selectedImage.height * 0.18,
      targetX: selectedImage.width * 0.58,
      targetY: selectedImage.height * 0.52,
      angle: 0,
      zoom: 0,
      height: 'eye' as const,
    };
  };

  const ensureCameraGuide = () => {
    if (!selectedImage) return null;
    if (selectedImage.cameraGuide) return selectedImage.cameraGuide;
    const guide = makeDefaultCameraGuide();
    if (!guide) return null;
    updateImage(selectedImage.id, { cameraGuide: guide });
    return guide;
  };

  const runCameraEdit = async () => {
    if (!selectedImage || isWorking) return;
    const sourceImage = selectedImage;
    const guide = ensureCameraGuide();
    if (!guide) return;
    setIsWorking(true);
    setIsProcessing(true);
    setProcessingTool('camera');
    updateImage(sourceImage.id, { isSwapping: true, processingMode: 'camera', editError: undefined, pendingPreview: undefined });
    try {
      const guideImageUrl = await createCameraGuideImage(sourceImage, guide);
      const basePrompt = buildCameraPrompt(sourceImage.cameraPrompt || '', guide, sourceImage.cameraRefs || [], sourceImage);
      const useAiAssist = sourceImage.cameraAssistMode === 'ai';
      const cameraAgentAnalysis = useAiAssist
        ? await requestCameraAgentPlan({
            sourceImageUrl: await createCameraSourceImage(sourceImage),
            guideImageUrl,
            basePrompt,
            userPrompt: sourceImage.cameraPrompt || '',
            references: sourceImage.cameraRefs || [],
          })
        : '';
      const editPrompt = buildCameraPrompt(sourceImage.cameraPrompt || '', guide, sourceImage.cameraRefs || [], sourceImage, cameraAgentAnalysis);
      const url = await requestAiEditImage({
        guideImageUrl,
        prompt: editPrompt,
        references: sourceImage.cameraRefs || [],
      });
      const currentSource = useCanvasStore.getState().images.find(image => image.id === sourceImage.id) || sourceImage;
      createPendingResultLayer(currentSource, url, 'camera', `${sourceImage.name || 'Layer'} camera`);
    } catch (error) {
      console.error(error);
      const message = error instanceof Error ? error.message : 'Camera edit failed';
      updateImage(sourceImage.id, {
        isSwapping: false,
        processingMode: null,
        editError: message,
      });
      alert(`Camera edit failed: ${message}`);
    } finally {
      setIsWorking(false);
      setIsProcessing(false);
      setProcessingTool(null);
    }
  };

  const getStitchItems = () => {
    if (!selectedImage) return [];
    if (selectedIsGroup && selectedImage.groupId) {
      return images.filter(image => image.groupId === selectedImage.groupId);
    }
    const targetBounds = {
      x: selectedImage.x,
      y: selectedImage.y,
      width: selectedImage.width,
      height: selectedImage.height,
    };
    const targetArea = Math.max(1, selectedImage.width * selectedImage.height);
    return images.filter(image => {
      if (image.id === selectedImage.id) return true;
      const candidateBounds = { x: image.x, y: image.y, width: image.width, height: image.height };
      const candidateArea = Math.max(1, image.width * image.height);
      return boundsIntersect(targetBounds, candidateBounds) && candidateArea <= targetArea * 1.18;
    });
  };

  const runStitchComposite = async () => {
    if (!selectedImage || isWorking) return;
    const stitchItems = getStitchItems();
    if (!stitchItems.length) return;
    const bounds = selectedIsGroup ? unionBounds(stitchItems) : {
      x: selectedImage.x,
      y: selectedImage.y,
      width: selectedImage.width,
      height: selectedImage.height,
    };
    setIsWorking(true);
    setIsProcessing(true);
    setProcessingTool('stitched');
    updateImage(selectedImage.id, { isSwapping: true, processingMode: 'stitched', editError: undefined });
    try {
      const guideImageUrl = await createStitchReferenceImage(stitchItems, bounds);
      const url = await requestAiEditImage({
        guideImageUrl,
        prompt: buildStitchPrompt(prompt),
      });
      createPendingResultLayer(
        { ...selectedImage, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, rotation: 0 },
        url,
        'stitched',
        'Stitched final',
      );
    } catch (error) {
      console.error(error);
      updateImage(selectedImage.id, { isSwapping: false, processingMode: null });
      alert(`Stitch failed: ${error instanceof Error ? error.message : 'Could not create stitched image'}`);
    } finally {
      setIsWorking(false);
      setIsProcessing(false);
      setProcessingTool(null);
    }
  };

  useEffect(() => {
    const stitch = () => {
      void runStitchComposite();
    };
    window.addEventListener('aisha-stitch-collage', stitch);
    return () => window.removeEventListener('aisha-stitch-collage', stitch);
  }, [images, selectedImage, selectedIsGroup, prompt, isWorking]);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setIsWorking(true);
    try {
      const response = await fetch('http://localhost:3005/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, models: [model] }),
      });
      const data = await response.json();
      if (data.ok && data.results.length > 0) {
        const generatedUrl = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1000&auto=format&fit=crop';
        const imgObj = new window.Image();
        imgObj.crossOrigin = 'Anonymous';
        imgObj.src = generatedUrl;
        imgObj.onload = () => {
          addImage({
            id: `img_${Date.now()}`,
            name: `Generated ${model}`,
            url: imgObj.src,
            x: 1280 / 2 - imgObj.width / 4,
            y: 720 / 2 - imgObj.height / 4,
            width: imgObj.width / 2,
            height: imgObj.height / 2,
            rotation: 0,
            isBackground: false,
            filters: {},
            eraserLines: [],
          });
        };
      }
    } catch (error) {
      console.error(error);
      alert('Failed to connect to backend generation server.');
    } finally {
      setIsWorking(false);
    }
  };

  const renderBackgroundPanel = () => (
    <div className="hud-popover hud-popover-left">
      <div className="hud-popover-header">
        <span>Canvas</span>
        <button className="hud-icon-button" onClick={() => setPanel(null)} title="Close"><X size={14} /></button>
      </div>
      <div className="hud-swatches">
        {['#ffffff', '#0b1020', '#111827', '#f8d978', '#7dd3fc', '#f472b6', '#34d399'].map(color => (
          <button
            key={color}
            type="button"
            title={color}
            onClick={() => setBackgroundColor(color)}
            className="hud-swatch"
            style={{
              background: color,
              borderColor: !backgroundTransparent && backgroundColor === color ? '#fff' : 'rgba(255,255,255,0.24)',
            }}
          />
        ))}
        <label className="hud-color-wheel" title="Color wheel">
          <span style={{ background: backgroundColor }} />
          <input type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} />
        </label>
      </div>
      <label className="hud-check">
        <input type="checkbox" checked={backgroundTransparent} onChange={(event) => setBackgroundTransparent(event.target.checked)} />
        Transparent
      </label>
    </div>
  );

  const renderGeneratorPanel = () => (
    <div className="hud-generator glass-panel">
      <div className="hud-popover-header">
        <span>Iteration Prompt</span>
        <button className="hud-icon-button" onClick={() => setPanel(null)} title="Close"><X size={14} /></button>
      </div>
      <textarea
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        placeholder="Leave an iteration note..."
      />
      <div className="hud-generator-row">
        <select value={model} onChange={(event) => setModel(event.target.value)}>
          <option value="nano-banana-pro-2k">Nano Banana Pro 2K</option>
          <option value="gpt2-2k-medium">GPT2 2K Medium</option>
          <option value="nano-banana-2">Nano Banana 2</option>
        </select>
        <div className="hud-generator-tools">
          <button className="glass-button" type="button" title="Attach references"><Paperclip size={17} /></button>
          <button className="glass-button" type="button" title="AI enhance prompt"><Sparkles size={17} /></button>
          <button className="glass-button" type="button" title="Prompt store"><NotebookPen size={17} /></button>
          <button className="glass-button" type="button" title="Dictate"><Mic size={17} /></button>
          <button className="glass-button" type="button" title="Generation settings"><Settings size={17} /></button>
        </div>
        <button className="hud-generator-ok" disabled={!prompt.trim() || isWorking} onClick={handleGenerate} title="Generate">
          {isWorking ? <Loader2 size={18} /> : <Check size={20} />}
        </button>
      </div>
    </div>
  );

  const renderLayersPanel = () => (
    <div className="hud-popover hud-layers-panel">
      <div className="hud-popover-header">
        <span>Layers</span>
        <button className="hud-icon-button" onClick={() => setPanel(null)} title="Close"><X size={14} /></button>
      </div>
      <div className="hud-layer-list">
        <div className="hud-layer-actions">
          <button type="button" className="glass-button" disabled={selectedIds.length < 2} onClick={groupSelectedImages} title="Group selected layers">
            <Combine size={15} />
          </button>
          <button type="button" className="glass-button" disabled={!selectedImage?.groupId && selectedIds.length === 0} onClick={ungroupSelectedImages} title="Ungroup selected layers">
            <Ungroup size={15} />
          </button>
        </div>
        {images.map((img, idx) => (
          <div
            key={img.id}
            draggable
            onDragStart={(event) => event.dataTransfer.setData('text/plain', img.id)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const draggedId = event.dataTransfer.getData('text/plain');
              if (draggedId && draggedId !== img.id) moveImageLayer(draggedId, idx);
            }}
            onClick={() => setSelectedId(img.id)}
            className={`hud-layer-item ${selectedId === img.id ? 'selected' : ''} ${img.groupId ? 'grouped' : ''}`}
          >
            <input
              type="checkbox"
              checked={selectedIds.includes(img.id)}
              onChange={(event) => {
                event.stopPropagation();
                toggleLayerSelection(img.id);
              }}
              onClick={(event) => event.stopPropagation()}
              title="Select for grouping"
            />
            <GripVertical size={14} />
            <span className="hud-layer-group-badge">{img.groupId ? 'GRP' : ''}</span>
            <input
              className="hud-layer-name"
              value={img.name || `Layer ${idx + 1}`}
              aria-label="Layer name"
              onChange={(event) => updateImage(img.id, { name: event.target.value })}
              onClick={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
            />
            <button onClick={(event) => { event.stopPropagation(); duplicateImage(img.id); }} title="Duplicate"><Copy size={14} /></button>
            <button onClick={(event) => { event.stopPropagation(); removeImage(img.id); }} title="Delete"><Trash2 size={14} /></button>
          </div>
        ))}
        {images.length === 0 && <div className="hud-muted">No layers yet</div>}
      </div>
    </div>
  );

  const renderUploadsPanel = () => (
    <div className="hud-popover hud-popover-left hud-asset-panel">
      <div className="hud-popover-header">
        <span>Uploaded</span>
        <button className="hud-icon-button" onClick={() => setPanel(null)} title="Close"><X size={14} /></button>
      </div>
      <div className="hud-asset-grid">
        {uploadedAssets.map(asset => (
          <button
            key={asset.id}
            className="hud-asset-card"
            type="button"
            title={asset.name}
            onClick={() => addAssetToCanvas(asset)}
          >
            <img src={asset.url} alt="" />
            <span>{asset.name}</span>
            <button
              className="hud-asset-remove"
              type="button"
              title="Remove from this library"
              onClick={(event) => {
                event.stopPropagation();
                removeUploadedAsset(asset.id);
              }}
            >
              <X size={11} />
            </button>
          </button>
        ))}
        {uploadedAssets.length === 0 && <div className="hud-muted">Uploaded images will appear here.</div>}
      </div>
    </div>
  );

  const renderResultsPanel = () => {
    const visibleAssets = resultAssets.filter(asset => asset.category === resultTab);
    return (
      <div className="hud-popover hud-popover-left hud-asset-panel hud-results-panel">
        <div className="hud-popover-header">
          <span>PixVerse Results</span>
          <button className="hud-icon-button" onClick={() => setPanel(null)} title="Close"><X size={14} /></button>
        </div>
        <div className="hud-result-tabs">
          {(Object.keys(resultTabMeta) as ResultCategory[]).map(category => (
            <button
              key={category}
              type="button"
              className={resultTab === category ? 'active' : ''}
              style={{ '--tab-accent': resultTabMeta[category].color } as React.CSSProperties}
              title={resultTabMeta[category].label}
              onClick={() => setResultTab(category)}
            >
              {resultTabMeta[category].icon}
              <span>{resultTabMeta[category].label}</span>
            </button>
          ))}
        </div>
        <div className="hud-asset-grid">
          {visibleAssets.map(asset => (
            <button
              key={asset.id}
              className="hud-asset-card"
              type="button"
              title={asset.name}
              onClick={() => addAssetToCanvas(asset)}
            >
              <img src={asset.url} alt="" />
              <span>{asset.name}</span>
              <button
                className="hud-asset-remove"
                type="button"
                title="Remove from this result library"
                onClick={(event) => {
                  event.stopPropagation();
                  removeResultAsset(asset.id);
                }}
              >
                <X size={11} />
              </button>
            </button>
          ))}
          {visibleAssets.length === 0 && <div className="hud-muted">Accepted {resultTabMeta[resultTab].label.toLowerCase()} images will appear here.</div>}
        </div>
      </div>
    );
  };

  const renderAdjustPanel = () => {
    const lightControls: SliderControl[] = [
      { key: 'temperature', label: 'Temperature', track: 'linear-gradient(90deg, #8fb7ff, #f4f4f4, #f7b45d)' },
      { key: 'tint', label: 'Tint', track: 'linear-gradient(90deg, #8dd672, #f4f4f4, #bb80d7)' },
      { key: 'brightness', label: 'Brightness' },
      { key: 'contrast', label: 'Contrast' },
      { key: 'highlights', label: 'Highlights' },
      { key: 'shadows', label: 'Shadows' },
      { key: 'whites', label: 'Whites' },
      { key: 'blacks', label: 'Blacks' },
      { key: 'blackPoint', label: 'Black point', min: 0, max: 100 },
    ];
    const colorControls: SliderControl[] = [
      { key: 'vibrance', label: 'Vibrance' },
      { key: 'saturation', label: 'Saturation' },
      { key: 'tintStrength', label: 'Color tint', min: 0, max: 100 },
      {
        key: 'opacity',
        label: 'Transparency',
        min: 0,
        max: 100,
        defaultValue: 0,
      },
    ];
    const textureControls: SliderControl[] = [
      { key: 'sharpness', label: 'Sharpness' },
      { key: 'clarity', label: 'Clarity' },
      { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
    ];

    return (
      <div className="hud-popover hud-adjust-panel">
        <div className="hud-popover-header">
          <span>Adjust Image</span>
          <div className="hud-header-actions">
            {selectedImage && (
              <button className="hud-icon-button" onClick={() => updateImage(selectedImage.id, { filters: {} })} title="Reset all adjustments"><RotateCcw size={14} /></button>
            )}
            <button className="hud-icon-button" onClick={() => setPanel(null)} title="Close"><X size={14} /></button>
          </div>
        </div>
        {!selectedImage ? (
          <div className="hud-muted">Select a layer to adjust.</div>
        ) : (
          <>
            <section>
              <h3>White Balance</h3>
              {lightControls.slice(0, 2).map(renderAdjustSlider)}
            </section>
            <section>
              <h3>Light</h3>
              {lightControls.slice(2).map(renderAdjustSlider)}
            </section>
            <section>
              <div className="hud-section-row">
                <h3>Color</h3>
                <label className="hud-switch">
                  Invert
                  <input
                    type="checkbox"
                    checked={Boolean(selectedImage.filters?.invert)}
                    onChange={(event) => setSelectedFilter('invert', event.target.checked)}
                  />
                </label>
              </div>
              {colorControls.map(control => {
                if (control.key === 'opacity') {
                  const opacity = getSelectedFilter('opacity', 1);
                  const transparency = Math.round((1 - opacity) * 100);
                  return (
                    <label key={control.key} className="hud-adjust-slider">
                      <span>{control.label}</span>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={transparency}
                        onChange={(event) => setSelectedFilter('opacity', 1 - Number(event.target.value) / 100)}
                      />
                      <output>{transparency}</output>
                    </label>
                  );
                }
                return renderAdjustSlider(control);
              })}
              <div className="hud-color-edit-row">
                <label className="hud-inline-color" title="Tint color">
                  <span style={{ background: selectedImage.filters?.tintColor || '#f8d978' }} />
                  <input
                    type="color"
                    value={selectedImage.filters?.tintColor || '#f8d978'}
                    onChange={(event) => setSelectedFilter('tintColor', event.target.value)}
                  />
                </label>
                {['#f5f5f5', '#f7c46a', '#7dd3fc', '#f472b6', '#34d399', '#d1d5db'].map(color => (
                  <button
                    key={color}
                    type="button"
                    className="hud-adjust-color-dot"
                    style={{ background: color }}
                    onClick={() => {
                      setSelectedFilter('tintColor', color);
                      setSelectedFilter('tintStrength', Math.max(18, getSelectedFilter('tintStrength', 0)));
                    }}
                    title={color}
                  />
                ))}
              </div>
              <label className="hud-check">
                <input
                  type="checkbox"
                  checked={Boolean(selectedImage.filters?.blackWhite)}
                  onChange={(event) => setSelectedFilter('blackWhite', event.target.checked)}
                />
                Black and white
              </label>
            </section>
            <section>
              <h3>Texture</h3>
              {textureControls.map(renderAdjustSlider)}
            </section>
          </>
        )}
      </div>
    );
  };

  const renderToolOptions = () => {
    if (activeTool === 'instruments' && selectedImage) {
      return (
        <div className="hud-context glass-panel">
          <strong>Instruments</strong>
          <div className="hud-light-types" role="group" aria-label="Image instruments">
            <button type="button" title="Crop" onClick={() => setActiveTool('crop')}><Crop size={15} /></button>
            <button
              type="button"
              title="Flip horizontal"
              onClick={() => updateImage(selectedImage.id, { flipX: !selectedImage.flipX })}
            >
              <FlipHorizontal size={15} />
            </button>
            <button
              type="button"
              title="Flip vertical"
              onClick={() => updateImage(selectedImage.id, { flipY: !selectedImage.flipY })}
            >
              <FlipVertical size={15} />
            </button>
            <button type="button" title="Erase pixels" onClick={() => setActiveTool('erase')}><EraserIcon /></button>
            <button type="button" title="Heal / restore erased pixels" onClick={() => setActiveTool('restore')}><Sparkles size={15} /></button>
          </div>
          <span className="hud-context-note">Crop, flip, erase, or heal the selected layer.</span>
        </div>
      );
    }

    if (activeTool === 'light' && selectedLight) {
      const lightTypes = [
        { type: 'softbox' as const, label: 'Softbox', icon: SoftboxIcon },
        { type: 'point' as const, label: 'Point', icon: PointLightIcon },
        { type: 'spot' as const, label: 'Spot', icon: SpotLightIcon },
      ];
      return (
        <div className="hud-context glass-panel">
          <div className="hud-light-chips">
            {targetLights.map((light) => {
              const ChipIcon = light.type === 'spot' ? SpotLightIcon : light.type === 'point' ? PointLightIcon : SoftboxIcon;
              return (
                <button
                  key={light.id}
                  className={light.id === selectedLight.id ? 'selected' : ''}
                  style={{ borderColor: light.color, color: light.color }}
                  onClick={() => selectLight(light.id)}
                  title={`Select ${light.type} light`}
                >
                  <ChipIcon size={15} />
                </button>
              );
            })}
            <button disabled={targetLights.length >= 5} onClick={() => addLight(selectedLightTargetId)} title="Add light"><Plus size={16} /></button>
            <button onClick={resetLights} title="Reset lighting"><RotateCcw size={16} /></button>
            {targetLights.length > 1 && <button onClick={() => removeLight(selectedLight.id)} title="Remove light"><Trash2 size={15} /></button>}
          </div>
          <div className="hud-light-types" role="group" aria-label="Light type">
            {lightTypes.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.type}
                  className={selectedLight.type === item.type ? 'selected' : ''}
                  type="button"
                  title={item.label}
                  onClick={() => updateLight(selectedLight.id, { type: item.type })}
                >
                  <Icon size={16} />
                </button>
              );
            })}
          </div>
          <label className="hud-inline-color">
            <span style={{ background: selectedLight.color }} />
            <input type="color" value={selectedLight.color} onChange={(event) => updateLight(selectedLight.id, { color: event.target.value })} />
          </label>
          <label>Intensity <input type="range" min="0" max="1" step="0.01" value={selectedLight.intensity} onChange={(event) => updateLight(selectedLight.id, { intensity: parseFloat(event.target.value) })} /></label>
          <label>Spread <input type="range" min="80" max="1200" value={selectedLight.spread} onChange={(event) => updateLight(selectedLight.id, { spread: parseFloat(event.target.value) })} /></label>
          <label>Angle <input type="range" min="0" max="360" value={selectedLight.angle} onChange={(event) => updateLight(selectedLight.id, { angle: parseFloat(event.target.value) })} /></label>
        </div>
      );
    }

    if (activeTool === 'shadow' && selectedImage) {
      const shadow = selectedImage.shadowConfig || defaultShadow;
      const updateShadow = (updates: Partial<typeof defaultShadow>) => {
        updateImage(selectedImage.id, {
          castShadow: true,
          shadowConfig: { ...defaultShadow, ...shadow, ...updates },
        });
      };
      const updateShadowOrbit = (event: React.PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const angle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI;
        updateShadow({ angle: (angle + 360) % 360 });
        event.currentTarget.setPointerCapture?.(event.pointerId);
      };
      const shadowAngle = (shadow.angle ?? defaultShadow.angle) * Math.PI / 180;
      const orbitSunStyle = {
        left: `${50 + Math.cos(shadowAngle) * 38}%`,
        top: `${50 + Math.sin(shadowAngle) * 38}%`,
      };
      return (
        <div className="hud-context hud-shadow-context glass-panel">
          <strong>Shadow</strong>
          <div
            className="hud-shadow-orbit"
            onPointerDown={updateShadowOrbit}
            onPointerMove={(event) => {
              if (event.buttons) updateShadowOrbit(event);
            }}
            title="Drag the sun around the orbit to set shadow direction"
          >
            <span className="hud-shadow-orbit-ring" />
            <span className="hud-shadow-orbit-axis horizontal" />
            <span className="hud-shadow-orbit-axis vertical" />
            <span className="hud-shadow-orbit-sun" style={orbitSunStyle}>
              <SunMedium size={14} />
            </span>
          </div>
          <span className="hud-context-note">{Math.round(shadow.angle ?? defaultShadow.angle)} deg</span>
          <label>Distance <input type="range" min="0" max="180" value={shadow.distance} onChange={(event) => updateShadow({ distance: Number(event.target.value) })} /></label>
          <label>Blur <input type="range" min="0" max="140" value={shadow.blur} onChange={(event) => updateShadow({ blur: Number(event.target.value) })} /></label>
          <label>Opacity <input type="range" min="0" max="1" step="0.01" value={shadow.opacity} onChange={(event) => updateShadow({ opacity: Number(event.target.value) })} /></label>
          <button className="glass-button hud-icon-only" type="button" onClick={() => updateImage(selectedImage.id, { castShadow: false, shadowConfig: defaultShadow })} title="Reset shadow">
            <RotateCcw size={15} />
          </button>
        </div>
      );
    }

    if (activeTool === 'reflection' && selectedImage) {
      const reflection = selectedImage.reflectionConfig || { offsetY: 8, skewX: 0, opacity: 0.26 };
      const updateReflection = (updates: Partial<typeof reflection>) => {
        updateImage(selectedImage.id, {
          hasReflection: true,
          reflectionConfig: { ...reflection, ...updates },
        });
      };
      return (
        <div className="hud-context glass-panel">
          <strong>Reflection</strong>
          <label className="hud-check">
            <input
              type="checkbox"
              checked={Boolean(selectedImage.hasReflection)}
              onChange={(event) => updateImage(selectedImage.id, { hasReflection: event.target.checked })}
            />
            On
          </label>
          <label>Distance <input type="range" min="0" max="220" value={reflection.offsetY} onChange={(event) => updateReflection({ offsetY: Number(event.target.value) })} /></label>
          <label>Perspective <input type="range" min="-0.35" max="0.35" step="0.01" value={Math.max(-0.35, Math.min(0.35, reflection.skewX))} onChange={(event) => updateReflection({ skewX: Number(event.target.value) })} /></label>
          <label>Opacity <input type="range" min="0" max="0.9" step="0.01" value={reflection.opacity} onChange={(event) => updateReflection({ opacity: Number(event.target.value) })} /></label>
          <button className="glass-button" type="button" onClick={() => updateImage(selectedImage.id, { hasReflection: false, reflectionConfig: { offsetY: 8, skewX: 0, opacity: 0.26 } })} title="Reset reflection">
            <RotateCcw size={15} />
          </button>
        </div>
      );
    }

    if ((activeTool === 'erase' || activeTool === 'restore') && selectedImage) {
      return (
        <div className={`hud-context glass-panel ${activeTool === 'restore' ? 'restore-mode' : ''}`}>
          <strong>{activeTool === 'restore' ? 'Restore Brush' : 'Eraser'}</strong>
          <label>Size <input type="range" min="5" max="200" value={eraserSize} onChange={(event) => setEraserSize(parseInt(event.target.value, 10))} /></label>
          {activeTool === 'erase' && <label>Soft edge <input type="range" min="0" max="50" value={eraserHardness} onChange={(event) => setEraserHardness(parseInt(event.target.value, 10))} /></label>}
          {activeTool === 'restore' && (
            <button
              className="glass-button"
              onClick={() => updateImage(selectedImage.id, {
                url: selectedImage.originalUrl || selectedImage.url,
                originalUrl: undefined,
                eraserLines: [],
                magicMask: [],
                magicMaskPreviewUrl: undefined,
                magicMaskPreviewStatus: 'idle',
                inpaintMask: [],
                inpaintMaskPreviewUrl: undefined,
                inpaintMaskPreviewStatus: 'idle',
                pendingPreview: undefined,
                isSwapping: false,
              })}
            >
              Restore all
            </button>
          )}
        </div>
      );
    }

    if (activeTool === 'inpaint' && selectedImage && !selectedIsGroup) {
      const refs = selectedImage.inpaintRefs || [];
      const pending = selectedImage.pendingPreview?.mode === 'inpaint';
      return (
        <div className="hud-context hud-edit-context glass-panel">
          <strong>Inpaint</strong>
          <div className="hud-light-types" role="group" aria-label="Inpaint mask mode">
            {[
              { value: 'auto', label: 'Click subject' },
              { value: 'paint', label: 'Paint add' },
              { value: 'erase', label: 'Unpaint mask' },
            ].map(item => (
              <button
                key={item.value}
                type="button"
                className={magicGrabMode === item.value ? 'selected' : ''}
                title={item.label}
                onClick={() => setMagicGrabMode(item.value as 'auto' | 'paint' | 'erase')}
              >
                {item.value === 'auto' ? <CircleDot size={15} /> : item.value === 'erase' ? <EraserIcon /> : <Wand2 size={15} />}
              </button>
            ))}
          </div>
          <label>{magicGrabMode === 'auto' ? 'Click size' : 'Brush'} <input type="range" min="5" max="200" value={eraserSize} onChange={(event) => setEraserSize(parseInt(event.target.value, 10))} /></label>
          <textarea
            className="hud-context-textarea"
            value={selectedImage.inpaintPrompt || ''}
            onChange={(event) => updateImage(selectedImage.id, { inpaintPrompt: event.target.value })}
            placeholder="Describe what should replace the blue masked area..."
          />
          <label className="glass-button hud-file-button" title="Attach up to 3 references">
            <Paperclip size={15} />
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(event) => {
                void addEditReferences('inpaint', event.target.files);
                event.currentTarget.value = '';
              }}
            />
          </label>
          <span className="hud-context-note">{refs.length}/3 refs</span>
          <button
            className="glass-button"
            type="button"
            disabled={!selectedImage.inpaintMask?.length && !selectedImage.inpaintMaskPreviewUrl}
            title="Clear blue mask"
            onClick={() => updateImage(selectedImage.id, { inpaintMask: [], inpaintMaskPreviewUrl: undefined, inpaintMaskPreviewStatus: 'idle' })}
          >
            <Trash2 size={15} />
          </button>
          {pending ? (
            <div className="hud-preview-actions">
              <button className="glass-button" type="button" onClick={acceptPendingEdit} title="Accept replacement"><Check size={15} /></button>
              <button className="glass-button" type="button" onClick={rejectPendingEdit} title="Reject and keep mask"><X size={15} /></button>
            </div>
          ) : (
            <button className="glass-button" disabled={!selectedImage.inpaintMask?.length || isWorking} onClick={runInpaintSwap}>
              {isWorking || selectedImage.isSwapping ? <Loader2 className="hud-spin" size={16} /> : <Sparkles size={16} />}
              {isWorking || selectedImage.isSwapping ? 'Swapping...' : 'Swap area'}
            </button>
          )}
          {selectedImage.editError && <span className="hud-context-note error">{selectedImage.editError}</span>}
        </div>
      );
    }

    if (activeTool === 'camera' && selectedImage && !selectedIsGroup) {
      const guide = selectedImage.cameraGuide || {
        cameraX: selectedImage.width * 0.18,
        cameraY: selectedImage.height * 0.18,
        targetX: selectedImage.width * 0.58,
        targetY: selectedImage.height * 0.52,
        angle: 0,
        zoom: 0,
        height: 'eye' as const,
      };
      const refs = selectedImage.cameraRefs || [];
      const pending = selectedImage.pendingPreview?.mode === 'camera';
      const cameraAssistMode = selectedImage.cameraAssistMode || 'default';
      const updateGuide = (updates: Partial<typeof guide>) => updateImage(selectedImage.id, { cameraGuide: { ...guide, ...updates } });
      const resetGuide = () => {
        const nextGuide = makeDefaultCameraGuide();
        if (nextGuide) updateImage(selectedImage.id, { cameraGuide: nextGuide });
      };
      const updateCameraOrbit = (event: React.PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const angle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI;
        updateGuide({ angle: (angle + 360) % 360 });
        event.currentTarget.setPointerCapture?.(event.pointerId);
      };
      const normalizedCameraAngle = ((guide.angle % 360) + 360) % 360;
      const cameraAngle = normalizedCameraAngle * Math.PI / 180;
      const orbitCameraStyle = {
        left: `${50 + Math.cos(cameraAngle) * 38}%`,
        top: `${50 + Math.sin(cameraAngle) * 38}%`,
      };
      return (
        <div className="hud-context hud-edit-context hud-camera-context glass-panel">
          <button className="glass-button hud-icon-only hud-camera-reset-guide" type="button" onClick={resetGuide} title="Reset camera position and target">
            <Camera size={17} />
          </button>
          <label className="hud-camera-zoom-control">
            <span>{guide.zoom > 0 ? `+${Math.round(guide.zoom)}%` : `${Math.round(guide.zoom)}%`}</span>
            <input type="range" min="-100" max="100" value={guide.zoom} onChange={(event) => updateGuide({ zoom: Number(event.target.value) })} />
          </label>
          <div
            className="hud-shadow-orbit hud-camera-orbit"
            onPointerDown={updateCameraOrbit}
            onPointerMove={(event) => {
              if (event.buttons) updateCameraOrbit(event);
            }}
            title="Drag around the circle to rotate the camera"
          >
            <span className="hud-shadow-orbit-ring" />
            <span className="hud-shadow-orbit-axis horizontal" />
            <span className="hud-shadow-orbit-axis vertical" />
            <span className="hud-shadow-orbit-sun hud-camera-orbit-handle" style={orbitCameraStyle}>
              <Camera size={13} />
            </span>
          </div>
          <select value={guide.height} onChange={(event) => updateGuide({ height: event.target.value as 'low' | 'eye' | 'high' })} title="Camera height">
            <option value="low">Low angle</option>
            <option value="eye">Eye level</option>
            <option value="high">High angle</option>
          </select>
          <div className="hud-camera-prompt-field">
            <textarea
              className="hud-context-textarea"
              value={selectedImage.cameraPrompt || ''}
              onChange={(event) => updateImage(selectedImage.id, { cameraPrompt: event.target.value })}
              placeholder="Describe camera move, framing, pose, or subject position..."
            />
          </div>
          <button
            className={`glass-button hud-icon-only hud-camera-ai-toggle ${cameraAssistMode === 'ai' ? 'active' : ''}`}
            type="button"
            title={cameraAssistMode === 'ai' ? 'AI assist on: Gemini reads the source, guide, and camera references' : 'AI assist off: use the default coded camera prompt'}
            onClick={() => updateImage(selectedImage.id, { cameraAssistMode: cameraAssistMode === 'ai' ? 'default' : 'ai' })}
          >
            <Sparkles size={18} />
          </button>
          <label className="glass-button hud-file-button" title="Attach up to 6 references">
            <Paperclip size={15} />
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(event) => {
                void addEditReferences('camera', event.target.files);
                event.currentTarget.value = '';
              }}
            />
          </label>
          <span className="hud-context-note">{refs.length}/6 refs</span>
          {pending ? (
            <div className="hud-preview-actions">
              <button className="glass-button" type="button" onClick={acceptPendingEdit} title="Accept camera edit"><Check size={15} /></button>
              <button className="glass-button" type="button" onClick={rejectPendingEdit} title="Reject and keep guide"><X size={15} /></button>
            </div>
          ) : (
            <button className="glass-button hud-icon-only hud-camera-run" disabled={isWorking} onClick={runCameraEdit} title="Render camera view">
              {isWorking || selectedImage.isSwapping ? <Loader2 className="hud-spin" size={17} /> : <Check size={18} />}
            </button>
          )}
          {selectedImage.editError && <span className="hud-context-note error">{selectedImage.editError}</span>}
        </div>
      );
    }

    if (activeTool === 'magic-grab' && selectedImage && !selectedIsGroup) {
      return (
        <div className="hud-context glass-panel">
          <strong>Magic Grab</strong>
          <div className="hud-light-types" role="group" aria-label="Magic Grab mode">
            {[
              { value: 'auto', label: 'Click object' },
              { value: 'paint', label: 'Paint add' },
              { value: 'erase', label: 'Unpaint' },
            ].map(item => (
              <button
                key={item.value}
                type="button"
                className={magicGrabMode === item.value ? 'selected' : ''}
                title={item.label}
                onClick={() => setMagicGrabMode(item.value as 'auto' | 'paint' | 'erase')}
              >
                {item.value === 'auto' ? <CircleDot size={15} /> : item.value === 'erase' ? <EraserIcon /> : <Wand2 size={15} />}
              </button>
            ))}
          </div>
          <label>{magicGrabMode === 'auto' ? 'Click size' : 'Brush'} <input type="range" min="5" max="200" value={eraserSize} onChange={(event) => setEraserSize(parseInt(event.target.value, 10))} /></label>
          <button
            className="glass-button"
            type="button"
            disabled={!selectedImage.magicMask?.length && !selectedImage.magicMaskPreviewUrl}
            title="Clear Magic Grab mask"
            onClick={() => updateImage(selectedImage.id, { magicMask: [], magicMaskPreviewUrl: undefined, magicMaskPreviewStatus: 'idle' })}
          >
            <Trash2 size={15} />
          </button>
          <button className="glass-button hud-grab-heal-button" disabled={!selectedImage.magicMask?.length || isWorking} onClick={createMagicGrabLayer}>
            {isWorking ? <Loader2 className="hud-spin hud-spin-violet" size={16} /> : <Wand2 size={16} />}
            {isWorking ? 'Segmenting...' : 'Grab and heal'}
          </button>
        </div>
      );
    }

    if (activeTool === 'focus' && selectedImage && !selectedIsGroup) {
      const mode = selectedImage.filters?.focusMode || 'all';
      const setFocusMode = async (nextMode: string) => {
        const focusBlur = getSelectedFilter('focusBlur', 0) || 12;
        updateImage(selectedImage.id, {
          filters: {
            ...(selectedImage.filters || {}),
            focusMode: nextMode,
            focusBlur,
          },
        });
        if (nextMode === 'all') return;
        if (selectedImage.filters?.focusMaskUrl && selectedImage.filters?.focusMaskSource === selectedImage.url) return;
        setIsWorking(true);
        try {
          const focusMaskUrl = await createForegroundMask(selectedImage.url);
          updateImage(selectedImage.id, {
            filters: {
              ...(selectedImage.filters || {}),
              focusMode: nextMode,
              focusBlur,
              focusMaskUrl,
              focusMaskSource: selectedImage.url,
            },
          });
        } catch (error) {
          console.error(error);
          alert('Could not build the focus mask for this image yet.');
        } finally {
          setIsWorking(false);
        }
      };
      return (
        <div className="hud-context glass-panel">
          <strong>Focus</strong>
          <div className="hud-light-types" role="group" aria-label="Focus mode">
            {[
              { value: 'all', label: 'Lens blur' },
              { value: 'background', label: 'Background blur' },
              { value: 'foreground', label: 'Foreground blur' },
            ].map(item => (
              <button
                key={item.value}
                type="button"
                className={mode === item.value ? 'selected' : ''}
                title={item.value === 'all' ? item.label : `${item.label} needs the mask backend for a true smart result`}
                onClick={() => setFocusMode(item.value)}
              >
                {isWorking && mode === item.value ? <Loader2 className="hud-spin" size={15} /> : item.value === 'all' ? <Aperture size={15} /> : <FocusModeIcon mode={item.value as 'background' | 'foreground'} />}
              </button>
            ))}
          </div>
          <label>Amount <input type="range" min="0" max="28" step="0.5" value={getSelectedFilter('focusBlur', 0)} onChange={(event) => setSelectedFilter('focusBlur', Number(event.target.value))} /></label>
          <span className="hud-context-note">{selectedImage.filters?.focusMaskUrl ? 'Mask ready' : 'BG/FG builds a foreground mask first'}</span>
        </div>
      );
    }

    return null;
  };

  return (
    <>
      <div className={`hud-quick-actions ${panel === 'adjust' ? 'is-collapsed' : ''}`}>
        <button className={panel === 'background' ? 'active' : ''} title="Canvas color" onClick={() => togglePanel('background')}><ColorWheelIcon /></button>
        <button className={panel === 'adjust' ? 'active' : ''} title="Adjust image" onClick={() => togglePanel('adjust')}><SlidersHorizontal size={18} /></button>
        <button className={panel === 'generator' ? 'active' : ''} title="Prompt generator" onClick={() => togglePanel('generator')}><NotebookPen size={18} /></button>
        <button className={panel === 'layers' ? 'active' : ''} title="Layers" onClick={() => togglePanel('layers')}><Layers size={18} /></button>
        <span className="hud-quick-separator" aria-hidden="true" />
        <button className={panel === 'uploads' ? 'active' : ''} title="Uploaded images" onClick={() => togglePanel('uploads')}><ImageIcon size={18} /></button>
        <button className={panel === 'results' ? 'active' : ''} title="PixVerse result images" onClick={() => togglePanel('results')}><Sparkles size={18} /></button>
      </div>
      {panel === 'background' && renderBackgroundPanel()}
      {panel === 'generator' && renderGeneratorPanel()}
      {panel === 'layers' && renderLayersPanel()}
      {panel === 'adjust' && renderAdjustPanel()}
      {panel === 'uploads' && renderUploadsPanel()}
      {panel === 'results' && renderResultsPanel()}
      {renderToolOptions()}
    </>
  );
};

const EraserIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m7 21-4-4L14.5 5.5a2.8 2.8 0 0 1 4 0 2.8 2.8 0 0 1 0 4L7 21Z" />
    <path d="m14 8 4 4" />
    <path d="M7 21h13" />
  </svg>
);

const FocusModeIcon = ({ mode }: { mode: 'background' | 'foreground' }) => (
  <span className={`focus-mode-icon ${mode}`} aria-hidden="true">
    <span className="focus-dot focus-back" />
    <span className="focus-dot focus-front" />
  </span>
);

const ColorWheelIcon = () => (
  <span className="hud-button-color-wheel" aria-hidden="true">
    <span />
  </span>
);

const SoftboxIcon = ({ size = 16 }: { size?: number }) => (
  <svg className="light-type-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="4" y="6" width="16" height="12" rx="3" />
    <path d="M7 9h10M7 12h10M7 15h10" />
  </svg>
);

const PointLightIcon = ({ size = 16 }: { size?: number }) => (
  <svg className="light-type-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="3.5" />
    <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" />
  </svg>
);

const SpotLightIcon = ({ size = 16 }: { size?: number }) => (
  <svg className="light-type-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M8 5h8l-2 5h-4L8 5Z" />
    <path d="M10 10 5 20M14 10l5 10" />
    <path d="M7.4 15.2h9.2" />
  </svg>
);
