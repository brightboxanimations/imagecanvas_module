import React, { useRef, useEffect, useState } from 'react';
import { Stage, Layer, Image as KonvaImage, Transformer, Group, Line, Circle, Rect, Text } from 'react-konva';
import { Combine, Sparkles } from 'lucide-react';
import { useCanvasStore, CanvasImage, CameraGuide } from '../store/useCanvasStore';
import { INPAINT_BLUE, previewMagicGrabSelection } from '../services/magicGrab';
import { loadImageElement, saveImageFileToServer } from '../services/fileUpload';
import { cleanGeneratedLayerState } from '../services/layerState';

const hexToRgb = (hex: string) => {
  const cleaned = hex.replace('#', '');
  const value = parseInt(cleaned.length === 3
    ? cleaned.split('').map(char => char + char).join('')
    : cleaned, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const clamp = (value: number, min = 0, max = 255) => Math.max(min, Math.min(max, value));

const makeDefaultCameraGuide = (image: Pick<CanvasImage, 'width' | 'height'>): CameraGuide => ({
  cameraX: image.width * 0.18,
  cameraY: image.height * 0.18,
  targetX: image.width * 0.58,
  targetY: image.height * 0.52,
  angle: 0,
  zoom: 0,
  height: 'eye',
});

const creativeShapes = Array.from({ length: 24 }, (_, index) => ({
  id: index,
  left: 7 + ((index * 37) % 86),
  top: 8 + ((index * 29) % 78),
  size: 10 + ((index * 11) % 32),
  delay: `${(index % 8) * -0.42}s`,
  duration: `${5.4 + (index % 6) * 0.58}s`,
  hue: (index * 47) % 360,
  shape: index % 3,
}));

const clampGuidePoint = (image: Pick<CanvasImage, 'width' | 'height'>, x: number, y: number) => ({
  x: Math.max(0, Math.min(image.width, x)),
  y: Math.max(0, Math.min(image.height, y)),
});

const numericFilter = (filters: Record<string, any>, key: string, fallback = 0) => {
  const value = Number(filters[key]);
  return Number.isFinite(value) ? value : fallback;
};

const hasPixelAdjustments = (filters: Record<string, any>) => {
  const keys = [
    'temperature',
    'tint',
    'brightness',
    'contrast',
    'highlights',
    'shadows',
    'whites',
    'blacks',
    'blackPoint',
    'vibrance',
    'saturation',
    'sharpness',
    'clarity',
    'vignette',
    'focusBlur',
    'blackWhite',
    'invert',
    'tintStrength',
  ];
  return keys.some(key => {
    if (key === 'blackWhite' || key === 'invert') return Boolean(filters[key]);
    return Math.abs(numericFilter(filters, key)) > 0.001;
  });
};

const hasColorAdjustments = (filters: Record<string, any>) => {
  const colorKeys = [
    'temperature',
    'tint',
    'brightness',
    'contrast',
    'highlights',
    'shadows',
    'whites',
    'blacks',
    'blackPoint',
    'vibrance',
    'saturation',
    'sharpness',
    'clarity',
    'vignette',
    'blackWhite',
    'invert',
    'tintStrength',
  ];
  return colorKeys.some(key => {
    if (key === 'blackWhite' || key === 'invert') return Boolean(filters[key]);
    return Math.abs(numericFilter(filters, key)) > 0.001;
  });
};

const applyImageAdjustments = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  filters: Record<string, any>,
) => {
  if (!hasColorAdjustments(filters)) return;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const temperature = numericFilter(filters, 'temperature');
  const tint = numericFilter(filters, 'tint');
  const brightness = numericFilter(filters, 'brightness');
  const contrast = numericFilter(filters, 'contrast');
  const highlights = numericFilter(filters, 'highlights');
  const shadows = numericFilter(filters, 'shadows');
  const whites = numericFilter(filters, 'whites');
  const blacks = numericFilter(filters, 'blacks');
  const blackPoint = numericFilter(filters, 'blackPoint');
  const saturation = numericFilter(filters, 'saturation');
  const vibrance = numericFilter(filters, 'vibrance');
  const sharpness = numericFilter(filters, 'sharpness');
  const clarity = numericFilter(filters, 'clarity');
  const vignette = numericFilter(filters, 'vignette');
  const tintStrength = numericFilter(filters, 'tintStrength');
  const tintColor = hexToRgb(String(filters.tintColor || '#f8d978'));
  const contrast255 = contrast * 2.55;
  const contrastFactor = (259 * (contrast255 + 255)) / (255 * (259 - contrast255 || 1));
  const blackLift = Math.max(0, blackPoint) * 1.9;
  const invBlackRange = 255 / Math.max(1, 255 - blackLift);
  const cx = width / 2;
  const cy = height / 2;
  const maxDistance = Math.hypot(cx, cy);

  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] < 2) continue;
    let r = data[offset];
    let g = data[offset + 1];
    let b = data[offset + 2];
    let lum = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;

    r += temperature * 1.18 + tint * 0.28;
    g += -Math.abs(temperature) * 0.08 - tint * 0.42;
    b += -temperature * 1.05 + tint * 0.24;
    r += brightness * 2.15;
    g += brightness * 2.15;
    b += brightness * 2.15;

    const highWeight = Math.max(0, (lum - 0.52) / 0.48);
    const shadowWeight = Math.max(0, (0.48 - lum) / 0.48);
    const whiteWeight = Math.max(0, (lum - 0.76) / 0.24);
    const blackWeight = Math.max(0, (0.24 - lum) / 0.24);
    const midWeight = Math.max(0, 1 - Math.abs(lum - 0.5) * 2);
    const toneDelta = highlights * highWeight * 1.8
      + shadows * shadowWeight * 1.8
      + whites * whiteWeight * 2.1
      + blacks * blackWeight * 2.1
      + clarity * midWeight * 0.85;
    r += toneDelta;
    g += toneDelta;
    b += toneDelta;

    if (blackLift > 0) {
      r = (r - blackLift) * invBlackRange;
      g = (g - blackLift) * invBlackRange;
      b = (b - blackLift) * invBlackRange;
    }

    r = (r - 128) * contrastFactor + 128;
    g = (g - 128) * contrastFactor + 128;
    b = (b - 128) * contrastFactor + 128;

    lum = (r * 0.2126 + g * 0.7152 + b * 0.0722);
    if (sharpness !== 0) {
      const edgePop = 1 + sharpness / 240;
      r = lum + (r - lum) * edgePop;
      g = lum + (g - lum) * edgePop;
      b = lum + (b - lum) * edgePop;
    }
    const maxChannel = Math.max(r, g, b);
    const minChannel = Math.min(r, g, b);
    const currentSat = maxChannel - minChannel;
    const satAmount = saturation / 100;
    const vibAmount = (vibrance / 100) * (1 - Math.min(1, currentSat / 128));
    const chromaMix = 1 + satAmount + vibAmount;
    r = lum + (r - lum) * chromaMix;
    g = lum + (g - lum) * chromaMix;
    b = lum + (b - lum) * chromaMix;

    if (filters.blackWhite) {
      const gray = r * 0.2126 + g * 0.7152 + b * 0.0722;
      r = gray;
      g = gray;
      b = gray;
    }

    if (tintStrength > 0) {
      const amount = Math.min(1, tintStrength / 100);
      r = r * (1 - amount) + tintColor[0] * amount;
      g = g * (1 - amount) + tintColor[1] * amount;
      b = b * (1 - amount) + tintColor[2] * amount;
    }

    if (filters.invert) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }

    if (vignette > 0) {
      const pixel = offset / 4;
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      const distance = Math.hypot(x - cx, y - cy) / maxDistance;
      const vignetteAmount = Math.pow(Math.max(0, distance - 0.36) / 0.64, 1.7) * (vignette / 100) * 0.72;
      r *= 1 - vignetteAmount;
      g *= 1 - vignetteAmount;
      b *= 1 - vignetteAmount;
    }

    data[offset] = clamp(r);
    data[offset + 1] = clamp(g);
    data[offset + 2] = clamp(b);
  }
  ctx.putImageData(imageData, 0, 0);
};

const URLImage = ({ image }: { image: CanvasImage }) => {
  const [imgElement, setImgElement] = useState<HTMLImageElement | null>(null);
  const [renderElement, setRenderElement] = useState<HTMLImageElement | null>(null);
  const [focusMaskElement, setFocusMaskElement] = useState<HTMLImageElement | null>(null);
  const [magicPreviewElement, setMagicPreviewElement] = useState<HTMLImageElement | null>(null);
  const [inpaintPreviewElement, setInpaintPreviewElement] = useState<HTMLImageElement | null>(null);
  const {
    images,
    setImages,
    selectedId,
    selectedIds,
    setSelectedId,
    setSelectedIds,
    toggleLayerSelection,
    duplicateImage,
    removeImage,
    addResultAsset,
    addUploadedAsset,
    activeTool,
    updateImage,
    lights,
    canvasHoverId,
    setCanvasDragImageId,
    setCanvasHoverId,
    moveImageToCanvas,
  } = useCanvasStore();
  const [isHovered, setIsHovered] = useState(false);
  const [workingTick, setWorkingTick] = useState(0);
  const groupRef = useRef<any>(null);
  const imageRef = useRef<any>(null);
  const groupDragRef = useRef<null | {
    pointerX: number;
    pointerY: number;
    positions: Record<string, { x: number; y: number }>;
  }>(null);
  const activeFilters = image.filters || {};
  const filtersSignature = JSON.stringify(activeFilters);
  const activeProcessingMode = image.processingMode || (image.isHealing ? 'healed' : image.isSwapping ? 'inpainted' : null);
  const workingAccent = activeProcessingMode === 'camera'
    ? { stroke: 'rgba(236, 72, 153, 0.92)', glow: '#ec4899', fill: '#ffd5ef', label: 'GENERATING' }
    : activeProcessingMode === 'stitched'
      ? { stroke: 'rgba(52, 211, 153, 0.92)', glow: '#34d399', fill: '#d7ffee', label: 'STITCHING' }
      : activeProcessingMode === 'healed'
        ? { stroke: 'rgba(217, 160, 255, 0.92)', glow: '#d9a0ff', fill: '#f4ddff', label: 'HEALING' }
        : { stroke: 'rgba(125, 211, 252, 0.92)', glow: '#7dd3fc', fill: '#d8f4ff', label: 'GENERATING' };

  useEffect(() => {
    if (!image.isHealing && !image.isSwapping) return;
    let frame = 0;
    let mounted = true;
    const animate = () => {
      if (!mounted) return;
      setWorkingTick(tick => (tick + 6) % 360);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => {
      mounted = false;
      cancelAnimationFrame(frame);
    };
  }, [image.isHealing, image.isSwapping]);
  const renderLightTargetId = image.groupId || image.id;
  const activeLightsForImage = lights.filter(light => light.intensity > 0 && light.targetId === renderLightTargetId);
  const activeLightsSignature = JSON.stringify(activeLightsForImage);

  useEffect(() => {
    const img = new window.Image();
    img.crossOrigin = 'Anonymous';
    img.src = image.url;
    img.onload = () => {
      setImgElement(img);
    };
  }, [image.url]);

  useEffect(() => {
    const maskUrl = activeFilters.focusMaskUrl;
    if (!maskUrl) {
      setFocusMaskElement(null);
      return;
    }
    const mask = new window.Image();
    mask.crossOrigin = 'Anonymous';
    mask.onload = () => setFocusMaskElement(mask);
    mask.onerror = () => setFocusMaskElement(null);
    mask.src = maskUrl;
  }, [activeFilters.focusMaskUrl]);

  useEffect(() => {
    if (!image.magicMaskPreviewUrl) {
      setMagicPreviewElement(null);
      return;
    }
    const preview = new window.Image();
    preview.crossOrigin = 'Anonymous';
    preview.onload = () => setMagicPreviewElement(preview);
    preview.onerror = () => setMagicPreviewElement(null);
    preview.src = image.magicMaskPreviewUrl;
  }, [image.magicMaskPreviewUrl]);

  useEffect(() => {
    if (!image.inpaintMaskPreviewUrl) {
      setInpaintPreviewElement(null);
      return;
    }
    const preview = new window.Image();
    preview.crossOrigin = 'Anonymous';
    preview.onload = () => setInpaintPreviewElement(preview);
    preview.onerror = () => setInpaintPreviewElement(null);
    preview.src = image.inpaintMaskPreviewUrl;
  }, [image.inpaintMaskPreviewUrl]);

  useEffect(() => {
    if (!imgElement) return;

    const naturalWidth = imgElement.naturalWidth || imgElement.width;
    const naturalHeight = imgElement.naturalHeight || imgElement.height;
    const maxLivePixels = 900_000;
    const liveScale = Math.min(1, Math.sqrt(maxLivePixels / Math.max(1, naturalWidth * naturalHeight)));
    const renderWidth = Math.max(1, Math.round(naturalWidth * liveScale));
    const renderHeight = Math.max(1, Math.round(naturalHeight * liveScale));
    const hasMaskStrokes = image.eraserLines?.length > 0;
    const shouldApplyLight = activeLightsForImage.length > 0;
    const shouldApplyAdjustments = hasPixelAdjustments(activeFilters);
    const focusMode = activeFilters.focusMode || 'all';
    const focusBlur = Math.max(0, numericFilter(activeFilters, 'focusBlur'));
    const shouldApplyMaskedFocus = focusBlur > 0 && focusMode !== 'all' && Boolean(focusMaskElement);

    if (!hasMaskStrokes && !shouldApplyLight && !shouldApplyAdjustments) {
      setRenderElement(imgElement);
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = renderWidth;
    canvas.height = renderHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (focusBlur > 0 && (focusMode === 'all' || (focusMode !== 'all' && !focusMaskElement))) {
      ctx.filter = `blur(${Math.min(32, focusBlur) * liveScale}px)`;
    }
    ctx.drawImage(imgElement, 0, 0, renderWidth, renderHeight);
    ctx.filter = 'none';

    if (shouldApplyMaskedFocus && focusMaskElement) {
      const sharp = ctx.getImageData(0, 0, renderWidth, renderHeight);
      const blurredCanvas = document.createElement('canvas');
      blurredCanvas.width = renderWidth;
      blurredCanvas.height = renderHeight;
      const blurredCtx = blurredCanvas.getContext('2d');
      if (!blurredCtx) return;
      blurredCtx.filter = `blur(${Math.min(32, focusBlur) * liveScale}px)`;
      blurredCtx.drawImage(imgElement, 0, 0, renderWidth, renderHeight);
      blurredCtx.filter = 'none';
      const blurred = blurredCtx.getImageData(0, 0, renderWidth, renderHeight);

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = renderWidth;
      maskCanvas.height = renderHeight;
      const maskCtx = maskCanvas.getContext('2d');
      if (!maskCtx) return;
      maskCtx.drawImage(focusMaskElement, 0, 0, renderWidth, renderHeight);
      const mask = maskCtx.getImageData(0, 0, renderWidth, renderHeight);
      const output = ctx.createImageData(renderWidth, renderHeight);
      for (let offset = 0; offset < output.data.length; offset += 4) {
        const foreground = mask.data[offset] / 255;
        const sharpWeight = focusMode === 'background' ? foreground : 1 - foreground;
        const blurWeight = 1 - sharpWeight;
        output.data[offset] = sharp.data[offset] * sharpWeight + blurred.data[offset] * blurWeight;
        output.data[offset + 1] = sharp.data[offset + 1] * sharpWeight + blurred.data[offset + 1] * blurWeight;
        output.data[offset + 2] = sharp.data[offset + 2] * sharpWeight + blurred.data[offset + 2] * blurWeight;
        output.data[offset + 3] = sharp.data[offset + 3];
      }
      ctx.putImageData(output, 0, 0);
    }

    if (hasMaskStrokes) {
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = renderWidth;
      maskCanvas.height = renderHeight;
      const maskCtx = maskCanvas.getContext('2d');
      if (!maskCtx) return;
      maskCtx.fillStyle = 'white';
      maskCtx.fillRect(0, 0, renderWidth, renderHeight);
      maskCtx.lineCap = 'round';
      maskCtx.lineJoin = 'round';
      const scaleX = renderWidth / image.width;
      const scaleY = renderHeight / image.height;

      image.eraserLines.forEach(line => {
        const points = line.points;
        if (points.length < 2) return;
        maskCtx.globalCompositeOperation = line.mode === 'restore' ? 'source-over' : 'destination-out';
        maskCtx.strokeStyle = 'white';
        maskCtx.fillStyle = 'white';
        maskCtx.lineWidth = Math.max(1, line.strokeWidth * ((scaleX + scaleY) / 2));
        if (points.length === 2) {
          maskCtx.beginPath();
          maskCtx.arc(points[0] * scaleX, points[1] * scaleY, maskCtx.lineWidth / 2, 0, Math.PI * 2);
          maskCtx.fill();
          return;
        }
        maskCtx.beginPath();
        maskCtx.moveTo(points[0] * scaleX, points[1] * scaleY);
        for (let i = 2; i < points.length; i += 2) {
          maskCtx.lineTo(points[i] * scaleX, points[i + 1] * scaleY);
        }
        if (line.closed) {
          maskCtx.closePath();
          if (line.fill) maskCtx.fill();
        }
        maskCtx.stroke();
      });

      const output = ctx.getImageData(0, 0, renderWidth, renderHeight);
      const mask = maskCtx.getImageData(0, 0, renderWidth, renderHeight);
      for (let i = 0; i < output.data.length; i += 4) {
        output.data[i + 3] = Math.round(output.data[i + 3] * (mask.data[i] / 255));
      }
      ctx.putImageData(output, 0, 0);
    }

    if (shouldApplyLight) {
      const output = ctx.getImageData(0, 0, renderWidth, renderHeight);
      const data = output.data;
      const scaledLights = activeLightsForImage.map(light => {
        const [lr, lg, lb] = hexToRgb(light.color);
        const naturalScale = (renderWidth / image.width + renderHeight / image.height) / 2;
        const baseSpread = Math.max(40, light.spread * naturalScale);
        return {
          type: light.type,
          lr,
          lg,
          lb,
          x: (light.x - image.x) * (renderWidth / image.width),
          y: (light.y - image.y) * (renderHeight / image.height),
          spread: light.type === 'softbox' ? baseSpread * 1.25 : light.type === 'spot' ? baseSpread * 0.72 : baseSpread,
          intensity: light.type === 'softbox' ? light.intensity * 0.72 : light.type === 'spot' ? light.intensity * 1.35 : light.intensity,
          angle: light.angle * Math.PI / 180,
        };
      });

      for (let y = 0; y < renderHeight; y += 1) {
        for (let x = 0; x < renderWidth; x += 1) {
          const offset = (y * renderWidth + x) * 4;
          if (data[offset + 3] < 4) continue;
          let addR = 0;
          let addG = 0;
          let addB = 0;
          scaledLights.forEach(light => {
            const dx = x - light.x;
            const dy = y - light.y;
            const distance = Math.hypot(dx, dy);
            let falloff = Math.exp(-(distance * distance) / (2 * light.spread * light.spread)) * light.intensity;
            if (light.type === 'spot') {
              const pixelAngle = Math.atan2(dy, dx);
              const angleDelta = Math.atan2(Math.sin(pixelAngle - light.angle), Math.cos(pixelAngle - light.angle));
              const cone = Math.max(0, Math.cos(angleDelta));
              falloff *= Math.pow(cone, 8);
            }
            addR += light.lr * falloff;
            addG += light.lg * falloff;
            addB += light.lb * falloff;
          });
          data[offset] = Math.min(255, data[offset] + addR);
          data[offset + 1] = Math.min(255, data[offset + 1] + addG);
          data[offset + 2] = Math.min(255, data[offset + 2] + addB);
        }
      }
      ctx.putImageData(output, 0, 0);
    }

    applyImageAdjustments(ctx, renderWidth, renderHeight, activeFilters);

    const next = new window.Image();
    next.onload = () => setRenderElement(next);
    next.src = canvas.toDataURL('image/png');
  }, [image.url, image.eraserLines, image.width, image.height, image.x, image.y, image.groupId, imgElement, focusMaskElement, activeLightsSignature, filtersSignature]);

  const isSelected = selectedId === image.id;
  const isMultiSelected = selectedIds.includes(image.id);
  const selectedLayer = selectedId ? images.find(item => item.id === selectedId) : null;
  const isSelectedGroupMember = Boolean(selectedLayer?.groupId && selectedLayer.groupId === image.groupId);

  const shConf = image.shadowConfig || { distance: 38, angle: 90, blur: 28, opacity: 0.45, skewX: 0, scaleY: 1 };
  const shadowAngle = shConf.angle * Math.PI / 180;
  const shadowOffsetX = Math.cos(shadowAngle) * shConf.distance;
  const shadowOffsetY = Math.sin(shadowAngle) * shConf.distance * Math.max(0.45, shConf.scaleY || 1);
  const shadowConfigObj = image.castShadow ? {
    shadowColor: 'black',
    shadowBlur: Math.max(4, shConf.blur * 0.45),
    shadowOffsetX,
    shadowOffsetY,
    shadowOpacity: Math.min(0.35, shConf.opacity),
  } : {};

  const refConf = image.reflectionConfig || { offsetY: 8, skewX: 0, opacity: 0.26 };
  const crop = image.crop || { left: 0, right: 0, top: 0, bottom: 0 };
  const cropSource = renderElement || imgElement;
  const cropSourceWidth = cropSource?.naturalWidth || cropSource?.width || 0;
  const cropSourceHeight = cropSource?.naturalHeight || cropSource?.height || 0;
  const cropProps = cropSource ? {
    cropX: crop.left * cropSourceWidth,
    cropY: crop.top * cropSourceHeight,
    cropWidth: Math.max(1, cropSourceWidth * (1 - crop.left - crop.right)),
    cropHeight: Math.max(1, cropSourceHeight * (1 - crop.top - crop.bottom)),
  } : {};

  const selectForEditing = (event: any) => {
    if (activeTool === 'select') {
      if (image.isHealing) {
        event.cancelBubble = true;
        return;
      }
      if (event.evt?.metaKey || event.evt?.ctrlKey || event.evt?.shiftKey) {
        toggleLayerSelection(image.id);
      } else {
        const groupedIds = image.groupId ? images.filter(item => item.groupId === image.groupId).map(item => item.id) : null;
        if (groupedIds && groupedIds.length > 1) setSelectedIds(groupedIds);
        else setSelectedId(image.id);
      }
      event.cancelBubble = true;
    } else if (activeTool === 'shadow' || activeTool === 'focus') {
      setSelectedId(image.id);
      event.cancelBubble = true;
    }
  };

  const storePendingResult = () => {
    if (!image.pendingResult) return;
    const asset = {
      id: `result_${Date.now()}_${image.pendingResult.category}`,
      name: image.name || 'PixVerse result',
      url: image.url,
      width: image.width,
      height: image.height,
      category: image.pendingResult.category,
      createdAt: Date.now(),
    };
    if (image.pendingResult.library === 'uploaded') {
      addUploadedAsset({ ...asset, category: undefined });
    } else {
      addResultAsset(asset);
    }
  };

  const acceptPendingResult = (replaceSource = false) => {
    if (!image.pendingResult) return;
    const sourceId = image.pendingResult.sourceId;
    storePendingResult();
    updateImage(image.id, {
      pendingResult: undefined,
      pendingPreview: undefined,
      ...cleanGeneratedLayerState(),
    });
    if (replaceSource && sourceId && sourceId !== image.id) removeImage(sourceId);
    setSelectedId(image.id);
  };

  const rejectPendingResult = () => {
    if (!image.pendingResult) return;
    removeImage(image.id);
  };

  const pendingDecisionButton = (
    x: number,
    label: string,
    accent: string,
    onClick: () => void,
  ) => (
    <Group
      x={x}
      y={0}
      onClick={(event) => {
        event.cancelBubble = true;
        onClick();
      }}
      onTap={(event) => {
        event.cancelBubble = true;
        onClick();
      }}
    >
      <Circle
        radius={14}
        fill="rgba(8, 12, 22, 0.78)"
        stroke={accent}
        strokeWidth={1.6}
        shadowColor={accent}
        shadowBlur={8}
      />
      <Text
        text={label}
        x={label.length > 1 ? -8 : -4}
        y={-7}
        width={label.length > 1 ? 16 : 8}
        height={14}
        align="center"
        fill="#fff7d4"
        fontSize={label.length > 1 ? 9 : 12}
        fontStyle="bold"
        listening={false}
      />
    </Group>
  );

  const beginDrag = (event: any) => {
    setCanvasDragImageId(image.id);
    if (!image.groupId) return;
    const grouped = images.filter(item => item.groupId === image.groupId);
    groupDragRef.current = {
      pointerX: event.target.x(),
      pointerY: event.target.y(),
      positions: Object.fromEntries(grouped.map(item => [item.id, { x: item.x, y: item.y }])),
    };
  };

  const finishDrag = (event: any) => {
    updateGroupedDrag(event, true);
    const pointerCanvasId = typeof document !== 'undefined' && event.evt
      ? document
        .elementsFromPoint(event.evt.clientX, event.evt.clientY)
        .map((element) => (element as HTMLElement).dataset?.canvasId)
        .find(Boolean)
      : null;
    const targetCanvasId = pointerCanvasId || canvasHoverId;
    if (targetCanvasId) moveImageToCanvas(image.id, targetCanvasId);
    setCanvasDragImageId(null);
    setCanvasHoverId(null);
  };

  const updateGroupedDrag = (event: any, final = false) => {
    if (!image.groupId || !groupDragRef.current) {
      if (final) updateImage(image.id, { x: event.target.x(), y: event.target.y() });
      return;
    }
    const dx = event.target.x() - groupDragRef.current.pointerX;
    const dy = event.target.y() - groupDragRef.current.pointerY;
    const positions = groupDragRef.current.positions;
    setImages(images.map(item => {
      const start = positions[item.id];
      return start ? { ...item, x: start.x + dx, y: start.y + dy } : item;
    }));
    if (final) groupDragRef.current = null;
  };

  return (
    <Group
      id={image.id}
      x={image.x}
      y={image.y}
      width={image.width}
      height={image.height}
      rotation={image.rotation}
      draggable={activeTool === 'select' && !image.isHealing}
      onMouseDown={selectForEditing}
      onTouchStart={selectForEditing}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={(e) => {
        if (image.isHealing) {
          e.cancelBubble = true;
          return;
        }
        if (activeTool === 'select') {
          if (e.evt?.metaKey || e.evt?.ctrlKey || e.evt?.shiftKey) {
            toggleLayerSelection(image.id);
          } else {
            const groupedIds = image.groupId ? images.filter(item => item.groupId === image.groupId).map(item => item.id) : null;
            if (groupedIds && groupedIds.length > 1) setSelectedIds(groupedIds);
            else setSelectedId(image.id);
          }
        }
        e.cancelBubble = true;
      }}
      onTap={(e) => {
          if (image.isHealing) {
            e.cancelBubble = true;
            return;
          }
          if (activeTool === 'select') {
            if (e.evt?.metaKey || e.evt?.ctrlKey || e.evt?.shiftKey) {
              toggleLayerSelection(image.id);
            } else {
              const groupedIds = image.groupId ? images.filter(item => item.groupId === image.groupId).map(item => item.id) : null;
              if (groupedIds && groupedIds.length > 1) setSelectedIds(groupedIds);
              else setSelectedId(image.id);
            }
          }
        e.cancelBubble = true;
      }}
      onDragStart={beginDrag}
      onDragMove={(e) => updateGroupedDrag(e)}
      onDragEnd={finishDrag}
      onTransformEnd={(e) => {
        const node = e.target;
        const scaleX = node.scaleX();
        const scaleY = node.scaleY();
        node.scaleX(1);
        node.scaleY(1);
        
        updateImage(image.id, {
          x: node.x(),
          y: node.y(),
          width: Math.max(5, node.width() * scaleX),
          height: Math.max(5, node.height() * scaleY),
          rotation: node.rotation()
        });
      }}
      ref={groupRef}
    >
      {/* Main Image */}
      <KonvaImage 
        ref={imageRef}
        image={renderElement || imgElement || undefined} 
        width={image.width} 
        height={image.height} 
        {...cropProps}
        {...shadowConfigObj}
        opacity={typeof activeFilters.opacity === 'number' ? activeFilters.opacity : 1}
        x={image.flipX ? image.width : 0}
        y={image.flipY ? image.height : 0}
        scaleX={image.flipX ? -1 : 1}
        scaleY={image.flipY ? -1 : 1}
      />

      {image.isPromptContainer && !image.pendingResult && !image.isSwapping && (
        <Group
          onMouseDown={(event) => {
            event.cancelBubble = true;
          }}
          onClick={(event) => {
            setSelectedId(image.id);
            window.dispatchEvent(new CustomEvent('aisha-open-generator-panel', { detail: { imageId: image.id } }));
            event.cancelBubble = true;
          }}
          onTap={(event) => {
            setSelectedId(image.id);
            window.dispatchEvent(new CustomEvent('aisha-open-generator-panel', { detail: { imageId: image.id } }));
            event.cancelBubble = true;
          }}
        >
          <Rect
            width={image.width}
            height={image.height}
            cornerRadius={18}
            stroke="rgba(248, 217, 120, 0.72)"
            strokeWidth={2}
            dash={[14, 9]}
            fill="rgba(10, 14, 24, 0.08)"
          />
          <Circle
            x={image.width / 2}
            y={image.height / 2 - 22}
            radius={25}
            fill="rgba(10, 18, 32, 0.70)"
            stroke="#f8d978"
            strokeWidth={1.6}
            shadowColor="#f8d978"
            shadowBlur={14}
          />
          <Text
            text="+"
            x={image.width / 2 - 9}
            y={image.height / 2 - 39}
            width={18}
            height={30}
            align="center"
            fill="#fff3bc"
            fontSize={28}
            fontStyle="bold"
            listening={false}
          />
          <Text
            text={image.prompt ? 'Click to edit prompt' : 'Click to write prompt'}
            x={0}
            y={image.height / 2 + 18}
            width={image.width}
            align="center"
            fill="rgba(255, 247, 224, 0.72)"
            fontSize={16}
            listening={false}
          />
        </Group>
      )}

      {(image.isHealing || image.isSwapping) && (
        <Group listening={false}>
          <Rect
            width={image.width}
            height={image.height}
            fill="rgba(12, 15, 25, 0.38)"
            stroke={workingAccent.stroke}
            strokeWidth={2}
            dash={[12, 8]}
          />
          <Circle
            x={image.width / 2 - 58}
            y={image.height / 2}
            radius={18}
            stroke={workingAccent.glow}
            strokeWidth={3}
            dash={[10, 7]}
            rotation={workingTick}
            shadowColor={workingAccent.glow}
            shadowBlur={18}
          />
          <Text
            text={workingAccent.label}
            x={image.width / 2 - Math.min(84, workingAccent.label.length * 5.5)}
            y={image.height / 2 - 12}
            fill={workingAccent.fill}
            fontSize={18}
            fontStyle="bold"
            letterSpacing={1.4}
          />
        </Group>
      )}

      {image.pendingResult && (
        <Group x={Math.max(52, image.width - 106)} y={22}>
          <Rect
            x={-20}
            y={-20}
            width={112}
            height={40}
            cornerRadius={20}
            fill="rgba(8, 12, 22, 0.46)"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1}
            shadowColor="black"
            shadowBlur={12}
            shadowOpacity={0.25}
          />
          {pendingDecisionButton(0, 'X', '#ff7c8a', rejectPendingResult)}
          {pendingDecisionButton(36, 'OK', '#f8d978', () => acceptPendingResult(false))}
          {pendingDecisionButton(72, 'R', '#7dd3fc', () => acceptPendingResult(true))}
        </Group>
      )}

      {magicPreviewElement && activeTool === 'magic-grab' && (
        <KonvaImage
          image={magicPreviewElement}
          width={image.width}
          height={image.height}
          opacity={0.92}
          listening={false}
        />
      )}

      {inpaintPreviewElement && activeTool === 'inpaint' && (
        <KonvaImage
          image={inpaintPreviewElement}
          width={image.width}
          height={image.height}
          opacity={0.92}
          listening={false}
        />
      )}

      {image.magicMaskPreviewStatus === 'running' && activeTool === 'magic-grab' && (
        <Group listening={false}>
          <Circle
            x={image.width / 2}
            y={image.height / 2}
            radius={18}
            stroke="#d9a0ff"
            strokeWidth={3}
            dash={[8, 7]}
            rotation={workingTick}
            shadowColor="#d9a0ff"
            shadowBlur={18}
          />
          <Text
            text="SNAPPING"
            x={image.width / 2 + 28}
            y={image.height / 2 - 10}
            fill="#f4ddff"
            fontSize={14}
            fontStyle="bold"
          />
        </Group>
      )}

      {image.inpaintMaskPreviewStatus === 'running' && activeTool === 'inpaint' && (
        <Group listening={false}>
          <Circle
            x={image.width / 2}
            y={image.height / 2}
            radius={18}
            stroke="#7dd3fc"
            strokeWidth={3}
            dash={[8, 7]}
            rotation={workingTick}
            shadowColor="#7dd3fc"
            shadowBlur={18}
          />
          <Text
            text="SNAPPING"
            x={image.width / 2 + 28}
            y={image.height / 2 - 10}
            fill="#d8f4ff"
            fontSize={14}
            fontStyle="bold"
          />
        </Group>
      )}

      {isMultiSelected && !isSelectedGroupMember && (
        <>
          <Rect
            x={-5}
            y={-5}
            width={image.width + 10}
            height={image.height + 10}
            stroke="#f8d978"
            strokeWidth={2}
            dash={[8, 6]}
            cornerRadius={6}
            listening={false}
          />
        </>
      )}

      {isHovered && !isSelectedGroupMember && activeTool === 'select' && !image.isHealing && (
        <Group
          x={image.width - 17}
          y={17}
          onMouseDown={(event) => {
            event.cancelBubble = true;
          }}
          onClick={(event) => {
            duplicateImage(image.id);
            event.cancelBubble = true;
          }}
          onTap={(event) => {
            duplicateImage(image.id);
            event.cancelBubble = true;
          }}
        >
          <Circle radius={14} fill="rgba(10, 18, 32, 0.78)" stroke="rgba(248, 217, 120, 0.72)" strokeWidth={1.4} shadowColor="#f8d978" shadowBlur={10} />
          <Rect x={-6} y={-6} width={10} height={10} cornerRadius={2} stroke="#fff6c7" strokeWidth={1.4} />
          <Rect x={-1} y={-1} width={10} height={10} cornerRadius={2} stroke="#7dd3fc" strokeWidth={1.4} />
        </Group>
      )}
      
      {/* Reflection */}
      {image.hasReflection && (
        <KonvaImage 
          image={renderElement || imgElement || undefined} 
          width={image.width} 
          height={image.height} 
          {...cropProps}
          y={image.height * 2 + refConf.offsetY}
          scaleY={-1} 
          skewX={Math.max(-0.35, Math.min(0.35, refConf.skewX))}
          opacity={refConf.opacity * (typeof activeFilters.opacity === 'number' ? activeFilters.opacity : 1)} 
          listening={false}
        />
      )}

      {/* Magic Grab Mask (Purple Highlight) */}
      {!magicPreviewElement && image.magicMaskPreviewStatus !== 'running' && image.magicMask?.map((line, i) => (
        line.points.length <= 2 ? (
          <Circle
            key={`magic-${i}`}
            x={line.points[0]}
            y={line.points[1]}
            radius={Math.max(8, line.strokeWidth / 2)}
            fill="rgba(147, 51, 234, 0.28)"
            stroke="rgba(217, 160, 255, 0.9)"
            strokeWidth={2}
          />
        ) : (
          <Line
            key={`magic-${i}`}
            points={line.points}
            stroke="rgba(147, 51, 234, 0.6)"
            strokeWidth={line.strokeWidth}
            tension={0.5}
            lineCap="round"
            lineJoin="round"
          />
        )
      ))}

      {!inpaintPreviewElement && image.inpaintMaskPreviewStatus !== 'running' && image.inpaintMask?.map((line, i) => (
        line.points.length <= 2 ? (
          <Circle
            key={`inpaint-${i}`}
            x={line.points[0]}
            y={line.points[1]}
            radius={Math.max(8, line.strokeWidth / 2)}
            fill="rgba(80, 190, 255, 0.24)"
            stroke="rgba(125, 211, 252, 0.92)"
            strokeWidth={2}
          />
        ) : (
          <Line
            key={`inpaint-${i}`}
            points={line.points}
            stroke="rgba(80, 190, 255, 0.56)"
            strokeWidth={line.strokeWidth}
            tension={0.5}
            lineCap="round"
            lineJoin="round"
          />
        )
      ))}

    </Group>
  );
};

const CameraGuideOverlay: React.FC<{
  image: CanvasImage;
  updateImage: (id: string, updates: Partial<CanvasImage>) => void;
}> = ({ image, updateImage }) => {
  const cameraGuide = image.cameraGuide || makeDefaultCameraGuide(image);
  const updateGuide = (updates: Partial<CameraGuide>) => {
    updateImage(image.id, { cameraGuide: { ...cameraGuide, ...updates } });
  };
  const cameraAngle = cameraGuide.angle * Math.PI / 180;
  const handleRadius = 45;
  const handleX = Math.cos(cameraAngle) * handleRadius;
  const handleY = Math.sin(cameraAngle) * handleRadius;
  const updateAngleFromHandle = (event: any) => {
    const angle = Math.atan2(event.target.y(), event.target.x()) * 180 / Math.PI;
    updateGuide({ angle: (angle + 360) % 360 });
    event.cancelBubble = true;
  };

  return (
    <Group
      x={image.x}
      y={image.y}
      rotation={image.rotation}
      onMouseDown={(event) => {
        event.cancelBubble = true;
      }}
      onTap={(event) => {
        event.cancelBubble = true;
      }}
    >
      <Line
        points={[cameraGuide.cameraX, cameraGuide.cameraY, cameraGuide.targetX, cameraGuide.targetY]}
        stroke="rgba(176, 96, 255, 0.88)"
        strokeWidth={3}
        dash={[12, 8]}
        lineCap="round"
        listening={false}
      />
      <Circle
        x={cameraGuide.targetX}
        y={cameraGuide.targetY}
        radius={11}
        fill="rgba(176, 96, 255, 0.34)"
        stroke="#f472b6"
        strokeWidth={2}
        draggable
        onMouseDown={(event) => {
          event.cancelBubble = true;
        }}
        onTap={(event) => {
          event.cancelBubble = true;
        }}
        onDragMove={(event) => {
          const point = clampGuidePoint(image, event.target.x(), event.target.y());
          event.target.position(point);
          updateGuide({ targetX: point.x, targetY: point.y });
          event.cancelBubble = true;
        }}
        onDragEnd={(event) => {
          const point = clampGuidePoint(image, event.target.x(), event.target.y());
          event.target.position(point);
          updateGuide({ targetX: point.x, targetY: point.y });
          event.cancelBubble = true;
        }}
      />
      <Group
        x={cameraGuide.cameraX}
        y={cameraGuide.cameraY}
        draggable
        onMouseDown={(event) => {
          event.cancelBubble = true;
        }}
        onTap={(event) => {
          event.cancelBubble = true;
        }}
        onDragMove={(event) => {
          const point = clampGuidePoint(image, event.target.x(), event.target.y());
          event.target.position(point);
          updateGuide({ cameraX: point.x, cameraY: point.y });
          event.cancelBubble = true;
        }}
        onDragEnd={(event) => {
          const point = clampGuidePoint(image, event.target.x(), event.target.y());
          event.target.position(point);
          updateGuide({ cameraX: point.x, cameraY: point.y });
          event.cancelBubble = true;
        }}
      >
        <Circle radius={48} fill="rgba(248, 217, 120, 0.035)" stroke="rgba(248,217,120,0.48)" strokeWidth={1.2} dash={[8, 7]} listening={false} />
        <Line points={[0, 0, handleX, handleY]} stroke="rgba(248,217,120,0.66)" strokeWidth={2} dash={[5, 5]} lineCap="round" listening={false} />
        <Circle radius={24} fill="rgba(10, 14, 24, 0.78)" stroke="#f8d978" strokeWidth={2} shadowColor="#f8d978" shadowBlur={14} />
        <Group rotation={cameraGuide.angle}>
          <Rect x={-13} y={-8} width={20} height={16} cornerRadius={4} fill="rgba(248,217,120,0.14)" stroke="#fff6c7" strokeWidth={1.7} />
          <Line points={[8, -8, 20, -15, 20, 15, 8, 8]} closed fill="rgba(176,96,255,0.22)" stroke="#f8d978" strokeWidth={1.7} />
        </Group>
        <Group
          x={handleX}
          y={handleY}
          draggable
          onMouseDown={(event) => {
            event.cancelBubble = true;
          }}
          onTap={(event) => {
            event.cancelBubble = true;
          }}
          onDragMove={updateAngleFromHandle}
          onDragEnd={updateAngleFromHandle}
        >
          <Circle radius={7.5} fill="#fff7cc" stroke="#f8d978" strokeWidth={1.6} shadowColor="#f8d978" shadowBlur={12} />
        </Group>
      </Group>
    </Group>
  );
};

export const CanvasWorkspace: React.FC = () => {
  const { images, setImages, selectedId, selectedIds, setSelectedId, setSelectedIds, groupSelectedImages, activeTool, setActiveTool, magicGrabMode, updateImage, moveImageLayer, lights, selectedLightId, showLightGizmo, setShowLightGizmo, updateLight, selectLight, addImage, addUploadedAsset, removeImage, removeLight, eraserSize, eraserHardness, backgroundColor, backgroundTransparent, isProcessing, processingTool, moveImageFromCanvasToActive } = useCanvasStore();
  const shellRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<any>(null);
  const transformerRef = useRef<any>(null);
  const clipboardImageRef = useRef<CanvasImage | null>(null);
  const drawingTargetIdRef = useRef<string | null>(null);
  const viewportPanRef = useRef<null | { clientX: number; clientY: number; offsetX: number; offsetY: number }>(null);
  const groupOverlayDragRef = useRef<null | {
    pointerX: number;
    pointerY: number;
    positions: Record<string, { x: number; y: number }>;
  }>(null);
  const groupTransformRef = useRef<null | {
    bounds: { x: number; y: number; width: number; height: number };
    items: Record<string, { x: number; y: number; width: number; height: number }>;
  }>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isViewportPanning, setIsViewportPanning] = useState(false);
  const [isGroupMarqueeMode, setIsGroupMarqueeMode] = useState(false);
  const [viewportOffset, setViewportOffset] = useState({ x: 0, y: 0 });
  const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 });
  const [marquee, setMarquee] = useState<null | {
    startX: number;
    startY: number;
    x: number;
    y: number;
    width: number;
    height: number;
  }>(null);
  
  const canvasWidth = 1280;
  const canvasHeight = 720;
  const [stageScale, setStageScale] = useState(1);
  const [viewportZoom, setViewportZoomState] = useState(1);
  const stageDisplayScale = stageScale * viewportZoom;
  const clampZoom = (next: number) => Math.max(0.25, Math.min(3, next));
  const setViewportZoom = (next: number) => setViewportZoomState(clampZoom(next));
  const selectedCanvasImage = selectedId ? images.find(image => image.id === selectedId) : null;
  const selectedGroupId = selectedCanvasImage?.groupId;
  const clampViewportOffset = (next: { x: number; y: number }) => {
    const shell = shellRef.current;
    if (!shell || viewportZoom <= 1) return { x: 0, y: 0 };
    const availableWidth = Math.max(320, shell.clientWidth - 208);
    const availableHeight = Math.max(240, shell.clientHeight - 198);
    const maxX = Math.max(0, (canvasWidth * stageDisplayScale - availableWidth) / 2 + 24);
    const maxY = Math.max(0, (canvasHeight * stageDisplayScale - availableHeight) / 2 + 24);
    return {
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    };
  };

  useEffect(() => {
    const handleResize = () => {
      const container = document.querySelector('.canvas-area');
      if (container) {
        const { clientWidth, clientHeight } = container;
        const scaleX = (clientWidth * 0.9) / canvasWidth;
        const scaleY = (clientHeight * 0.9) / canvasHeight;
        setStageScale(Math.min(scaleX, scaleY));
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    setViewportOffset(offset => clampViewportOffset(offset));
  }, [viewportZoom, stageScale]);

  // Keyboard shortcuts for deleting, copying, and pasting layers.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === 'a') {
        setSelectedIds(images.map(image => image.id));
        setActiveTool('select');
        setIsGroupMarqueeMode(true);
        e.preventDefault();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && key === 'g') {
        if (selectedIds.length > 1) {
          groupSelectedImages();
        } else {
          setActiveTool('select');
          setIsGroupMarqueeMode(value => !value);
        }
        e.preventDefault();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && key === 'c' && selectedId) {
        const selected = images.find(image => image.id === selectedId);
        if (selected) {
          clipboardImageRef.current = selected;
          e.preventDefault();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && key === 'v' && clipboardImageRef.current) {
        const source = clipboardImageRef.current;
        addImage({
          ...source,
          id: `img_${Date.now()}_paste`,
          name: `${source.name || 'Layer'} copy`,
          x: source.x + 36,
          y: source.y + 36,
          groupId: undefined,
          eraserLines: [...(source.eraserLines || [])],
          magicMask: [],
          inpaintMask: [],
          cameraGuide: undefined,
          pendingPreview: undefined,
          pendingResult: undefined,
          isSwapping: false,
          isHealing: false,
          processingMode: null,
          filters: { ...(source.filters || {}) },
          shadowConfig: source.shadowConfig ? { ...source.shadowConfig } : undefined,
          reflectionConfig: source.reflectionConfig ? { ...source.reflectionConfig } : undefined,
        });
        e.preventDefault();
        return;
      }
      if ((e.metaKey || e.altKey) && (e.key === '[' || e.key === ']') && selectedId) {
        const currentIndex = images.findIndex(image => image.id === selectedId);
        if (currentIndex >= 0) {
          moveImageLayer(selectedId, e.key === ']' ? currentIndex + 1 : currentIndex - 1);
          e.preventDefault();
        }
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && activeTool === 'light' && selectedLightId) {
        removeLight(selectedLightId);
        e.preventDefault();
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedId) {
        removeImage(selectedId);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTool, selectedId, selectedIds.length, selectedLightId, images, addImage, removeImage, removeLight, moveImageLayer, setSelectedIds, groupSelectedImages, setActiveTool]);

  useEffect(() => {
    if (selectedId && transformerRef.current && stageRef.current && activeTool === 'select') {
      const nodeId = selectedGroupId ? `group-overlay-${selectedGroupId}` : selectedId;
      const node = stageRef.current.findOne(`#${nodeId}`);
      if (node) {
        transformerRef.current.nodes([node]);
        transformerRef.current.getLayer().batchDraw();
      }
    } else if (transformerRef.current) {
      transformerRef.current.nodes([]);
    }
  }, [selectedId, selectedGroupId, images, activeTool]); 

  useEffect(() => {
    const handleExport = () => {
      const stage = stageRef.current;
      if (!stage) return;
      const uri = stage.toDataURL({ pixelRatio: 2, mimeType: 'image/png' });
      const link = document.createElement('a');
      link.download = `aisha-canvas-${Date.now()}.png`;
      link.href = uri;
      link.click();
    };
    window.addEventListener('aisha-export-canvas', handleExport);
    return () => window.removeEventListener('aisha-export-canvas', handleExport);
  }, []);

  useEffect(() => {
    const handleCanvasReference = (event: Event) => {
      const detail = (event as CustomEvent<{ excludeIds?: string[]; resolve?: (dataUrl: string) => void; reject?: (message: string) => void }>).detail;
      const stage = stageRef.current;
      if (!stage || !detail?.resolve) {
        detail?.reject?.('Canvas is not ready yet.');
        return;
      }
      const hiddenNodes = (detail.excludeIds || [])
        .map(id => stage.findOne(`#${id}`))
        .filter(Boolean);
      try {
        hiddenNodes.forEach((node: any) => node.visible(false));
        detail.resolve(stage.toDataURL({ pixelRatio: 1.5, mimeType: 'image/png' }));
      } catch (error) {
        detail.reject?.(error instanceof Error ? error.message : 'Could not capture canvas.');
      } finally {
        hiddenNodes.forEach((node: any) => node.visible(true));
        stage.batchDraw();
      }
    };
    window.addEventListener('aisha-request-canvas-reference', handleCanvasReference);
    return () => window.removeEventListener('aisha-request-canvas-reference', handleCanvasReference);
  }, []);

  const getSelectedRelativePointer = (stage: any) => {
    const node = stage.findOne(`#${selectedId}`);
    if (!node) return null;
    return node.getRelativePointerPosition();
  };

  const getCanvasPointer = (stage: any) => {
    const pointer = stage?.getPointerPosition();
    if (!pointer) return null;
    return {
      x: pointer.x / stageDisplayScale,
      y: pointer.y / stageDisplayScale,
    };
  };

  const getImageIdFromTarget = (target: any) => {
    const imageIds = new Set(images.map(image => image.id));
    let node = target;
    while (node) {
      const id = typeof node.id === 'function' ? node.id() : undefined;
      if (id && imageIds.has(id)) return id;
      node = typeof node.getParent === 'function' ? node.getParent() : null;
    }
    return null;
  };

  const startViewportPan = (event: MouseEvent) => {
    viewportPanRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      offsetX: viewportOffset.x,
      offsetY: viewportOffset.y,
    };
    setIsViewportPanning(true);
    return true;
  };

  const removeMagicMaskNearPoint = (image: CanvasImage, relativePos: { x: number; y: number }) => {
    const radius = Math.max(8, eraserSize / 2);
    const radiusSq = radius * radius;
    const nextMask = (image.magicMask || []).filter(line => {
      for (let index = 0; index < line.points.length; index += 2) {
        const dx = line.points[index] - relativePos.x;
        const dy = line.points[index + 1] - relativePos.y;
        if (dx * dx + dy * dy <= radiusSq) return false;
      }
      return true;
    });
    updateImage(image.id, {
      magicMask: nextMask,
      magicMaskPreviewUrl: undefined,
      magicMaskPreviewStatus: nextMask.length ? 'idle' : 'idle',
    });
  };

  const removeInpaintMaskNearPoint = (image: CanvasImage, relativePos: { x: number; y: number }) => {
    const radius = Math.max(8, eraserSize / 2);
    const radiusSq = radius * radius;
    const nextMask = (image.inpaintMask || []).filter(line => {
      for (let index = 0; index < line.points.length; index += 2) {
        const dx = line.points[index] - relativePos.x;
        const dy = line.points[index + 1] - relativePos.y;
        if (dx * dx + dy * dy <= radiusSq) return false;
      }
      return true;
    });
    updateImage(image.id, {
      inpaintMask: nextMask,
      inpaintMaskPreviewUrl: undefined,
      inpaintMaskPreviewStatus: 'idle',
    });
  };

  const runMagicPreview = async (image: CanvasImage, lines: CanvasImage['magicMask']) => {
    if (!lines?.length) {
      updateImage(image.id, { magicMaskPreviewUrl: undefined, magicMaskPreviewStatus: 'idle' });
      return;
    }
    updateImage(image.id, { magicMaskPreviewStatus: 'running' });
    try {
      const result = await previewMagicGrabSelection(image, lines);
      updateImage(image.id, {
        magicMaskPreviewUrl: result.previewUrl,
        magicMaskPreviewStatus: 'ready',
      });
    } catch (error) {
      console.error('Magic Grab preview failed', error);
      updateImage(image.id, { magicMaskPreviewStatus: 'error' });
    }
  };

  const runInpaintPreview = async (image: CanvasImage, lines: CanvasImage['inpaintMask']) => {
    if (!lines?.length) {
      updateImage(image.id, { inpaintMaskPreviewUrl: undefined, inpaintMaskPreviewStatus: 'idle' });
      return;
    }
    updateImage(image.id, { inpaintMaskPreviewStatus: 'running' });
    try {
      const result = await previewMagicGrabSelection(image, lines, INPAINT_BLUE);
      updateImage(image.id, {
        inpaintMaskPreviewUrl: result.previewUrl,
        inpaintMaskPreviewStatus: 'ready',
      });
    } catch (error) {
      console.error('Inpaint preview failed', error);
      updateImage(image.id, { inpaintMaskPreviewStatus: 'error' });
    }
  };

  const handleStageMouseDown = (e: any) => {
    if (e.target === e.target.getStage() && activeTool === 'select') {
      const nativeEvent = e.evt as MouseEvent;
      if (nativeEvent && !isGroupMarqueeMode && viewportZoom > 1.01) {
        startViewportPan(nativeEvent);
        return;
      }
      const point = getCanvasPointer(e.target.getStage());
      if (point) {
        setMarquee({ startX: point.x, startY: point.y, x: point.x, y: point.y, width: 0, height: 0 });
      } else {
        setSelectedId(null);
      }
      return;
    }

    if (activeTool === 'camera') {
      const targetId = getImageIdFromTarget(e.target);
      if (!targetId) return;
      if (targetId !== selectedId) setSelectedId(targetId);
      const stage = e.target.getStage();
      const node = stage.findOne(`#${targetId}`);
      const relativePos = node?.getRelativePointerPosition();
      const image = images.find(img => img.id === targetId);
      if (image && relativePos && !image.cameraGuide) {
        const cameraPoint = clampGuidePoint(image, relativePos.x, relativePos.y);
        const targetPoint = clampGuidePoint(
          image,
          relativePos.x + image.width * 0.24,
          relativePos.y + image.height * 0.12,
        );
        updateImage(targetId, {
          cameraGuide: {
            cameraX: cameraPoint.x,
            cameraY: cameraPoint.y,
            targetX: targetPoint.x,
            targetY: targetPoint.y,
            angle: 0,
            zoom: 0,
            height: 'eye',
          },
        });
      }
      e.cancelBubble = true;
      return;
    }

    if (activeTool === 'erase' || activeTool === 'magic-grab' || activeTool === 'restore' || activeTool === 'inpaint') {
      const targetId = getImageIdFromTarget(e.target) || selectedId;
      if (!targetId) return;
      if (targetId !== selectedId) setSelectedId(targetId);
      drawingTargetIdRef.current = targetId;
      setIsDrawing(true);
      const stage = e.target.getStage();
      const node = stage.findOne(`#${targetId}`);
      const relativePos = node?.getRelativePointerPosition();
      if (!relativePos) {
        setIsDrawing(false);
        drawingTargetIdRef.current = null;
        return;
      }

      const image = images.find(img => img.id === targetId);
      if (image) {
        const targetIsGrouped = Boolean(image.groupId && images.filter(item => item.groupId === image.groupId).length > 1);
        if ((activeTool === 'magic-grab' || activeTool === 'inpaint') && targetIsGrouped) {
          setIsDrawing(false);
          drawingTargetIdRef.current = null;
          return;
        }
        if (activeTool === 'restore') {
          updateImage(targetId, {
            eraserLines: [...(image.eraserLines || []), { points: [relativePos.x, relativePos.y], strokeWidth: eraserSize, hardness: 0, mode: 'restore' }]
          });
        } else if (activeTool === 'erase') {
          updateImage(targetId, {
            eraserLines: [...(image.eraserLines || []), { points: [relativePos.x, relativePos.y], strokeWidth: eraserSize, hardness: eraserHardness, mode: 'erase' }]
          });
        } else if (activeTool === 'inpaint' && magicGrabMode === 'erase') {
          removeInpaintMaskNearPoint(image, relativePos);
        } else if (activeTool === 'inpaint') {
          const strokeWidth = magicGrabMode === 'auto' ? Math.max(16, eraserSize * 0.65) : eraserSize;
          const nextLine = { points: [relativePos.x, relativePos.y], strokeWidth, hardness: eraserHardness };
          const nextMask = [...(image.inpaintMask || []), nextLine];
          updateImage(targetId, {
            inpaintMask: nextMask,
            inpaintMaskPreviewStatus: magicGrabMode === 'auto' ? 'running' : 'idle',
          });
          if (magicGrabMode === 'auto') {
            setIsDrawing(false);
            void runInpaintPreview(image, nextMask);
          }
        } else if (magicGrabMode === 'erase') {
          removeMagicMaskNearPoint(image, relativePos);
        } else {
          const strokeWidth = magicGrabMode === 'auto' ? Math.max(16, eraserSize * 0.65) : eraserSize;
          const nextLine = { points: [relativePos.x, relativePos.y], strokeWidth, hardness: eraserHardness };
          const nextMask = [...(image.magicMask || []), nextLine];
          updateImage(targetId, {
            magicMask: nextMask,
            magicMaskPreviewStatus: magicGrabMode === 'auto' ? 'running' : 'idle',
          });
          if (magicGrabMode === 'auto') {
            setIsDrawing(false);
            void runMagicPreview(image, nextMask);
          }
        }
      }
    }
  };

  const handleStageMouseMove = (e: any) => {
    if (viewportPanRef.current) {
      const nativeEvent = e.evt as MouseEvent;
      if (nativeEvent) {
        setViewportOffset(clampViewportOffset({
          x: viewportPanRef.current.offsetX + nativeEvent.clientX - viewportPanRef.current.clientX,
          y: viewportPanRef.current.offsetY + nativeEvent.clientY - viewportPanRef.current.clientY,
        }));
      }
      return;
    }

    const stagePos = e.target.getStage()?.getPointerPosition();
    if (stagePos) setCursorPos(stagePos);

    if (marquee && activeTool === 'select') {
      const point = getCanvasPointer(e.target.getStage());
      if (!point) return;
      setMarquee({
        ...marquee,
        x: Math.min(marquee.startX, point.x),
        y: Math.min(marquee.startY, point.y),
        width: Math.abs(point.x - marquee.startX),
        height: Math.abs(point.y - marquee.startY),
      });
      return;
    }

    const drawingTargetId = drawingTargetIdRef.current || selectedId;
    if (!isDrawing || (activeTool !== 'erase' && activeTool !== 'magic-grab' && activeTool !== 'restore' && activeTool !== 'inpaint') || !drawingTargetId) return;
    if ((activeTool === 'magic-grab' || activeTool === 'inpaint') && magicGrabMode === 'auto') return;

    const stage = e.target.getStage();
    const node = stage.findOne(`#${drawingTargetId}`);
    const relativePos = node?.getRelativePointerPosition();
    if (!relativePos) return;

    const image = images.find(img => img.id === drawingTargetId);
    if (image) {
      if (activeTool === 'restore' && image.eraserLines && image.eraserLines.length > 0) {
        const lastLine = image.eraserLines[image.eraserLines.length - 1];
        if (lastLine.mode !== 'restore') return;
        const updatedLine = { ...lastLine, points: [...lastLine.points, relativePos.x, relativePos.y] };
        const updatedLines = [...image.eraserLines];
        updatedLines[updatedLines.length - 1] = updatedLine;
        updateImage(drawingTargetId, { eraserLines: updatedLines });
      } else if (activeTool === 'erase' && image.eraserLines && image.eraserLines.length > 0) {
        const lastLine = image.eraserLines[image.eraserLines.length - 1];
        if (lastLine.mode === 'restore') return;
        const updatedLine = { ...lastLine, points: [...lastLine.points, relativePos.x, relativePos.y] };
        const updatedLines = [...image.eraserLines];
        updatedLines[updatedLines.length - 1] = updatedLine;
        updateImage(drawingTargetId, { eraserLines: updatedLines });
      } else if (activeTool === 'inpaint' && magicGrabMode === 'erase') {
        removeInpaintMaskNearPoint(image, relativePos);
      } else if (activeTool === 'inpaint' && image.inpaintMask && image.inpaintMask.length > 0) {
        const lastLine = image.inpaintMask[image.inpaintMask.length - 1];
        const updatedLine = { ...lastLine, points: [...lastLine.points, relativePos.x, relativePos.y] };
        const updatedLines = [...image.inpaintMask];
        updatedLines[updatedLines.length - 1] = updatedLine;
        updateImage(drawingTargetId, { inpaintMask: updatedLines, inpaintMaskPreviewUrl: undefined, inpaintMaskPreviewStatus: 'idle' });
      } else if (activeTool === 'magic-grab' && magicGrabMode === 'erase') {
        removeMagicMaskNearPoint(image, relativePos);
      } else if (activeTool === 'magic-grab' && image.magicMask && image.magicMask.length > 0) {
        const lastLine = image.magicMask[image.magicMask.length - 1];
        const updatedLine = { ...lastLine, points: [...lastLine.points, relativePos.x, relativePos.y] };
        const updatedLines = [...image.magicMask];
        updatedLines[updatedLines.length - 1] = updatedLine;
        updateImage(drawingTargetId, { magicMask: updatedLines, magicMaskPreviewUrl: undefined, magicMaskPreviewStatus: 'idle' });
      }
    }
  };

  const handleStageMouseUp = () => {
    viewportPanRef.current = null;
    setIsViewportPanning(false);
    const completedDrawingTargetId = drawingTargetIdRef.current || selectedId;
    const currentImages = useCanvasStore.getState().images;
    if (activeTool === 'magic-grab' && completedDrawingTargetId && magicGrabMode !== 'auto') {
      const image = currentImages.find(img => img.id === completedDrawingTargetId);
      if (image?.magicMask?.length) void runMagicPreview(image, image.magicMask);
    }
    if (activeTool === 'inpaint' && completedDrawingTargetId && magicGrabMode !== 'auto') {
      const image = currentImages.find(img => img.id === completedDrawingTargetId);
      if (image?.inpaintMask?.length) void runInpaintPreview(image, image.inpaintMask);
    }
    if (marquee) {
      const moved = marquee.width > 6 || marquee.height > 6;
      if (moved) {
        const x1 = marquee.x;
        const y1 = marquee.y;
        const x2 = marquee.x + marquee.width;
        const y2 = marquee.y + marquee.height;
        const rect = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
        const ids = images
          .filter(image => shouldSelectByMarquee(image, rect))
          .map(image => image.id);
        setSelectedIds(ids);
      } else {
        setSelectedId(null);
      }
      setMarquee(null);
    }
    setIsDrawing(false);
    drawingTargetIdRef.current = null;
  };

  const getDropPoint = (event: React.DragEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    const container = stage?.container?.();
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvasWidth, (event.clientX - rect.left) / stageDisplayScale)),
      y: Math.max(0, Math.min(canvasHeight, (event.clientY - rect.top) / stageDisplayScale)),
    };
  };

  const addDroppedImage = async (file: File, index = 0, dropPoint?: { x: number; y: number } | null) => {
    if (!file.type.startsWith('image/')) return;
    try {
      const url = await saveImageFileToServer(file);
      const imgObj = await loadImageElement(url);
      const fitScale = Math.min(1, 520 / Math.max(imgObj.width, imgObj.height));
      const layerWidth = imgObj.width * fitScale;
      const layerHeight = imgObj.height * fitScale;
      const x = dropPoint
        ? Math.max(0, Math.min(canvasWidth - layerWidth, dropPoint.x - layerWidth / 2 + index * 32))
        : canvasWidth / 2 - layerWidth / 2 + index * 32;
      const y = dropPoint
        ? Math.max(0, Math.min(canvasHeight - layerHeight, dropPoint.y - layerHeight / 2 + index * 32))
        : canvasHeight / 2 - layerHeight / 2 + index * 32;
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
        x,
        y,
        width: layerWidth,
        height: layerHeight,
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

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const canvasImageTransfer = e.dataTransfer.getData('application/x-canvas-image');
    if (canvasImageTransfer) {
      try {
        const { canvasId, imageId } = JSON.parse(canvasImageTransfer);
        if (canvasId && imageId) moveImageFromCanvasToActive(canvasId, imageId);
      } catch {
        // Ignore malformed drag payloads from outside the canvas rail.
      }
      return;
    }
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const dropPoint = getDropPoint(e);
      Array.from(e.dataTransfer.files).forEach((file, index) => void addDroppedImage(file, index, dropPoint));
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0015);
    setViewportZoomState(prev => {
      const next = clampZoom(prev * factor);
      if (next <= 1) setViewportOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const returnToSelectMode = () => {
    setActiveTool('select');
    setShowLightGizmo(false);
    setIsGroupMarqueeMode(false);
  };

  const getRectIntersectionArea = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ) => {
    const left = Math.max(a.x, b.x);
    const top = Math.max(a.y, b.y);
    const right = Math.min(a.x + a.width, b.x + b.width);
    const bottom = Math.min(a.y + a.height, b.y + b.height);
    return Math.max(0, right - left) * Math.max(0, bottom - top);
  };

  const isCanvasBackdrop = (image: CanvasImage) => {
    const coversWidth = image.width >= canvasWidth * 0.82;
    const coversHeight = image.height >= canvasHeight * 0.82;
    const reachesLeft = image.x <= canvasWidth * 0.12;
    const reachesTop = image.y <= canvasHeight * 0.12;
    const reachesRight = image.x + image.width >= canvasWidth * 0.88;
    const reachesBottom = image.y + image.height >= canvasHeight * 0.88;
    return image.isBackground || (coversWidth && coversHeight && reachesLeft && reachesTop && reachesRight && reachesBottom);
  };

  const shouldSelectByMarquee = (
    image: CanvasImage,
    rect: { x: number; y: number; width: number; height: number },
  ) => {
    const imageRect = { x: image.x, y: image.y, width: image.width, height: image.height };
    const intersection = getRectIntersectionArea(rect, imageRect);
    if (intersection <= 0) return false;
    if (!isCanvasBackdrop(image)) return true;

    const canvasArea = canvasWidth * canvasHeight;
    const marqueeCoverage = (rect.width * rect.height) / canvasArea;
    const canvasRect = { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
    const canvasIntersection = getRectIntersectionArea(rect, canvasRect) / canvasArea;
    const imageCoverage = intersection / Math.max(1, image.width * image.height);

    return marqueeCoverage >= 0.78 || canvasIntersection >= 0.74 || imageCoverage >= 0.72;
  };

  const getImagesBounds = (items: CanvasImage[]) => {
    if (!items.length) return null;
    const left = Math.min(...items.map(item => item.x));
    const top = Math.min(...items.map(item => item.y));
    const right = Math.max(...items.map(item => item.x + item.width));
    const bottom = Math.max(...items.map(item => item.y + item.height));
    return { x: left, y: top, width: right - left, height: bottom - top };
  };

  const selectedGroupImages = selectedGroupId
    ? images.filter(image => image.groupId === selectedGroupId)
    : [];
  const selectedGroupBounds = getImagesBounds(selectedGroupImages);
  const pendingGroupImages = !selectedGroupId && selectedIds.length > 1
    ? images.filter(image => selectedIds.includes(image.id))
    : [];
  const pendingGroupBounds = getImagesBounds(pendingGroupImages);

  const beginGroupOverlayDrag = (event: any) => {
    if (!selectedGroupId) return;
    groupOverlayDragRef.current = {
      pointerX: event.target.x(),
      pointerY: event.target.y(),
      positions: Object.fromEntries(selectedGroupImages.map(item => [item.id, { x: item.x, y: item.y }])),
    };
  };

  const updateGroupOverlayDrag = (event: any, final = false) => {
    if (!selectedGroupId || !groupOverlayDragRef.current) return;
    const dx = event.target.x() - groupOverlayDragRef.current.pointerX;
    const dy = event.target.y() - groupOverlayDragRef.current.pointerY;
    const positions = groupOverlayDragRef.current.positions;
    const currentImages = useCanvasStore.getState().images;
    setImages(currentImages.map(item => {
      const start = positions[item.id];
      return start ? { ...item, x: start.x + dx, y: start.y + dy } : item;
    }));
    if (final) groupOverlayDragRef.current = null;
  };

  const beginGroupTransform = () => {
    if (!selectedGroupId || !selectedGroupBounds) return;
    groupTransformRef.current = {
      bounds: { ...selectedGroupBounds },
      items: Object.fromEntries(selectedGroupImages.map(item => [
        item.id,
        { x: item.x, y: item.y, width: item.width, height: item.height },
      ])),
    };
  };

  const updateSelectedGroupTransform = (event: any, final = false) => {
    if (!selectedGroupId || !selectedGroupBounds) return;
    if (!groupTransformRef.current) beginGroupTransform();
    const snapshot = groupTransformRef.current;
    if (!snapshot) return;
    const node = event.target;
    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    const nextX = node.x();
    const nextY = node.y();
    const currentImages = useCanvasStore.getState().images;
    setImages(currentImages.map(item => {
      if (item.groupId !== selectedGroupId) return item;
      const start = snapshot.items[item.id];
      if (!start) return item;
      return {
        ...item,
        x: nextX + (start.x - snapshot.bounds.x) * scaleX,
        y: nextY + (start.y - snapshot.bounds.y) * scaleY,
        width: Math.max(5, start.width * scaleX),
        height: Math.max(5, start.height * scaleY),
      };
    }));
    if (final) {
      node.scaleX(1);
      node.scaleY(1);
      node.width(Math.max(5, snapshot.bounds.width * scaleX));
      node.height(Math.max(5, snapshot.bounds.height * scaleY));
      node.getLayer()?.batchDraw();
      groupTransformRef.current = null;
    }
  };

  const visibleLightTargetId = selectedCanvasImage?.groupId || selectedCanvasImage?.id;
  const visibleLights = visibleLightTargetId
    ? lights.filter(light => light.targetId === visibleLightTargetId)
    : lights.filter(light => !light.targetId);

  return (
    <div
      ref={shellRef}
      className={`canvas-workspace-shell ${isViewportPanning ? 'is-panning' : ''} ${isGroupMarqueeMode ? 'group-marquee-mode' : ''} ${isProcessing && processingTool === 'creative' ? 'is-creative-rendering' : ''}`}
      onMouseUp={() => {
        viewportPanRef.current = null;
        setIsViewportPanning(false);
      }}
      onMouseLeave={() => {
        viewportPanRef.current = null;
        setIsViewportPanning(false);
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && activeTool === 'select' && !isGroupMarqueeMode && viewportZoom > 1.01) {
          startViewportPan(event.nativeEvent);
        }
      }}
      onMouseMove={(event) => {
        if (!viewportPanRef.current) return;
        setViewportOffset(clampViewportOffset({
          x: viewportPanRef.current.offsetX + event.nativeEvent.clientX - viewportPanRef.current.clientX,
          y: viewportPanRef.current.offsetY + event.nativeEvent.clientY - viewportPanRef.current.clientY,
        }));
      }}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
    >
      <div className="canvas-zoom-control glass-panel" onWheel={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={`zoom-group-button ${isGroupMarqueeMode ? 'active' : ''}`}
          onClick={() => {
            setActiveTool('select');
            setIsGroupMarqueeMode(value => !value);
          }}
          title="Group select mode (Cmd+G)"
        >
          <Combine size={15} />
        </button>
        <button
          type="button"
          className={`zoom-creative-button ${activeTool === 'creative' ? 'active' : ''}`}
          onClick={() => {
            setActiveTool(activeTool === 'creative' ? 'select' : 'creative');
            setIsGroupMarqueeMode(false);
          }}
          title="Creative mixer"
        >
          <Sparkles size={15} />
        </button>
        <button type="button" className="zoom-step" onClick={() => setViewportZoom(viewportZoom / 1.18)} title="Zoom out">-</button>
        <input
          type="range"
          min="25"
          max="300"
          value={Math.round(viewportZoom * 100)}
          onChange={(event) => setViewportZoom(Number(event.target.value) / 100)}
          aria-label="Canvas zoom"
        />
        <button type="button" className="zoom-step" onClick={() => setViewportZoom(viewportZoom * 1.18)} title="Zoom in">+</button>
        <span>{Math.round(viewportZoom * 100)}%</span>
      </div>
      <div 
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onWheel={handleWheelZoom}
      onDoubleClick={returnToSelectMode}
      style={{ 
      width: canvasWidth * stageDisplayScale, 
      height: canvasHeight * stageDisplayScale,
      boxShadow: '0 20px 50px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.1)',
      borderRadius: '4px',
      overflow: 'hidden',
      backgroundColor: backgroundTransparent ? '#f8fafc' : backgroundColor,
      backgroundImage: backgroundTransparent
        ? 'linear-gradient(45deg, rgba(0,0,0,0.14) 25%, transparent 25%), linear-gradient(-45deg, rgba(0,0,0,0.14) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(0,0,0,0.14) 75%), linear-gradient(-45deg, transparent 75%, rgba(0,0,0,0.14) 75%)'
        : 'none',
      backgroundSize: backgroundTransparent ? '24px 24px' : undefined,
      backgroundPosition: backgroundTransparent ? '0 0, 0 12px, 12px -12px, -12px 0px' : undefined,
      cursor: (activeTool === 'erase' || activeTool === 'magic-grab' || activeTool === 'restore' || activeTool === 'inpaint')
        ? 'none'
        : isViewportPanning
          ? 'grabbing'
          : activeTool === 'select' && viewportZoom > 1.01 && !isGroupMarqueeMode
            ? 'grab'
          : activeTool === 'crop'
            ? 'crosshair'
            : isGroupMarqueeMode
              ? 'crosshair'
              : 'default',
      position: 'relative',
      transform: `translate(${viewportOffset.x}px, ${viewportOffset.y}px)`,
      transformOrigin: 'center center'
    }}>
      <Stage 
        width={canvasWidth * stageDisplayScale} 
        height={canvasHeight * stageDisplayScale}
        scaleX={stageDisplayScale}
        scaleY={stageDisplayScale}
        onMouseDown={handleStageMouseDown}
        onDblClick={returnToSelectMode}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onTouchStart={handleStageMouseDown}
        onTouchMove={handleStageMouseMove}
        onTouchEnd={handleStageMouseUp}
        ref={stageRef}
      >
        <Layer>
          {!backgroundTransparent && (
            <Rect x={0} y={0} width={canvasWidth} height={canvasHeight} fill={backgroundColor} listening={false} />
          )}
          {images.map((image) => (
            <URLImage key={image.id} image={image} />
          ))}

          {activeTool === 'camera' && selectedCanvasImage && !selectedGroupId && (
            <CameraGuideOverlay image={selectedCanvasImage} updateImage={updateImage} />
          )}

          {pendingGroupBounds && activeTool === 'select' && (
            <Group
              x={pendingGroupBounds.x + pendingGroupBounds.width + 18}
              y={pendingGroupBounds.y - 18}
              onMouseDown={(event) => {
                event.cancelBubble = true;
              }}
              onClick={(event) => {
                groupSelectedImages();
                event.cancelBubble = true;
              }}
              onTap={(event) => {
                groupSelectedImages();
                event.cancelBubble = true;
              }}
            >
              <Circle
                radius={16}
                fill="rgba(10, 18, 32, 0.78)"
                stroke="rgba(125, 211, 252, 0.76)"
                strokeWidth={1.5}
                shadowColor="#7dd3fc"
                shadowBlur={12}
              />
              <Rect x={-9} y={-7} width={10} height={10} cornerRadius={2} stroke="#fff6c7" strokeWidth={1.4} />
              <Rect x={-1} y={-1} width={10} height={10} cornerRadius={2} stroke="#7dd3fc" strokeWidth={1.4} />
              <Line points={[-2, -2, 2, -2]} stroke="#f8d978" strokeWidth={1.5} lineCap="round" />
            </Group>
          )}

          {selectedGroupBounds && activeTool === 'select' && (
            <>
              <Rect
                id={`group-overlay-${selectedGroupId}`}
                x={selectedGroupBounds.x}
                y={selectedGroupBounds.y}
                width={selectedGroupBounds.width}
                height={selectedGroupBounds.height}
                fill="rgba(125, 211, 252, 0.025)"
                stroke="rgba(125, 211, 252, 0.92)"
                strokeWidth={2}
                dash={[13, 7]}
                cornerRadius={8}
                draggable
                onMouseDown={(event) => {
                  event.cancelBubble = true;
                }}
                onDragStart={beginGroupOverlayDrag}
                onDragMove={(event) => updateGroupOverlayDrag(event)}
                onDragEnd={(event) => updateGroupOverlayDrag(event, true)}
                onTransformStart={beginGroupTransform}
                onTransform={(event) => updateSelectedGroupTransform(event)}
                onTransformEnd={(event) => updateSelectedGroupTransform(event, true)}
              />
              <Group
                x={selectedGroupBounds.x + selectedGroupBounds.width + 18}
                y={selectedGroupBounds.y - 18}
                onMouseDown={(event) => {
                  event.cancelBubble = true;
                }}
                onClick={(event) => {
                  window.dispatchEvent(new Event('aisha-stitch-collage'));
                  event.cancelBubble = true;
                }}
                onTap={(event) => {
                  window.dispatchEvent(new Event('aisha-stitch-collage'));
                  event.cancelBubble = true;
                }}
              >
                <Circle radius={16} fill="rgba(10, 18, 32, 0.78)" stroke="rgba(248, 217, 120, 0.78)" strokeWidth={1.5} shadowColor="#f8d978" shadowBlur={12} />
                <Line points={[-8, 6, 6, -8]} stroke="#f8d978" strokeWidth={1.6} lineCap="round" />
                <Line points={[-2, -8, 2, -8, 2, -4]} stroke="#7dd3fc" strokeWidth={1.4} lineCap="round" lineJoin="round" />
                <Line points={[7, -2, 10, -2, 10, 1]} stroke="#fff6c7" strokeWidth={1.2} lineCap="round" />
                <Circle x={-8} y={6} radius={3} fill="#d9a0ff" />
                <Circle x={6} y={-8} radius={3} fill="#f8d978" />
              </Group>
            </>
          )}
          
          {selectedId && activeTool === 'select' && (
            <Transformer 
              ref={transformerRef} 
              boundBoxFunc={(oldBox, newBox) => {
                if (newBox.width < 5 || newBox.height < 5) return oldBox;
                return newBox;
              }}
              anchorSize={16}
              borderStroke="rgba(80, 150, 255, 0.8)"
              borderStrokeWidth={2}
              anchorStroke="rgba(80, 150, 255, 0.8)"
              anchorFill="#fff"
              anchorCornerRadius={8}
              padding={8}
              rotateAnchorOffset={35}
              rotateEnabled={!selectedGroupId}
            />
          )}

          {/* Light Gizmo */}
          {showLightGizmo && (
            <>
              {visibleLights.map((light) => {
                const selected = selectedLightId === light.id;
                const angleRadians = light.angle * Math.PI / 180;
                const handleX = Math.cos(angleRadians) * 48;
                const handleY = Math.sin(angleRadians) * 48;
                const updateAngleFromHandle = (event: any) => {
                  const x = event.target.x();
                  const y = event.target.y();
                  const angle = Math.atan2(y, x) * 180 / Math.PI;
                  updateLight(light.id, { angle: (angle + 360) % 360 });
                };
                return (
                  <Group
                    key={light.id}
                    x={light.x}
                    y={light.y}
                    draggable
                    onMouseDown={(e) => {
                      selectLight(light.id);
                      e.cancelBubble = true;
                    }}
                    onTap={(e) => {
                      selectLight(light.id);
                      e.cancelBubble = true;
                    }}
                    onDragEnd={(e) => updateLight(light.id, { x: e.target.x(), y: e.target.y() })}
                  >
                    {selected && (
                      <>
                        <Circle
                          radius={43}
                          fill="rgba(248, 217, 120, 0.055)"
                          stroke="rgba(248, 217, 120, 0.42)"
                          strokeWidth={1.4}
                          dash={[8, 7]}
                          shadowColor="#f8d978"
                          shadowBlur={20}
                          listening={false}
                        />
                        <Line
                          points={[0, 0, handleX, handleY]}
                          stroke="rgba(248, 217, 120, 0.72)"
                          strokeWidth={2}
                          lineCap="round"
                          dash={[5, 5]}
                          listening={false}
                        />
                      </>
                    )}
                    <Circle
                      radius={selected ? 31 : 25}
                      fill="rgba(10, 14, 24, 0.76)"
                      stroke={selected ? '#f8d978' : `${light.color}cc`}
                      strokeWidth={selected ? 2.6 : 1.8}
                      shadowColor={light.color}
                      shadowBlur={selected ? 24 : 10}
                    />
                    <Circle
                      radius={selected ? 23 : 18}
                      fill={`${light.color}30`}
                      stroke="rgba(255,255,255,0.16)"
                      strokeWidth={1}
                      listening={false}
                    />
                    {light.type === 'softbox' && (
                      <>
                        <Rect
                          x={-13}
                          y={-9}
                          width={26}
                          height={18}
                          cornerRadius={6}
                          fill={`${light.color}42`}
                          stroke="#ffe8a6"
                          strokeWidth={1.8}
                          shadowColor={light.color}
                          shadowBlur={8}
                        />
                        <Line points={[-8, -4, 8, -4, -8, 4, 8, 4]} stroke="#ffe8a6" strokeWidth={1.2} opacity={0.86} />
                      </>
                    )}
                    {light.type === 'point' && (
                      <>
                        <Circle radius={8} fill={light.color} shadowColor={light.color} shadowBlur={20} />
                        <Line points={[-18, 0, -12, 0, 12, 0, 18, 0, 0, -18, 0, -12, 0, 12, 0, 18]} stroke="#ffe8a6" strokeWidth={1.8} lineCap="round" />
                        <Line points={[-13, -13, -9, -9, 9, 9, 13, 13, 13, -13, 9, -9, -9, 9, -13, 13]} stroke="#ffe8a6" strokeWidth={1.4} lineCap="round" />
                      </>
                    )}
                    {light.type === 'spot' && (
                      <>
                        <Line
                          points={[0, -9, 16, 9, -16, 9]}
                          closed
                          fill={`${light.color}44`}
                          stroke="#ffe8a6"
                          strokeWidth={1.9}
                          rotation={light.angle + 90}
                        />
                        <Circle radius={5} fill={light.color} shadowColor={light.color} shadowBlur={16} />
                      </>
                    )}
                    {selected && (
                      <Group
                        x={handleX}
                        y={handleY}
                        draggable
                        onMouseDown={(event) => {
                          selectLight(light.id);
                          event.cancelBubble = true;
                        }}
                        onTap={(event) => {
                          selectLight(light.id);
                          event.cancelBubble = true;
                        }}
                        onDragEnd={(event) => {
                          updateAngleFromHandle(event);
                          event.cancelBubble = true;
                        }}
                        onDragMove={(event) => {
                          updateAngleFromHandle(event);
                          event.cancelBubble = true;
                        }}
                      >
                        <Circle
                          radius={8}
                          fill="#fff7cc"
                          stroke="#f8d978"
                          strokeWidth={1.6}
                          shadowColor="#f8d978"
                          shadowBlur={12}
                        />
                      </Group>
                    )}
                    {light.type === 'spot' && (
                      <Line
                        points={[0, 0, Math.cos(light.angle * Math.PI / 180) * 34, Math.sin(light.angle * Math.PI / 180) * 34]}
                        stroke="#ffe8a6"
                        strokeWidth={4}
                        lineCap="round"
                      />
                    )}
                  </Group>
                );
              })}
            </>
          )}
          {selectedId && activeTool === 'crop' && (() => {
            const selected = images.find(image => image.id === selectedId);
            if (!selected) return null;
            return (
              <Rect
                x={selected.x}
                y={selected.y}
                width={selected.width}
                height={selected.height}
                rotation={selected.rotation}
                stroke="#f8d978"
                strokeWidth={2}
                dash={[12, 8]}
                listening={false}
              />
            );
          })()}
          {marquee && activeTool === 'select' && (
            <Rect
              x={marquee.x}
              y={marquee.y}
              width={marquee.width}
              height={marquee.height}
              stroke="#f8d978"
              strokeWidth={2}
              dash={[10, 6]}
              fill="rgba(248, 217, 120, 0.08)"
              listening={false}
            />
          )}
        </Layer>
      </Stage>

      {isProcessing && processingTool === 'creative' && (
        <div className="creative-render-overlay" aria-hidden="true">
          <div className="creative-render-orbit">
            <Sparkles size={28} />
            <span>CREATING</span>
          </div>
          {creativeShapes.map((shape) => (
            <i
              key={shape.id}
              className={`creative-shape shape-${shape.shape}`}
              style={{
                left: `${shape.left}%`,
                top: `${shape.top}%`,
                width: `${shape.size}px`,
                height: `${shape.size}px`,
                animationDelay: shape.delay,
                animationDuration: shape.duration,
                '--shape-hue': shape.hue,
              } as React.CSSProperties}
            />
          ))}
        </div>
      )}

      {/* Custom Tool Cursor */}
      {(activeTool === 'erase' || activeTool === 'magic-grab' || activeTool === 'restore' || activeTool === 'inpaint') && (
        <div style={{
          position: 'absolute',
          pointerEvents: 'none',
          left: cursorPos.x,
          top: cursorPos.y,
          width: eraserSize * stageDisplayScale,
          height: eraserSize * stageDisplayScale,
          transform: 'translate(-50%, -50%)',
          borderRadius: '50%',
          border: `1px solid ${activeTool === 'magic-grab' ? 'rgba(147, 51, 234, 1)' : activeTool === 'inpaint' || activeTool === 'restore' ? 'rgba(125, 211, 252, 1)' : 'white'}`,
          boxShadow: `0 0 ${eraserHardness}px ${activeTool === 'magic-grab' ? 'rgba(147, 51, 234, 0.5)' : activeTool === 'inpaint' || activeTool === 'restore' ? 'rgba(125, 211, 252, 0.5)' : 'rgba(255,255,255,0.5)'}`,
          backgroundColor: activeTool === 'magic-grab' ? 'rgba(147, 51, 234, 0.2)' : activeTool === 'inpaint' ? 'rgba(80, 190, 255, 0.18)' : activeTool === 'restore' ? 'rgba(125, 211, 252, 0.18)' : 'rgba(255,255,255,0.1)',
          zIndex: 100
        }} />
      )}
      </div>
    </div>
  );
};
