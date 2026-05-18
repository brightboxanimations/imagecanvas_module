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

export type ResultCategory = 'healed' | 'inpainted' | 'extended' | 'camera' | 'stitched';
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
  };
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

interface CanvasState {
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
}

export const useCanvasStore = create<CanvasState>((set) => ({
  images: [],
  uploadedAssets: [],
  resultAssets: [],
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

  setImages: (images) => set({ images }),
  
  addImage: (image) => set((state) => ({ 
    images: [...state.images, {
      ...image,
      shadowConfig: { distance: 38, angle: 90, blur: 28, opacity: 0.45, skewX: 0, scaleY: 1 },
      reflectionConfig: { offsetY: 8, skewX: 0, opacity: 0.26 },
      magicMask: [],
      inpaintMask: [],
      cameraAssistMode: image.cameraAssistMode || 'default',
    }],
    selectedId: image.id,
    selectedIds: [image.id],
  })),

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
    return {
      images: state.images.map((img) => (
        img.id === id || (shouldApplyToGroup && img.groupId === target?.groupId)
          ? { ...img, ...updates }
          : img
      )),
    };
  }),
  
  removeImage: (id) => set((state) => ({
    images: state.images.filter((img) => img.id !== id),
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
    return { images: [...state.images, duplicate], selectedId: duplicate.id, selectedIds: [duplicate.id] };
  }),

  moveImageLayer: (id, toIndex) => set((state) => {
    const fromIndex = state.images.findIndex((img) => img.id === id);
    if (fromIndex < 0) return state;
    const next = [...state.images];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, moved);
    return { images: next };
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
    return {
      images: state.images.map((img) => ids.includes(img.id) ? { ...img, groupId } : img),
      lights: state.lights.map((light) => ids.includes(String(light.targetId)) ? { ...light, targetId: groupId } : light),
      selectedId: ids[0],
      selectedIds: ids,
    };
  }),
  ungroupSelectedImages: () => set((state) => {
    const selected = state.selectedId ? state.images.find((img) => img.id === state.selectedId) : null;
    const targetGroupId = selected?.groupId;
    const ids = state.selectedIds;
    return {
      images: state.images.map((img) => (
        (targetGroupId && img.groupId === targetGroupId) || ids.includes(img.id)
          ? { ...img, groupId: undefined }
          : img
      )),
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
  setBackgroundColor: (color) => set({ backgroundColor: color, backgroundTransparent: false }),
  setBackgroundTransparent: (transparent) => set({ backgroundTransparent: transparent }),
  setEraserSize: (size) => set({ eraserSize: size }),
  setEraserHardness: (hardness) => set({ eraserHardness: hardness }),
}));
