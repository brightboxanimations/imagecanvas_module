import { create } from 'zustand';

export interface EraserLine {
  points: number[];
  strokeWidth: number;
  hardness: number;
  closed?: boolean;
  fill?: boolean;
  mode?: 'erase' | 'restore';
}

export interface LightSettings {
  type: 'point' | 'softbox' | 'spot';
  color: string;
  intensity: number;
  spread: number;
  angle: number;
}

export interface CanvasLight extends LightSettings {
  id: string;
  x: number;
  y: number;
  targetId?: string;
}

export interface EditReference {
  id: string;
  name: string;
  url: string;
}

export interface CameraGuide {
  cameraX: number;
  cameraY: number;
  targetX: number;
  targetY: number;
  angle: number;
  zoom: number;
  height: 'low' | 'eye' | 'high';
}

export interface PendingEditPreview {
  mode: 'inpaint' | 'camera';
  url: string;
}

export type ResultCategory = 'healed' | 'inpainted' | 'extended' | 'camera' | 'stitched' | 'creative';
export type ProcessingTool = ResultCategory | 'magic-grab' | 'background' | null;

export interface CanvasAsset {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
  category?: ResultCategory;
  createdAt: number;
}

export interface CanvasImage {
  id: string;
  name?: string;
  url: string;
  originalUrl?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  isBackground: boolean;
  groupId?: string;
  flipX?: boolean;
  flipY?: boolean;
  filters: Record<string, any>;
  crop?: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  };
  eraserLines: EraserLine[];
  magicMask?: EraserLine[]; // For Magic Grab purple mask
  magicMaskPreviewUrl?: string;
  magicMaskPreviewStatus?: 'idle' | 'running' | 'ready' | 'error';
  inpaintMask?: EraserLine[];
  inpaintMaskPreviewUrl?: string;
  inpaintMaskPreviewStatus?: 'idle' | 'running' | 'ready' | 'error';
  inpaintPrompt?: string;
  inpaintRefs?: EditReference[];
  cameraGuide?: CameraGuide;
  cameraPrompt?: string;
  cameraRefs?: EditReference[];
  cameraAssistMode?: 'default' | 'ai';
  pendingPreview?: PendingEditPreview;
  pendingResult?: {
    sourceId: string;
    category: ResultCategory;
    library?: 'result' | 'uploaded';
  };
  isPromptContainer?: boolean;
  prompt?: string;
  promptModels?: string[];
  isSwapping?: boolean;
  processingMode?: ProcessingTool;
  editError?: string;
  isHealing?: boolean;
  healingGuideUrl?: string;
  healingError?: string;
  castShadow?: boolean;
  hasReflection?: boolean;
  shadowConfig?: {
    distance: number;
    angle: number;
    blur: number;
    opacity: number;
    skewX: number;
    scaleY: number;
  };
  reflectionConfig?: {
    offsetY: number;
    skewX: number;
    opacity: number;
  };
}

export interface CanvasPage {
  id: string;
  name: string;
  images: CanvasImage[];
  backgroundColor: string;
  backgroundTransparent: boolean;
  createdAt: number;
}

interface CanvasState {
  canvases: CanvasPage[];
  activeCanvasId: string;
  canvasRailWidth: number;
  canvasDragImageId: string | null;
  canvasHoverId: string | null;
  showCanvasOverview: boolean;
  images: CanvasImage[];
  uploadedAssets: CanvasAsset[];
  resultAssets: CanvasAsset[];
  selectedId: string | null;
  selectedIds: string[];
  activeTool: string;
  magicGrabMode: 'auto' | 'paint' | 'erase';
  isProcessing: boolean;
  processingTool: ProcessingTool;
  lightSource: { x: number, y: number };
  showLightGizmo: boolean;
  lightSettings: LightSettings;
  lights: CanvasLight[];
  selectedLightId: string | null;
  backgroundColor: string;
  backgroundTransparent: boolean;
  eraserSize: number;
  eraserHardness: number;
  
  // Actions
  setImages: (images: CanvasImage[]) => void;
  addImage: (image: CanvasImage) => void;
  addUploadedAsset: (asset: CanvasAsset) => void;
  removeUploadedAsset: (id: string) => void;
  addResultAsset: (asset: CanvasAsset) => void;
  removeResultAsset: (id: string) => void;
  updateImage: (id: string, updates: Partial<CanvasImage>) => void;
  removeImage: (id: string) => void;
  duplicateImage: (id: string) => void;
  moveImageLayer: (id: string, toIndex: number) => void;
  setSelectedId: (id: string | null) => void;
  setSelectedIds: (ids: string[]) => void;
  toggleLayerSelection: (id: string) => void;
  clearLayerSelection: () => void;
  groupSelectedImages: () => void;
  ungroupSelectedImages: () => void;
  setActiveTool: (tool: string) => void;
  setMagicGrabMode: (mode: 'auto' | 'paint' | 'erase') => void;
  setIsProcessing: (processing: boolean) => void;
  setProcessingTool: (tool: ProcessingTool) => void;
  setLightSource: (pos: { x: number, y: number }) => void;
  setShowLightGizmo: (show: boolean) => void;
  setLightSettings: (updates: Partial<LightSettings>) => void;
  addLight: (targetId?: string) => void;
  updateLight: (id: string, updates: Partial<CanvasLight>) => void;
  removeLight: (id: string) => void;
  selectLight: (id: string | null) => void;
  resetLights: () => void;
  toggleLightGizmo: () => void;
  setBackgroundColor: (color: string) => void;
  setBackgroundTransparent: (transparent: boolean) => void;
  setEraserSize: (size: number) => void;
  setEraserHardness: (hardness: number) => void;
  addCanvas: () => void;
  removeCanvas: (id: string) => void;
  selectCanvas: (id: string) => void;
  moveCanvas: (id: string, toIndex: number) => void;
  setShowCanvasOverview: (show: boolean) => void;
  setCanvasRailWidth: (width: number) => void;
  setCanvasDragImageId: (id: string | null) => void;
  setCanvasHoverId: (id: string | null) => void;
  moveImageToCanvas: (imageId: string, canvasId: string) => void;
  moveImageFromCanvasToActive: (canvasId: string, imageId: string) => void;
  moveImageBetweenCanvases: (fromCanvasId: string, toCanvasId: string, imageId: string) => void;
}

const WORKSPACE_STORAGE_KEY = 'aisha-image-canvas-workspace-v1';

const makeCanvasPage = (index: number, id = `canvas_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`): CanvasPage => ({
  id,
  name: `Canvas ${index}`,
  images: [],
  backgroundColor: '#ffffff',
  backgroundTransparent: false,
  createdAt: Date.now(),
});

const firstCanvas = makeCanvasPage(1, 'canvas_1');

const isPersistentUrl = (url: string) => {
  if (!url) return false;
  if (url.startsWith('blob:')) return false;
  return true;
};

function prepareCanvasImage(image: CanvasImage): CanvasImage {
  return {
    ...image,
    shadowConfig: image.shadowConfig || { distance: 38, angle: 90, blur: 28, opacity: 0.45, skewX: 0, scaleY: 1 },
    reflectionConfig: image.reflectionConfig || { offsetY: 8, skewX: 0, opacity: 0.26 },
    magicMask: image.magicMask || [],
    inpaintMask: image.inpaintMask || [],
    cameraAssistMode: image.cameraAssistMode || 'default',
  };
}

const prepareCanvasPage = (canvas: CanvasPage): CanvasPage => ({
  ...canvas,
  images: (canvas.images || []).filter((image) => isPersistentUrl(image.url)).map(prepareCanvasImage),
  backgroundColor: canvas.backgroundColor || '#ffffff',
  backgroundTransparent: Boolean(canvas.backgroundTransparent),
});

const loadPersistedWorkspace = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const canvases = Array.isArray(parsed.canvases)
      ? parsed.canvases.map(prepareCanvasPage).filter((canvas: CanvasPage) => canvas.id)
      : [];
    if (!canvases.length) return null;
    const activeCanvasId = canvases.some((canvas: CanvasPage) => canvas.id === parsed.activeCanvasId)
      ? parsed.activeCanvasId
      : canvases[0].id;
    return {
      canvases,
      activeCanvasId,
      canvasRailWidth: Number(parsed.canvasRailWidth) || 116,
      uploadedAssets: Array.isArray(parsed.uploadedAssets)
        ? parsed.uploadedAssets.filter((asset: CanvasAsset) => isPersistentUrl(asset.url))
        : [],
      resultAssets: Array.isArray(parsed.resultAssets)
        ? parsed.resultAssets.filter((asset: CanvasAsset) => isPersistentUrl(asset.url))
        : [],
    };
  } catch {
    return null;
  }
};

const persistedWorkspace = loadPersistedWorkspace();
const initialCanvases: CanvasPage[] = persistedWorkspace?.canvases?.length ? persistedWorkspace.canvases : [firstCanvas];
const initialActiveCanvas = initialCanvases.find((canvas: CanvasPage) => canvas.id === persistedWorkspace?.activeCanvasId) || initialCanvases[0];

const snapshotCanvases = (
  state: Pick<CanvasState, 'canvases' | 'activeCanvasId' | 'images' | 'backgroundColor' | 'backgroundTransparent'>,
  overrides: Partial<Pick<CanvasPage, 'images' | 'backgroundColor' | 'backgroundTransparent'>> = {},
) => {
  const images = overrides.images ?? state.images;
  const backgroundColor = overrides.backgroundColor ?? state.backgroundColor;
  const backgroundTransparent = overrides.backgroundTransparent ?? state.backgroundTransparent;
  return state.canvases.map((canvas) => (
    canvas.id === state.activeCanvasId
      ? { ...canvas, images, backgroundColor, backgroundTransparent }
      : canvas
  ));
};

export const useCanvasStore = create<CanvasState>((set) => ({
  canvases: initialCanvases,
  activeCanvasId: initialActiveCanvas.id,
  canvasRailWidth: persistedWorkspace?.canvasRailWidth || 116,
  canvasDragImageId: null,
  canvasHoverId: null,
  showCanvasOverview: false,
  images: initialActiveCanvas.images,
  uploadedAssets: persistedWorkspace?.uploadedAssets || [],
  resultAssets: persistedWorkspace?.resultAssets || [],
  selectedId: null,
  selectedIds: [],
  activeTool: 'select',
  magicGrabMode: 'auto',
  isProcessing: false,
  processingTool: null,
  lightSource: { x: 640, y: 100 }, // Top center default
  showLightGizmo: false,
  lightSettings: { type: 'softbox', color: '#fff0c8', intensity: 0, spread: 520, angle: 45 },
  lights: [{ id: 'light_key', x: 640, y: 100, type: 'softbox', color: '#fff0c8', intensity: 0, spread: 520, angle: 45 }],
  selectedLightId: 'light_key',
  backgroundColor: '#ffffff',
  backgroundTransparent: false,
  eraserSize: 40,
  eraserHardness: 0,

  setImages: (images) => set((state) => ({
    images,
    canvases: snapshotCanvases(state, { images }),
  })),
  
  addImage: (image) => set((state) => {
    const nextImage = prepareCanvasImage(image);
    const nextImages = [...state.images, nextImage];
    return {
      images: nextImages,
      canvases: snapshotCanvases(state, { images: nextImages }),
      selectedId: image.id,
      selectedIds: [image.id],
    };
  }),

  addUploadedAsset: (asset) => set((state) => ({
    uploadedAssets: state.uploadedAssets.some((item) => item.url === asset.url)
      ? state.uploadedAssets
      : [asset, ...state.uploadedAssets],
  })),

  removeUploadedAsset: (id) => set((state) => ({
    uploadedAssets: state.uploadedAssets.filter((asset) => asset.id !== id),
  })),

  addResultAsset: (asset) => set((state) => ({
    resultAssets: state.resultAssets.some((item) => item.url === asset.url && item.category === asset.category)
      ? state.resultAssets
      : [asset, ...state.resultAssets],
  })),

  removeResultAsset: (id) => set((state) => ({
    resultAssets: state.resultAssets.filter((asset) => asset.id !== id),
  })),
  
  updateImage: (id, updates) => set((state) => {
    const target = state.images.find((img) => img.id === id);
    const groupEffectKeys = [
      'filters',
      'eraserLines',
      'magicMask',
      'magicMaskPreviewUrl',
      'magicMaskPreviewStatus',
      'castShadow',
      'hasReflection',
      'shadowConfig',
      'reflectionConfig',
    ];
    const shouldApplyToGroup = Boolean(
      target?.groupId && groupEffectKeys.some((key) => Object.prototype.hasOwnProperty.call(updates, key)),
    );
    const nextImages = state.images.map((img) => (
        img.id === id || (shouldApplyToGroup && img.groupId === target?.groupId)
          ? { ...img, ...updates }
          : img
      ));
    return {
      images: nextImages,
      canvases: snapshotCanvases(state, { images: nextImages }),
    };
  }),
  
  removeImage: (id) => set((state) => ({
    images: state.images.filter((img) => img.id !== id),
    canvases: snapshotCanvases(state, { images: state.images.filter((img) => img.id !== id) }),
    selectedId: state.selectedId === id ? null : state.selectedId,
    selectedIds: state.selectedIds.filter(selected => selected !== id),
  })),

  duplicateImage: (id) => set((state) => {
    const source = state.images.find((img) => img.id === id);
    if (!source) return state;
    const duplicate: CanvasImage = {
      ...source,
      id: `img_${Date.now()}_copy`,
      name: `${source.name || 'Layer'} copy`,
      x: source.x + 36,
      y: source.y + 36,
      groupId: undefined,
      eraserLines: [...(source.eraserLines || [])],
      magicMask: [],
      magicMaskPreviewUrl: undefined,
      magicMaskPreviewStatus: 'idle',
      inpaintMask: [],
      inpaintMaskPreviewUrl: undefined,
      inpaintMaskPreviewStatus: 'idle',
      pendingPreview: undefined,
      pendingResult: undefined,
      isSwapping: false,
      processingMode: null,
      editError: undefined,
      filters: { ...(source.filters || {}) },
      shadowConfig: { ...(source.shadowConfig || { distance: 38, angle: 90, blur: 28, opacity: 0.45, skewX: 0, scaleY: 1 }) },
      reflectionConfig: { ...(source.reflectionConfig || { offsetY: 8, skewX: 0, opacity: 0.26 }) },
    };
    const nextImages = [...state.images, duplicate];
    return {
      images: nextImages,
      canvases: snapshotCanvases(state, { images: nextImages }),
      selectedId: duplicate.id,
      selectedIds: [duplicate.id],
    };
  }),

  moveImageLayer: (id, toIndex) => set((state) => {
    const fromIndex = state.images.findIndex((img) => img.id === id);
    if (fromIndex < 0) return state;
    const next = [...state.images];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, moved);
    return { images: next, canvases: snapshotCanvases(state, { images: next }) };
  }),
  
  setSelectedId: (id) => set({ selectedId: id, selectedIds: id ? [id] : [] }),
  setSelectedIds: (ids) => set({ selectedIds: ids, selectedId: ids[ids.length - 1] || null }),
  toggleLayerSelection: (id) => set((state) => {
    const selectedIds = state.selectedIds.includes(id)
      ? state.selectedIds.filter(selected => selected !== id)
      : [...state.selectedIds, id];
    return {
      selectedIds,
      selectedId: selectedIds[selectedIds.length - 1] || null,
    };
  }),
  clearLayerSelection: () => set({ selectedIds: [], selectedId: null }),
  groupSelectedImages: () => set((state) => {
    const ids = state.selectedIds.length > 1 ? state.selectedIds : state.selectedId ? [state.selectedId] : [];
    if (ids.length < 2) return state;
    const groupId = `group_${Date.now()}`;
    const nextImages = state.images.map((img) => ids.includes(img.id) ? { ...img, groupId } : img);
    return {
      images: nextImages,
      canvases: snapshotCanvases(state, { images: nextImages }),
      lights: state.lights.map((light) => ids.includes(String(light.targetId)) ? { ...light, targetId: groupId } : light),
      selectedId: ids[0],
      selectedIds: ids,
    };
  }),
  ungroupSelectedImages: () => set((state) => {
    const selected = state.selectedId ? state.images.find((img) => img.id === state.selectedId) : null;
    const targetGroupId = selected?.groupId;
    const ids = state.selectedIds;
    const nextImages = state.images.map((img) => (
      (targetGroupId && img.groupId === targetGroupId) || ids.includes(img.id)
        ? { ...img, groupId: undefined }
        : img
    ));
    return {
      images: nextImages,
      canvases: snapshotCanvases(state, { images: nextImages }),
      lights: state.lights.map((light) => (
        targetGroupId && light.targetId === targetGroupId
          ? { ...light, targetId: state.selectedId || ids[0] }
          : light
      )),
      selectedIds: state.selectedId ? [state.selectedId] : [],
    };
  }),
  setActiveTool: (tool) => set({ activeTool: tool }),
  setMagicGrabMode: (mode) => set({ magicGrabMode: mode }),
  setIsProcessing: (processing) => set({ isProcessing: processing }),
  setProcessingTool: (tool) => set({ processingTool: tool }),
  setLightSource: (pos) => set((state) => ({
    lightSource: pos,
    lights: state.lights.map((light) => light.id === (state.selectedLightId || state.lights[0]?.id) ? { ...light, ...pos } : light),
  })),
  setShowLightGizmo: (show) => set({ showLightGizmo: show }),
  setLightSettings: (updates) => set((state) => ({
    lightSettings: { ...state.lightSettings, ...updates },
    lights: state.lights.map((light) => light.id === (state.selectedLightId || state.lights[0]?.id) ? { ...light, ...updates } : light),
  })),
  addLight: (targetId) => set((state) => {
    const selectedImage = state.selectedId ? state.images.find((image) => image.id === state.selectedId) : null;
    const resolvedTargetId = targetId || selectedImage?.groupId || selectedImage?.id;
    const targetLightCount = resolvedTargetId
      ? state.lights.filter((light) => light.targetId === resolvedTargetId).length
      : state.lights.length;
    if (targetLightCount >= 5) return state;
    const nextIndex = targetLightCount + 1;
    const light = {
      id: `light_${Date.now()}`,
      x: 520 + nextIndex * 70,
      y: 110 + nextIndex * 26,
      type: 'softbox' as const,
      color: '#fff0c8',
      intensity: 0.35,
      spread: 500,
      angle: 45,
      targetId: resolvedTargetId,
    };
    return {
      lights: [...state.lights, light],
      selectedLightId: light.id,
      lightSource: { x: light.x, y: light.y },
      lightSettings: { type: light.type, color: light.color, intensity: light.intensity, spread: light.spread, angle: light.angle },
      showLightGizmo: true,
      activeTool: 'light',
    };
  }),
  updateLight: (id, updates) => set((state) => {
    const lights = state.lights.map((light) => light.id === id ? { ...light, ...updates } : light);
    const selected = lights.find((light) => light.id === (state.selectedLightId || id)) || lights[0];
    return {
      lights,
      lightSource: selected ? { x: selected.x, y: selected.y } : state.lightSource,
      lightSettings: selected
        ? { type: selected.type, color: selected.color, intensity: selected.intensity, spread: selected.spread, angle: selected.angle }
        : state.lightSettings,
    };
  }),
  removeLight: (id) => set((state) => {
    const removed = state.lights.find((light) => light.id === id);
    const lights = state.lights.filter((light) => light.id !== id);
    const selected = lights.find((light) => light.targetId === removed?.targetId) || lights[0] || null;
    return {
      lights,
      selectedLightId: selected?.id || null,
      lightSource: selected ? { x: selected.x, y: selected.y } : state.lightSource,
      lightSettings: selected
        ? { type: selected.type, color: selected.color, intensity: selected.intensity, spread: selected.spread, angle: selected.angle }
        : state.lightSettings,
    };
  }),
  selectLight: (id) => set((state) => {
    const selected = state.lights.find((light) => light.id === id);
    if (!selected) return { selectedLightId: id };
    return {
      selectedLightId: id,
      lightSource: { x: selected.x, y: selected.y },
      lightSettings: { type: selected.type, color: selected.color, intensity: selected.intensity, spread: selected.spread, angle: selected.angle },
    };
  }),
  resetLights: () => set((state) => {
    const selectedImage = state.selectedId ? state.images.find((image) => image.id === state.selectedId) : null;
    const targetId = selectedImage?.groupId || selectedImage?.id;
    const resetLight = {
      id: `light_${Date.now()}_reset`,
      x: 640,
      y: 100,
      type: 'softbox' as const,
      color: '#fff0c8',
      intensity: 0,
      spread: 520,
      angle: 45,
      targetId,
    };
    const lights = targetId
      ? [...state.lights.filter((light) => light.targetId !== targetId), resetLight]
      : [resetLight];
    return {
      lights,
      selectedLightId: resetLight.id,
      lightSource: { x: resetLight.x, y: resetLight.y },
      lightSettings: { type: resetLight.type, color: resetLight.color, intensity: resetLight.intensity, spread: resetLight.spread, angle: resetLight.angle },
      showLightGizmo: true,
      activeTool: 'light',
    };
  }),
  toggleLightGizmo: () => set((state) => ({ showLightGizmo: !state.showLightGizmo })),
  setBackgroundColor: (color) => set((state) => ({
    backgroundColor: color,
    backgroundTransparent: false,
    canvases: snapshotCanvases(state, { backgroundColor: color, backgroundTransparent: false }),
  })),
  setBackgroundTransparent: (transparent) => set((state) => ({
    backgroundTransparent: transparent,
    canvases: snapshotCanvases(state, { backgroundTransparent: transparent }),
  })),
  setEraserSize: (size) => set({ eraserSize: size }),
  setEraserHardness: (hardness) => set({ eraserHardness: hardness }),
  addCanvas: () => set((state) => {
    const canvases = snapshotCanvases(state);
    if (canvases.length >= 50) return { canvases };
    const nextCanvas = makeCanvasPage(canvases.length + 1);
    return {
      canvases: [...canvases, nextCanvas],
      activeCanvasId: nextCanvas.id,
      images: nextCanvas.images,
      backgroundColor: nextCanvas.backgroundColor,
      backgroundTransparent: nextCanvas.backgroundTransparent,
      selectedId: null,
      selectedIds: [],
      activeTool: 'select',
      showLightGizmo: false,
    };
  }),
  removeCanvas: (id) => set((state) => {
    const canvases = snapshotCanvases(state);
    if (canvases.length <= 1) return { canvases };
    const removeIndex = canvases.findIndex((canvas) => canvas.id === id);
    if (removeIndex < 0) return { canvases };
    const nextCanvases = canvases.filter((canvas) => canvas.id !== id);
    if (state.activeCanvasId !== id) return { canvases: nextCanvases };
    const nextActive = nextCanvases[Math.max(0, removeIndex - 1)] || nextCanvases[0];
    return {
      canvases: nextCanvases,
      activeCanvasId: nextActive.id,
      images: nextActive.images,
      backgroundColor: nextActive.backgroundColor,
      backgroundTransparent: nextActive.backgroundTransparent,
      selectedId: null,
      selectedIds: [],
      activeTool: 'select',
      showLightGizmo: false,
    };
  }),
  selectCanvas: (id) => set((state) => {
    const canvases = snapshotCanvases(state);
    const nextCanvas = canvases.find((canvas) => canvas.id === id);
    if (!nextCanvas) return { canvases };
    if (nextCanvas.id === state.activeCanvasId) return { canvases };
    return {
      canvases,
      activeCanvasId: nextCanvas.id,
      images: nextCanvas.images,
      backgroundColor: nextCanvas.backgroundColor,
      backgroundTransparent: nextCanvas.backgroundTransparent,
      selectedId: null,
      selectedIds: [],
      activeTool: 'select',
      showLightGizmo: false,
    };
  }),
  moveCanvas: (id, toIndex) => set((state) => {
    const canvases = snapshotCanvases(state);
    const fromIndex = canvases.findIndex((canvas) => canvas.id === id);
    if (fromIndex < 0) return { canvases };
    const nextCanvases = [...canvases];
    const [moved] = nextCanvases.splice(fromIndex, 1);
    nextCanvases.splice(Math.max(0, Math.min(toIndex, nextCanvases.length)), 0, moved);
    return { canvases: nextCanvases };
  }),
  setShowCanvasOverview: (show) => set({ showCanvasOverview: show }),
  setCanvasRailWidth: (width) => set({ canvasRailWidth: Math.max(88, Math.min(300, width)) }),
  setCanvasDragImageId: (id) => set({ canvasDragImageId: id }),
  setCanvasHoverId: (id) => set({ canvasHoverId: id }),
  moveImageToCanvas: (imageId, canvasId) => set((state) => {
    if (canvasId === state.activeCanvasId) return state;
    const image = state.images.find((item) => item.id === imageId);
    if (!image) return state;
    const nextActiveImages = state.images.filter((item) => item.id !== imageId);
    const nextCanvases = state.canvases.map((canvas) => {
      if (canvas.id === state.activeCanvasId) {
        return {
          ...canvas,
          images: nextActiveImages,
          backgroundColor: state.backgroundColor,
          backgroundTransparent: state.backgroundTransparent,
        };
      }
      if (canvas.id === canvasId) return { ...canvas, images: [...canvas.images, image] };
      return canvas;
    });
    return {
      images: nextActiveImages,
      canvases: nextCanvases,
      selectedId: state.selectedId === imageId ? null : state.selectedId,
      selectedIds: state.selectedIds.filter((selected) => selected !== imageId),
      canvasDragImageId: null,
      canvasHoverId: null,
    };
  }),
  moveImageFromCanvasToActive: (canvasId, imageId) => set((state) => {
    if (canvasId === state.activeCanvasId) return state;
    const sourceCanvas = state.canvases.find((canvas) => canvas.id === canvasId);
    const image = sourceCanvas?.images.find((item) => item.id === imageId);
    if (!sourceCanvas || !image) return state;
    const nextImages = [...state.images, image];
    const nextCanvases = state.canvases.map((canvas) => {
      if (canvas.id === state.activeCanvasId) {
        return {
          ...canvas,
          images: nextImages,
          backgroundColor: state.backgroundColor,
          backgroundTransparent: state.backgroundTransparent,
        };
      }
      if (canvas.id === canvasId) {
        return { ...canvas, images: canvas.images.filter((item) => item.id !== imageId) };
      }
      return canvas;
    });
    return {
      images: nextImages,
      canvases: nextCanvases,
      selectedId: image.id,
      selectedIds: [image.id],
      activeTool: 'select',
    };
  }),
  moveImageBetweenCanvases: (fromCanvasId, toCanvasId, imageId) => set((state) => {
    if (fromCanvasId === toCanvasId) return state;
    const canvases = snapshotCanvases(state);
    const sourceCanvas = canvases.find((canvas) => canvas.id === fromCanvasId);
    const moved = sourceCanvas?.images.find((item) => item.id === imageId);
    if (!sourceCanvas || !moved) return { canvases };
    const nextCanvases = canvases.map((canvas) => {
      if (canvas.id === fromCanvasId) return { ...canvas, images: canvas.images.filter((item) => item.id !== imageId) };
      if (canvas.id === toCanvasId) return { ...canvas, images: [...canvas.images, moved] };
      return canvas;
    });
    const activeCanvas = nextCanvases.find((canvas) => canvas.id === state.activeCanvasId);
    return {
      canvases: nextCanvases,
      images: activeCanvas?.images || state.images,
      selectedId: state.selectedId === imageId ? null : state.selectedId,
      selectedIds: state.selectedIds.filter((selected) => selected !== imageId),
      canvasDragImageId: null,
      canvasHoverId: null,
    };
  }),
}));

if (typeof window !== 'undefined') {
  let persistTimer = 0;
  useCanvasStore.subscribe((state) => {
    window.clearTimeout(persistTimer);
    persistTimer = window.setTimeout(() => {
      const canvases = snapshotCanvases(state).map((canvas) => ({
        ...canvas,
        images: canvas.images.filter((image) => isPersistentUrl(image.url)),
      }));
      const payload = {
        version: 1,
        canvases,
        activeCanvasId: state.activeCanvasId,
        canvasRailWidth: state.canvasRailWidth,
        uploadedAssets: state.uploadedAssets.filter((asset) => isPersistentUrl(asset.url)),
        resultAssets: state.resultAssets.filter((asset) => isPersistentUrl(asset.url)),
      };
      try {
        window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
      } catch (error) {
        console.warn('Canvas workspace persistence skipped:', error);
      }
    }, 220);
  });
}
