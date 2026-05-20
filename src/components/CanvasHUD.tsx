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
  Grid2X2,
  Image as ImageIcon,
  Layers,
  SquarePlus,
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
import { CanvasAsset, CanvasImage, EditReference, ResultCategory, useCanvasStore } from '../store/useCanvasStore';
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
  requestCreativeMixerPlan,
  unionBounds,
} from '../services/aiEdit';
import { cleanGeneratedLayerState } from '../services/layerState';
import { importRemoteImageToServer, loadImageElement, saveDataUrlToServer } from '../services/fileUpload';

type Panel = 'background' | 'generator' | 'layers' | 'adjust' | 'uploads' | 'results' | null;

const PROMPT_CONTAINER_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <rect width="1600" height="900" rx="44" fill="rgba(12,16,26,0.06)"/>
</svg>
`)}`;

const generatorModelOptions = [
  { id: 'gemini-3.1-flash', label: 'Nano Banana 2', detail: '4K' },
  { id: 'gemini-3.0', label: 'Nano Banana Pro', detail: '2K' },
  { id: 'gpt-image-2.0', label: 'GPT-2', detail: '2K medium' },
  { id: 'seedream-4.5', label: 'Seedream 4.5', detail: '2K' },
  { id: 'seedream-5.0-lite-3k', label: 'Seedream 5 Lite', detail: '3K' },
  { id: 'seedream-4.5-4k', label: 'Seedream 4.5', detail: '4K' },
  { id: 'kling-image-o3-4k', label: 'Kling Image O3', detail: '4K' },
  { id: 'kling-image-v3', label: 'Kling Image V3', detail: '2K' },
];
const defaultCreativeModelIds = ['gemini-3.1-flash'];

const creativeLevels = [
  { id: 'low', label: 'Low', title: 'Logical polish', icon: <CircleDot size={14} /> },
  { id: 'medium', label: 'Medium', title: 'Creative fusion', icon: <Sparkles size={14} /> },
  { id: 'max', label: 'Max', title: 'Beautiful wild experiment', icon: <Wand2 size={14} /> },
] as const;

const creativeTypes = [
  { id: 'master shot', label: 'Master', icon: <Camera size={14} /> },
  { id: 'character', label: 'Character', icon: <CircleDot size={14} /> },
  { id: 'prop', label: 'Prop', icon: <BoxIcon /> },
  { id: 'location', label: 'Location', icon: <ImageIcon size={14} /> },
  { id: 'art', label: 'Art', icon: <Sparkles size={14} /> },
  { id: 'poster', label: 'Poster', icon: <Grid2X2 size={14} /> },
  { id: 'ad', label: 'Ad', icon: <Wand2 size={14} /> },
  { id: 'photo', label: 'Photo', icon: <Aperture size={14} /> },
  { id: 'trailer', label: 'Trailer', icon: <Sparkles size={14} /> },
];

const creativeGenres = [
  { id: '3D animation', label: '3D', icon: <Sparkles size={14} /> },
  { id: '2D animation', label: '2D', icon: <Grid2X2 size={14} /> },
  { id: 'sci-fi', label: 'Sci-fi', icon: <Aperture size={14} /> },
  { id: 'thriller', label: 'Thriller', icon: <Camera size={14} /> },
  { id: 'action', label: 'Action', icon: <Wrench size={14} /> },
  { id: 'horror', label: 'Horror', icon: <Wand2 size={14} /> },
  { id: 'comedy', label: 'Comedy', icon: <Sparkles size={14} /> },
  { id: 'drama', label: 'Drama', icon: <CircleDot size={14} /> },
  { id: 'fantasy adventure', label: 'Fantasy', icon: <SunMedium size={14} /> },
  { id: 'music clip', label: 'Clip', icon: <Mic size={14} /> },
];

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
    addUploadedAsset,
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
  const [selectedGeneratorModels, setSelectedGeneratorModels] = useState<string[]>(['gemini-3.1-flash']);
  const [generatorRefs, setGeneratorRefs] = useState<EditReference[]>([]);
  const [creativePrompt, setCreativePrompt] = useState('');
  const [creativeValue, setCreativeValue] = useState(50);
  const [creativeType, setCreativeType] = useState('master shot');
  const [creativeGenre, setCreativeGenre] = useState('3D animation');
  const [creativeRefs, setCreativeRefs] = useState<EditReference[]>([]);
  const [selectedCreativeModels, setSelectedCreativeModels] = useState<string[]>(defaultCreativeModelIds);
  const [lastCreativePlanPrompt, setLastCreativePlanPrompt] = useState('');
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
  const creativeLevel = creativeValue <= 50 ? 'low' : creativeValue <= 90 ? 'medium' : 'max';

  const togglePanel = (next: Panel) => setPanel(panel === next ? null : next);

  useEffect(() => {
    const openAdjust = () => setPanel(current => current === 'adjust' ? null : 'adjust');
    window.addEventListener('aisha-open-adjust-panel', openAdjust);
    return () => window.removeEventListener('aisha-open-adjust-panel', openAdjust);
  }, []);

  useEffect(() => {
    const openGenerator = (event: Event) => {
      const detail = (event as CustomEvent<{ imageId?: string }>).detail;
      if (detail?.imageId) {
        const target = images.find(image => image.id === detail.imageId);
        if (target) {
          setSelectedId(target.id);
          setPrompt(target.prompt || '');
          setSelectedGeneratorModels(target.promptModels?.length ? target.promptModels : ['gemini-3.1-flash']);
          setGeneratorRefs([]);
        }
      }
      setPanel('generator');
    };
    window.addEventListener('aisha-open-generator-panel', openGenerator);
    return () => window.removeEventListener('aisha-open-generator-panel', openGenerator);
  }, [images, setSelectedId]);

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
    creative: { label: 'Creative', color: '#f472b6', icon: <Sparkles size={14} /> },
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
    library: 'result' | 'uploaded' = 'result',
    offsetIndex = 0,
  ) => {
    addImage({
      ...cleanGeneratedLayerState(),
      id: `img_${Date.now()}_${category}_${offsetIndex}`,
      name,
      url,
      originalUrl: url,
      x: sourceImage.x + offsetIndex * 24,
      y: sourceImage.y + offsetIndex * 18,
      width: sourceImage.width,
      height: sourceImage.height,
      rotation: sourceImage.rotation,
      isBackground: false,
      filters: {},
      eraserLines: [],
      pendingResult: { sourceId: sourceImage.id, category, library },
    });
    updateImage(sourceImage.id, {
      isHealing: false,
      isSwapping: false,
      processingMode: null,
      editError: undefined,
    });
    setActiveTool('select');
  };

  const createPromptContainer = () => {
    const id = `prompt_${Date.now()}`;
    addImage({
      ...cleanGeneratedLayerState(),
      id,
      name: 'Prompt container',
      url: PROMPT_CONTAINER_URL,
      originalUrl: PROMPT_CONTAINER_URL,
      x: 1280 / 2 - 260,
      y: 720 / 2 - 146,
      width: 520,
      height: 292,
      rotation: 0,
      isBackground: false,
      filters: {},
      eraserLines: [],
      isPromptContainer: true,
      prompt: '',
      promptModels: ['gemini-3.1-flash'],
    });
    setPrompt('');
    setSelectedGeneratorModels(['gemini-3.1-flash']);
    setGeneratorRefs([]);
    setActiveTool('select');
  };

  const addGeneratorReferences = async (files: FileList | null) => {
    if (!files?.length) return;
    const refs = await readReferenceFiles(files, 9);
    setGeneratorRefs(current => [...current, ...refs].slice(0, 9));
  };

  const addCreativeReferences = async (files: FileList | null) => {
    if (!files?.length) return;
    const refs = await readReferenceFiles(files, 9);
    setCreativeRefs(current => [...current, ...refs].slice(0, 9));
  };

  const requestCanvasReference = (excludeIds: string[] = []) => new Promise<string>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('Canvas capture timed out.')), 2600);
    window.dispatchEvent(new CustomEvent('aisha-request-canvas-reference', {
      detail: {
        excludeIds,
        resolve: (dataUrl: string) => {
          window.clearTimeout(timeout);
          resolve(dataUrl);
        },
        reject: (message: string) => {
          window.clearTimeout(timeout);
          reject(new Error(message));
        },
      },
    }));
  });

  const cycleCreativeType = (direction: 1 | -1) => {
    const index = Math.max(0, creativeTypes.findIndex(item => item.id === creativeType));
    const nextIndex = (index + direction + creativeTypes.length) % creativeTypes.length;
    setCreativeType(creativeTypes[nextIndex].id);
  };

  const cycleCreativeGenre = (direction: 1 | -1) => {
    const index = Math.max(0, creativeGenres.findIndex(item => item.id === creativeGenre));
    const nextIndex = (index + direction + creativeGenres.length) % creativeGenres.length;
    setCreativeGenre(creativeGenres[nextIndex].id);
  };

  const pickCreativeOrbitOption = (
    event: React.PointerEvent<HTMLDivElement>,
    options: Array<{ id: string; label: string; icon: React.ReactNode }>,
    setter: (value: string) => void,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const angle = (Math.atan2(dy, dx) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    const step = (Math.PI * 2) / options.length;
    const index = Math.round(angle / step) % options.length;
    setter(options[index].id);
  };

  const renderCreativeOrbit = (
    options: Array<{ id: string; label: string; icon: React.ReactNode }>,
    selected: string,
    setter: (value: string) => void,
    tone: 'magenta' | 'blue',
    label: string,
  ) => {
    const selectedIndex = Math.max(0, options.findIndex(item => item.id === selected));
    const selectedMeta = options[selectedIndex] || options[0];
    const radius = 55;
    return (
      <div
        className={`hud-creative-orbit ${tone}`}
        title={`${label}: ${selectedMeta.label}`}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          pickCreativeOrbitOption(event, options, setter);
        }}
        onPointerMove={(event) => {
          if (event.buttons === 1) pickCreativeOrbitOption(event, options, setter);
        }}
        onWheel={(event) => {
          event.preventDefault();
          const direction = event.deltaY > 0 ? 1 : -1;
          const nextIndex = (selectedIndex + direction + options.length) % options.length;
          setter(options[nextIndex].id);
        }}
      >
        {options.map((item, index) => {
          const angle = ((Math.PI * 2) / options.length) * index - Math.PI / 2;
          return (
            <button
              key={item.id}
              type="button"
              className={item.id === selected ? 'selected' : ''}
              style={{
                left: `calc(50% + ${Math.cos(angle) * radius}px)`,
                top: `calc(50% + ${Math.sin(angle) * radius}px)`,
              }}
              title={item.label}
              onClick={(event) => {
                event.stopPropagation();
                setter(item.id);
              }}
            >
              {item.icon}
            </button>
          );
        })}
        <span
          className="hud-creative-orbit-knob"
          style={{ transform: `rotate(${selectedIndex * (360 / options.length)}deg) translateY(-33px)` }}
        />
        <span className="hud-creative-orbit-center">
          {selectedMeta.icon}
          <small>{selectedMeta.label}</small>
        </span>
      </div>
    );
  };

  const splitSelectedGrid = async (grid: '2x2' | '3x2' | '3x3') => {
    if (!selectedImage || isWorking) return;
    const [cols, rows] = grid.split('x').map(Number);
    if (!cols || !rows) return;
    setIsWorking(true);
    try {
      const source = await loadImageElement(selectedImage.url);
      const naturalWidth = source.naturalWidth || source.width;
      const naturalHeight = source.naturalHeight || source.height;
      const tileWidth = Math.floor(naturalWidth / cols);
      const tileHeight = Math.floor(naturalHeight / rows);
      const layerWidth = selectedImage.width / cols;
      const layerHeight = selectedImage.height / rows;

      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const tileCanvas = document.createElement('canvas');
          tileCanvas.width = tileWidth;
          tileCanvas.height = tileHeight;
          const ctx = tileCanvas.getContext('2d');
          if (!ctx) continue;
          ctx.drawImage(
            source,
            col * tileWidth,
            row * tileHeight,
            tileWidth,
            tileHeight,
            0,
            0,
            tileWidth,
            tileHeight,
          );
          const dataUrl = tileCanvas.toDataURL('image/png');
          const url = await saveDataUrlToServer(dataUrl, `${selectedImage.name || 'grid'}-${grid}-${row + 1}-${col + 1}.png`);
          const id = `img_${Date.now()}_grid_${row}_${col}`;
          addImage({
            ...cleanGeneratedLayerState(),
            id,
            name: `${selectedImage.name || 'Grid'} ${row + 1}.${col + 1}`,
            url,
            originalUrl: url,
            x: selectedImage.x + col * layerWidth + 14,
            y: selectedImage.y + row * layerHeight + 14,
            width: Math.max(5, layerWidth - 8),
            height: Math.max(5, layerHeight - 8),
            rotation: selectedImage.rotation,
            isBackground: false,
            filters: {},
            eraserLines: [],
          });
          addUploadedAsset({
            id: `upload_grid_${Date.now()}_${row}_${col}`,
            name: `${selectedImage.name || 'Grid'} ${row + 1}.${col + 1}`,
            url,
            width: tileWidth,
            height: tileHeight,
            createdAt: Date.now(),
          });
        }
      }
      setActiveTool('select');
    } catch (error) {
      console.error(error);
      alert(`Split grid failed: ${error instanceof Error ? error.message : 'could not split this image'}`);
    } finally {
      setIsWorking(false);
    }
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
          return importRemoteImageToServer(healedUrl, `${sourceImage.name || 'Layer'} healed`)
            .then(localUrl => createPendingResultLayer(currentSource, localUrl, 'healed', `${sourceImage.name || 'Layer'} healed`));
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
      const localUrl = await importRemoteImageToServer(url, `${sourceImage.name || 'Layer'} inpainted`);
      const currentSource = useCanvasStore.getState().images.find(image => image.id === sourceImage.id) || sourceImage;
      createPendingResultLayer(currentSource, localUrl, 'inpainted', `${sourceImage.name || 'Layer'} inpainted`);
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
      const localUrl = await importRemoteImageToServer(url, `${sourceImage.name || 'Layer'} camera`);
      const currentSource = useCanvasStore.getState().images.find(image => image.id === sourceImage.id) || sourceImage;
      createPendingResultLayer(currentSource, localUrl, 'camera', `${sourceImage.name || 'Layer'} camera`);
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
      const localUrl = await importRemoteImageToServer(url, 'Stitched final');
      createPendingResultLayer(
        { ...selectedImage, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, rotation: 0 },
        localUrl,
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
    const models = selectedGeneratorModels.length ? selectedGeneratorModels : ['gemini-3.1-flash'];
    const targetContainer = selectedImage?.isPromptContainer ? selectedImage : null;
    setIsWorking(true);
    if (targetContainer) {
      updateImage(targetContainer.id, {
        prompt,
        promptModels: models,
        isSwapping: true,
        processingMode: 'creative',
        editError: undefined,
      });
    }
    try {
      const response = await fetch('http://localhost:3005/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          models,
          aspectRatio: '16:9',
          referenceImageUrls: generatorRefs.map(ref => ref.url),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Generation failed.');
      const usableResults = (data.results || []).filter((item: any) => item.url && !item.error);
      const failedResults = (data.results || []).filter((item: any) => item.error);
      if (!usableResults.length) throw new Error(failedResults[0]?.error || 'PixVerse did not return an image.');

      await Promise.all(usableResults.map(async (item: any, index: number) => {
        const label = generatorModelOptions.find(option => option.id === item.requestedModel || option.id === item.model)?.label || item.model || 'Generated';
        const generatedUrl = await importRemoteImageToServer(String(item.url), `${label} generated`);
        let imgObj: { width: number; height: number } = { width: 1600, height: 900 };
        try {
          imgObj = await loadImageElement(generatedUrl);
        } catch {
          // Some remote image hosts block dimensions in-browser; keep a sane 16:9 card.
        }
        if (targetContainer) {
          createPendingResultLayer(targetContainer, generatedUrl, 'creative', `${label} prompt result`, 'uploaded', index);
          return;
        }
        const fitScale = Math.min(1, 580 / Math.max(imgObj.width, imgObj.height));
        addImage({
          ...cleanGeneratedLayerState(),
          id: `img_${Date.now()}_generated_${index}`,
          name: `${label} generated`,
          url: generatedUrl,
          originalUrl: generatedUrl,
          x: 1280 / 2 - (imgObj.width * fitScale) / 2 + index * 24,
          y: 720 / 2 - (imgObj.height * fitScale) / 2 + index * 18,
          width: imgObj.width * fitScale,
          height: imgObj.height * fitScale,
          rotation: 0,
          isBackground: false,
          filters: {},
          eraserLines: [],
        });
        addUploadedAsset({
          id: `upload_generated_${Date.now()}_${index}`,
          name: `${label} generated`,
          url: generatedUrl,
          width: imgObj.width,
          height: imgObj.height,
          createdAt: Date.now(),
        });
      }));

      if (targetContainer) {
        updateImage(targetContainer.id, { isSwapping: false, processingMode: null, editError: undefined });
      }
    } catch (error) {
      console.error(error);
      if (targetContainer) {
        updateImage(targetContainer.id, {
          isSwapping: false,
          processingMode: null,
          editError: error instanceof Error ? error.message : 'Generation failed',
        });
      }
      alert(error instanceof Error ? error.message : 'Failed to connect to backend generation server.');
    } finally {
      setIsWorking(false);
    }
  };

  const runCreativeMixer = async () => {
    if (isWorking) return;
    const models = selectedCreativeModels.length ? selectedCreativeModels : defaultCreativeModelIds;
    const targetContainer = selectedImage?.isPromptContainer ? selectedImage : null;
    const hasCanvasMoodboard = images.some(image => !image.isPromptContainer && !image.pendingResult);
    const deckSource: CanvasImage = targetContainer || {
      ...cleanGeneratedLayerState(),
      id: `creative_deck_${Date.now()}`,
      name: 'Creative result frame',
      url: PROMPT_CONTAINER_URL,
      originalUrl: PROMPT_CONTAINER_URL,
      x: 1280 / 2 - 340,
      y: 720 / 2 - 191,
      width: 680,
      height: 382.5,
      rotation: 0,
      isBackground: false,
      filters: {},
      eraserLines: [],
    };
    setIsWorking(true);
    setIsProcessing(true);
    setProcessingTool('creative');
    if (targetContainer) {
      updateImage(targetContainer.id, {
        isSwapping: true,
        processingMode: 'creative',
        prompt: creativePrompt,
        promptModels: models,
        editError: undefined,
      });
    }
    try {
      const excludedCreativeIds = images
        .filter(image => image.isPromptContainer && !image.pendingResult)
        .map(image => image.id);
      const canvasImageUrl = await requestCanvasReference(excludedCreativeIds);
      const creativePlanPrompt = await requestCreativeMixerPlan({
        canvasImageUrl,
        userPrompt: creativePrompt,
        creativityLevel: creativeLevel,
        creativityAmount: Math.round(creativeValue / 10),
        creativeType,
        genre: creativeGenre,
        references: creativeRefs,
        hasCanvasMoodboard,
      });
      setPrompt(creativePlanPrompt);
      setLastCreativePlanPrompt(creativePlanPrompt);
      const response = await fetch('http://localhost:3005/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: creativePlanPrompt,
          imageUrl: canvasImageUrl,
          referenceImageUrls: creativeRefs.map(ref => ref.url),
          models,
          aspectRatio: '16:9',
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Creative render failed.');
      const usableResults = (data.results || []).filter((item: any) => item.url && !item.error);
      const failedResults = (data.results || []).filter((item: any) => item.error);
      if (!usableResults.length) throw new Error(failedResults[0]?.error || 'PixVerse did not return a creative image.');

      await Promise.all(usableResults.map(async (item: any, index: number) => {
        const label = generatorModelOptions.find(option => option.id === item.requestedModel || option.id === item.model)?.label || item.model || 'Creative';
        const generatedUrl = await importRemoteImageToServer(String(item.url), `${label} creative mix`);
        createPendingResultLayer(deckSource, generatedUrl, 'creative', `${label} creative mix`, 'result', index);
      }));
      setActiveTool('select');
    } catch (error) {
      console.error(error);
      if (targetContainer) {
        updateImage(targetContainer.id, {
          isSwapping: false,
          processingMode: null,
          editError: error instanceof Error ? error.message : 'Creative mixer failed',
        });
      }
      alert(error instanceof Error ? error.message : 'Creative mixer failed.');
    } finally {
      if (targetContainer) {
        updateImage(targetContainer.id, { isSwapping: false, processingMode: null });
      }
      setIsWorking(false);
      setIsProcessing(false);
      setProcessingTool(null);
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

  const renderGeneratorPanel = () => {
    const isCreativePromptMode = activeTool === 'creative';
    const activePrompt = isCreativePromptMode ? (lastCreativePlanPrompt || creativePrompt) : prompt;
    const activeRefs = isCreativePromptMode ? creativeRefs : generatorRefs;
    const activeModels = isCreativePromptMode ? selectedCreativeModels : selectedGeneratorModels;
    const setActivePrompt = isCreativePromptMode
      ? (value: string) => {
        setLastCreativePlanPrompt('');
        setCreativePrompt(value);
      }
      : setPrompt;
    const setActiveModels = isCreativePromptMode ? setSelectedCreativeModels : setSelectedGeneratorModels;
    const addActiveReferences = isCreativePromptMode ? addCreativeReferences : addGeneratorReferences;
    const submit = isCreativePromptMode ? runCreativeMixer : handleGenerate;
    return (
      <div className={`hud-generator glass-panel ${isCreativePromptMode ? 'hud-generator-creative' : ''}`}>
        <div className="hud-popover-header">
          <span>{isCreativePromptMode ? 'Creative Direction' : 'Iteration Prompt'}</span>
          <button className="hud-icon-button" onClick={() => setPanel(null)} title="Close"><X size={14} /></button>
        </div>
        <textarea
          value={activePrompt}
          onChange={(event) => setActivePrompt(event.target.value)}
          placeholder={isCreativePromptMode ? 'Describe the creative direction, or leave empty and let Theo invent from the canvas...' : 'Leave an iteration note...'}
        />
        <div className="hud-prompt-meta">
          <span>{activePrompt.length}/4900</span>
          {isCreativePromptMode && lastCreativePlanPrompt ? <strong>final prompt sent to PixVerse</strong> : null}
        </div>
        <div className="hud-generator-row">
          <div className="hud-model-toggles" role="group" aria-label="Image models">
            {generatorModelOptions.map((option) => {
              const active = activeModels.includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  className={active ? 'active' : ''}
                  onClick={() => {
                    setActiveModels((current) => {
                      if (current.includes(option.id)) {
                        const next = current.filter(item => item !== option.id);
                        return next.length ? next : [option.id];
                      }
                      return [...current, option.id];
                    });
                  }}
                  title={`${option.label} ${option.detail}`}
                >
                  <span>{option.label}</span>
                  <small>{option.detail}</small>
                </button>
              );
            })}
          </div>
          <div className="hud-generator-tools">
            <label className="glass-button hud-generator-file" title="Attach references">
              <Paperclip size={17} />
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => {
                  void addActiveReferences(event.target.files);
                  event.currentTarget.value = '';
                }}
              />
            </label>
            <span className="hud-generator-ref-count">{activeRefs.length}/{isCreativePromptMode ? 9 : 9}</span>
            <button className="glass-button" type="button" title="AI enhance prompt"><Sparkles size={17} /></button>
            <button className="glass-button" type="button" title="Prompt store"><NotebookPen size={17} /></button>
            <button className="glass-button" type="button" title="Dictate"><Mic size={17} /></button>
            <button className="glass-button" type="button" title="Generation settings"><Settings size={17} /></button>
          </div>
          <button className="hud-generator-ok" disabled={isWorking || (!isCreativePromptMode && !activePrompt.trim())} onClick={submit} title={isCreativePromptMode ? 'Create creative mix' : 'Generate'}>
            {isWorking ? <Loader2 size={18} /> : <Check size={20} />}
          </button>
        </div>
      </div>
    );
  };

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
          <div className="hud-grid-split-group" role="group" aria-label="Split grid">
            <button type="button" title="Split 2x2 grid" disabled={isWorking} onClick={() => void splitSelectedGrid('2x2')}><Grid2X2 size={15} /><span>2x2</span></button>
            <button type="button" title="Split 3x2 grid" disabled={isWorking} onClick={() => void splitSelectedGrid('3x2')}><Grid2X2 size={15} /><span>3x2</span></button>
            <button type="button" title="Split 3x3 grid" disabled={isWorking} onClick={() => void splitSelectedGrid('3x3')}><Grid2X2 size={15} /><span>3x3</span></button>
          </div>
          <span className="hud-context-note">Crop, flip, erase, heal, or split the selected layer.</span>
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

    if (activeTool === 'creative') {
      const creativityIndex = Math.max(0, creativeLevels.findIndex(item => item.id === creativeLevel));
      const creativeBarCount = 12;
      const creativeProgress = Math.max(0, Math.min(1, creativeValue / 100));
      const creativeHue = creativeProgress < 0.5
        ? 46 - creativeProgress * 44
        : 24 - (creativeProgress - 0.5) * 108;
      return (
        <div className="hud-context hud-creative-context glass-panel">
          <button
            className="hud-creative-reset-floating"
            type="button"
            title="Reset creative mixer"
            onClick={() => {
              setCreativeRefs([]);
              setCreativePrompt('');
              setCreativeValue(50);
              setCreativeType('master shot');
              setCreativeGenre('3D animation');
              setSelectedCreativeModels(defaultCreativeModelIds);
              setLastCreativePlanPrompt('');
            }}
          >
            <RotateCcw size={14} />
          </button>
          <div
            className="hud-creative-meter"
            title={creativeLevels[creativityIndex].title}
            style={{
              '--creative-progress': creativeProgress,
              '--creative-hue': creativeHue,
            } as React.CSSProperties}
          >
            <div className="hud-creative-bars" aria-hidden="true">
              {Array.from({ length: creativeBarCount }).map((_, barIndex) => {
                const barFill = Math.max(0, Math.min(1, creativeProgress * creativeBarCount - barIndex));
                return (
                  <i
                    key={barIndex}
                    style={{
                      '--bar-index': barIndex,
                      '--bar-fill': barFill,
                      '--creative-progress': creativeProgress,
                      '--creative-hue': creativeHue,
                    } as React.CSSProperties}
                  />
                );
              })}
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={creativeValue}
              onChange={(event) => setCreativeValue(Number(event.target.value))}
              aria-label="Creativity level"
            />
            <div className="hud-creative-meter-footer">
              <span>Creativity Mixer</span>
              <strong>{creativeLevels[creativityIndex].label}</strong>
            </div>
          </div>
          {renderCreativeOrbit(creativeTypes, creativeType, setCreativeType, 'magenta', 'Type')}
          {renderCreativeOrbit(creativeGenres, creativeGenre, setCreativeGenre, 'blue', 'Genre')}
          <button
            className={`glass-button hud-creative-note-button ${panel === 'generator' ? 'active' : ''}`}
            type="button"
            title="Open creative prompt, models, and references"
            onClick={() => togglePanel('generator')}
          >
            <NotebookPen size={16} />
          </button>
          <button className="glass-button hud-creative-run" type="button" disabled={isWorking} onClick={runCreativeMixer} title="Generate creative mix">
            {isWorking ? <Loader2 className="hud-spin hud-spin-violet" size={16} /> : <Sparkles size={16} />}
            <span>{isWorking ? 'Creating...' : 'Create'}</span>
          </button>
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
        <button title="Add prompt container" onClick={createPromptContainer}><SquarePlus size={18} /></button>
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

function BoxIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m21 8-9-5-9 5 9 5 9-5Z" />
      <path d="M3 8v8l9 5 9-5V8" />
      <path d="M12 13v8" />
    </svg>
  );
}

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
