import React, { useState } from 'react';
import { Copy, GripVertical, Layers, Trash2, Wand2, Loader2 } from 'lucide-react';
import { useCanvasStore } from '../store/useCanvasStore';
import { magicGrabFromSelection } from '../services/magicGrab';

export const Sidebar: React.FC = () => {
  const { images, selectedId, setSelectedId, removeImage, updateImage, addImage, duplicateImage, moveImageLayer, activeTool, setActiveTool, eraserSize, eraserHardness, setEraserSize, setEraserHardness, backgroundColor, backgroundTransparent, setBackgroundColor, setBackgroundTransparent, showLightGizmo, setShowLightGizmo, lightSettings, setLightSettings } = useCanvasStore();
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('nano-banana-pro-2k');
  const [isGenerating, setIsGenerating] = useState(false);
  const selectedImage = images.find(i => i.id === selectedId);

  const createMagicGrabLayer = async () => {
    if (!selectedId || !selectedImage?.magicMask?.length) return;
    setIsGenerating(true);
    try {
      const result = await magicGrabFromSelection(selectedImage, selectedImage.magicMask);
      const scaleX = selectedImage.width / result.sourceWidth;
      const scaleY = selectedImage.height / result.sourceHeight;

      updateImage(selectedId, {
        url: result.healedUrl,
        magicMask: [],
        eraserLines: [],
      });

      addImage({
        id: `img_${Date.now()}_grabbed`,
        name: `${selectedImage.name || 'Layer'} grab`,
        url: result.cutoutUrl,
        x: selectedImage.x + result.bbox.x * scaleX,
        y: selectedImage.y + result.bbox.y * scaleY,
        width: result.bbox.width * scaleX,
        height: result.bbox.height * scaleY,
        rotation: selectedImage.rotation,
        isBackground: false,
        filters: { ...selectedImage.filters },
        eraserLines: [],
        magicMask: [],
      });
      setActiveTool('select');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerate = async () => {
    if (!prompt) return;
    setIsGenerating(true);
    try {
      const response = await fetch('http://localhost:3005/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, models: [model] })
      });
      const data = await response.json();
      if (data.ok && data.results.length > 0) {
        // Since it's mocked, we use a cinematic unsplash placeholder for demo purposes
        const generatedUrl = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1000&auto=format&fit=crop';
        
        const imgObj = new window.Image();
        imgObj.crossOrigin = 'Anonymous';
        imgObj.src = generatedUrl;
        imgObj.onload = () => {
          addImage({
            id: `img_${Date.now()}`,
            url: imgObj.src,
            x: 1280 / 2 - imgObj.width / 4,
            y: 720 / 2 - imgObj.height / 4,
            width: imgObj.width / 2,
            height: imgObj.height / 2,
            rotation: 0,
            isBackground: false,
            filters: {},
            eraserLines: []
          });
        };
      }
    } catch (e) {
      console.error("Generate error:", e);
      alert("Failed to connect to backend generation server.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="sidebar glass-panel" style={{ borderLeft: 'none', borderTop: 'none', borderBottom: 'none' }}>
      <div style={{ padding: '24px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase', color: '#fff' }}>
          Aisha Canvas
        </h2>
        <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', marginTop: '4px' }}>
          Cinematic AI Editor
        </p>
      </div>

      {/* Canvas Background */}
      <div style={{ padding: '18px 20px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <h3 style={{ fontSize: '14px', marginBottom: '12px', color: 'rgba(255,255,255,0.8)' }}>
          Canvas Background
        </h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {['#ffffff', '#0b1020', '#111827', '#f8d978', '#7dd3fc', '#f472b6', '#34d399'].map(color => (
            <button
              key={color}
              type="button"
              title={color}
              onClick={() => setBackgroundColor(color)}
              style={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                border: !backgroundTransparent && backgroundColor === color ? '2px solid white' : '1px solid rgba(255,255,255,0.28)',
                background: color,
                cursor: 'pointer',
              }}
            />
          ))}
          <label
            title="Hue color wheel"
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: '2px solid rgba(255,255,255,0.35)',
              background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)',
              cursor: 'pointer',
              position: 'relative',
              boxShadow: !backgroundTransparent ? `0 0 0 2px ${backgroundColor}` : 'none',
            }}
          >
            <span
              style={{
                position: 'absolute',
                inset: 9,
                borderRadius: '50%',
                background: backgroundColor,
                border: '1px solid rgba(0,0,0,0.35)',
              }}
            />
            <input
              type="color"
              value={backgroundColor}
              onChange={(e) => setBackgroundColor(e.target.value)}
              style={{ opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
            />
          </label>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px', fontSize: '13px', color: 'rgba(255,255,255,0.72)', cursor: 'pointer' }}>
          <input type="checkbox" checked={backgroundTransparent} onChange={(e) => setBackgroundTransparent(e.target.checked)} />
          Transparent checkerboard
        </label>
      </div>

      {/* AI Generation Prompt Box */}
      <div style={{ padding: '20px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <h3 style={{ fontSize: '14px', marginBottom: '12px', color: 'rgba(255,255,255,0.8)' }}>
          Pixverse Generator
        </h3>
        <textarea 
          className="glass-panel"
          style={{ 
            width: '100%', height: '80px', padding: '12px', 
            borderRadius: '8px', color: '#fff', border: '1px solid rgba(255,255,255,0.2)',
            resize: 'none', fontSize: '13px', outline: 'none'
          }}
          placeholder="Describe an image to generate..."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
          <select 
            className="glass-panel" 
            style={{ flexGrow: 1, padding: '8px', borderRadius: '6px', color: '#fff', outline: 'none', appearance: 'none' }}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="nano-banana-pro-2k">Nano Banana Pro 2K</option>
            <option value="gpt2-2k-medium">GPT2 2K Medium</option>
            <option value="nano-banana-2">Nano Banana 2</option>
          </select>
          <button 
            className="glass-button" 
            style={{ background: 'rgba(80, 150, 255, 0.2)' }}
            onClick={handleGenerate}
            disabled={isGenerating || !prompt}
          >
            {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} 
            {isGenerating ? 'Wait...' : 'Generate'}
          </button>
        </div>
      </div>

      {/* Layer Stack */}
      <div style={{ padding: '20px', flexGrow: 1, overflowY: 'auto' }}>
        <h3 style={{ fontSize: '14px', marginBottom: '12px', color: 'rgba(255,255,255,0.8)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Layers size={16} /> Layers
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {images.map((img, idx) => (
            <div 
              key={img.id}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/plain', img.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const draggedId = e.dataTransfer.getData('text/plain');
                if (draggedId && draggedId !== img.id) moveImageLayer(draggedId, idx);
              }}
              onClick={() => setSelectedId(img.id)}
              className={`glass-panel ${selectedId === img.id ? 'active' : ''}`}
              style={{ 
                padding: '12px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                cursor: 'pointer', border: selectedId === img.id ? '1px solid rgba(80, 150, 255, 0.5)' : ''
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <GripVertical size={14} color="rgba(255,255,255,0.3)" />
                <span style={{ fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{img.name || `Layer ${idx + 1}`}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Copy
                  size={14}
                  color="rgba(255,255,255,0.4)"
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    duplicateImage(img.id);
                  }}
                />
                <Trash2 
                  size={14} 
                  color="rgba(255,255,255,0.4)" 
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeImage(img.id);
                  }}
                />
              </div>
            </div>
          ))}
          {images.length === 0 && (
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.4)', textAlign: 'center', padding: '20px 0' }}>
              No layers yet
            </div>
          )}
        </div>
      </div>

      {/* Tool Properties (Eraser) */}
      {(activeTool === 'erase' || activeTool === 'restore') && (
        <div style={{ padding: '20px', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
          <h3 style={{ fontSize: '14px', marginBottom: '12px', color: 'rgba(255,255,255,0.8)' }}>
            {activeTool === 'restore' ? 'Restore Brush' : 'Eraser Properties'}
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Size</span><span>{eraserSize}px</span>
              </div>
              <input type="range" min="5" max="200" value={eraserSize} onChange={(e) => setEraserSize(parseInt(e.target.value))} />
            </div>
            {activeTool === 'erase' && <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Soft Edge</span><span>{eraserHardness}px</span>
              </div>
              <input type="range" min="0" max="50" value={eraserHardness} onChange={(e) => setEraserHardness(parseInt(e.target.value))} />
            </div>}
            {activeTool === 'restore' && selectedId && selectedImage && (
              <button
                className="glass-button"
                style={{ width: '100%', padding: '8px', fontSize: '12px' }}
                onClick={() => updateImage(selectedId, { eraserLines: [], magicMask: [] })}
              >
                Restore All Erased Pixels
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tool Properties (Magic Grab) */}
      {activeTool === 'magic-grab' && (
        <div style={{ padding: '20px', borderTop: '1px solid rgba(255,255,255,0.1)', background: 'rgba(147, 51, 234, 0.05)' }}>
          <h3 style={{ fontSize: '14px', marginBottom: '8px', color: '#d9a0ff' }}>
            Magic Grab
          </h3>
          <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)', marginBottom: '16px' }}>
            Local safe mode lifts the brushed crop without damaging the source. Exact contours and clean background healing need SAM + inpainting.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Brush Size</span><span>{eraserSize}px</span>
              </div>
              <input type="range" min="5" max="200" value={eraserSize} onChange={(e) => setEraserSize(parseInt(e.target.value))} />
            </div>
          </div>
          <button 
            className="glass-button" 
            style={{ width: '100%', background: 'rgba(147, 51, 234, 0.8)', padding: '10px', fontSize: '14px', fontWeight: 'bold' }}
            disabled={!selectedId || isGenerating}
            onClick={() => {
              if (!selectedId) return;
              createMagicGrabLayer().catch((error) => {
                console.error(error);
                alert('Magic Grab failed. Try brushing a larger area on the selected layer.');
              });
            }}
          >
            Grab Selection
          </button>
        </div>
      )}

      {/* Tool Properties (Crop) */}
      {activeTool === 'crop' && selectedId && selectedImage && (
        <div style={{ padding: '20px', borderTop: '1px solid rgba(255,255,255,0.1)', background: 'rgba(248, 217, 120, 0.04)' }}>
          <h3 style={{ fontSize: '14px', marginBottom: '8px', color: '#f8d978' }}>
            Crop
          </h3>
          <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)', marginBottom: '14px' }}>
            Non-destructive crop. Use Select to resize or move the cropped layer.
          </p>
          {(['left', 'right', 'top', 'bottom'] as const).map(side => (
            <div key={side} style={{ marginBottom: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)', textTransform: 'capitalize' }}>
                <span>{side}</span><span>{Math.round(((selectedImage.crop?.[side] || 0) * 100))}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="45"
                value={Math.round((selectedImage.crop?.[side] || 0) * 100)}
                onChange={(e) => {
                  const value = parseInt(e.target.value, 10) / 100;
                  const crop = { left: 0, right: 0, top: 0, bottom: 0, ...(selectedImage.crop || {}) };
                  crop[side] = value;
                  if (crop.left + crop.right > 0.9) crop[side === 'left' ? 'right' : 'left'] = 0.9 - value;
                  if (crop.top + crop.bottom > 0.9) crop[side === 'top' ? 'bottom' : 'top'] = 0.9 - value;
                  updateImage(selectedId, { crop });
                }}
              />
            </div>
          ))}
          <button className="glass-button" style={{ width: '100%', padding: '8px', fontSize: '12px' }} onClick={() => updateImage(selectedId, { crop: { left: 0, right: 0, top: 0, bottom: 0 } })}>
            Reset Crop
          </button>
        </div>
      )}

      {/* Light Source Controls */}
      {showLightGizmo && (
        <div style={{ padding: '20px', borderTop: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255, 240, 200, 0.04)' }}>
          <h3 style={{ fontSize: '14px', marginBottom: '8px', color: '#fff0c8' }}>
            Light Source
          </h3>
          <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)', marginBottom: '14px' }}>
            Drag the light on canvas. These controls affect highlights and shadow direction.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}>
              Type
              <select
                className="glass-panel"
                value={lightSettings.type}
                onChange={(e) => setLightSettings({ type: e.target.value as any })}
                style={{ width: 120, padding: '6px', borderRadius: 6, color: '#fff' }}
              >
                <option value="softbox">Softbox</option>
                <option value="point">Point</option>
                <option value="spot">Spot</option>
              </select>
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}>
              Color
              <input
                type="color"
                value={lightSettings.color}
                onChange={(e) => setLightSettings({ color: e.target.value })}
                style={{ width: 42, height: 28, borderRadius: 8, border: '1px solid rgba(255,255,255,0.25)', background: 'transparent' }}
              />
            </label>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Intensity</span><span>{Math.round(lightSettings.intensity * 100)}%</span>
              </div>
              <input type="range" min="0" max="1" step="0.01" value={lightSettings.intensity} onChange={(e) => setLightSettings({ intensity: parseFloat(e.target.value) })} />
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Spread</span><span>{lightSettings.spread}px</span>
              </div>
              <input type="range" min="80" max="1200" value={lightSettings.spread} onChange={(e) => setLightSettings({ spread: parseFloat(e.target.value) })} />
            </div>
          </div>
        </div>
      )}

      {/* Layer Properties */}
      {selectedId && (
        <div style={{ padding: '20px', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
          <h3 style={{ fontSize: '14px', marginBottom: '12px', color: 'rgba(255,255,255,0.8)' }}>
            Layer Properties
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer', marginBottom: '8px' }}>
              <input 
                type="checkbox" 
                checked={selectedImage?.castShadow || false}
                onChange={(e) => {
                  updateImage(selectedId, { castShadow: e.target.checked });
                  if (e.target.checked) setShowLightGizmo(true);
                }}
              />
              Drop Shadow
            </label>
            {selectedImage?.castShadow && (
              <div style={{ marginLeft: '24px', display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'rgba(255,255,255,0.7)' }}><span>Distance</span></div>
                <input type="range" min="0" max="160" value={selectedImage?.shadowConfig?.distance || 15} onChange={(e) => updateImage(selectedId, { shadowConfig: { ...(selectedImage?.shadowConfig || {}), distance: parseFloat(e.target.value) } as any })} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'rgba(255,255,255,0.7)' }}><span>Angle</span></div>
                <input type="range" min="0" max="360" value={selectedImage?.shadowConfig?.angle || 90} onChange={(e) => updateImage(selectedId, { shadowConfig: { ...(selectedImage?.shadowConfig || {}), angle: parseFloat(e.target.value) } as any })} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'rgba(255,255,255,0.7)' }}><span>Blur</span></div>
                <input type="range" min="0" max="120" value={selectedImage?.shadowConfig?.blur || 40} onChange={(e) => updateImage(selectedId, { shadowConfig: { ...(selectedImage?.shadowConfig || {}), blur: parseFloat(e.target.value) } as any })} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'rgba(255,255,255,0.7)' }}><span>Opacity</span></div>
                <input type="range" min="0" max="1" step="0.05" value={selectedImage?.shadowConfig?.opacity || 0.7} onChange={(e) => updateImage(selectedId, { shadowConfig: { ...(selectedImage?.shadowConfig || {}), opacity: parseFloat(e.target.value) } as any })} />
              </div>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer', marginBottom: '8px' }}>
              <input 
                type="checkbox" 
                checked={selectedImage?.hasReflection || false}
                onChange={(e) => updateImage(selectedId, { hasReflection: e.target.checked })}
              />
              Floor Reflection
            </label>
            {selectedImage?.hasReflection && (
              <div style={{ marginLeft: '24px', display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'rgba(255,255,255,0.7)' }}><span>Offset Y</span></div>
                <input type="range" min="0" max="160" value={selectedImage?.reflectionConfig?.offsetY || 0} onChange={(e) => updateImage(selectedId, { reflectionConfig: { ...(selectedImage?.reflectionConfig || {}), offsetY: parseFloat(e.target.value) } as any })} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'rgba(255,255,255,0.7)' }}><span>Skew X (Perspective)</span></div>
                <input type="range" min="-2" max="2" step="0.1" value={selectedImage?.reflectionConfig?.skewX || 0} onChange={(e) => updateImage(selectedId, { reflectionConfig: { ...(selectedImage?.reflectionConfig || {}), skewX: parseFloat(e.target.value) } as any })} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'rgba(255,255,255,0.7)' }}><span>Opacity</span></div>
                <input type="range" min="0" max="1" step="0.05" value={selectedImage?.reflectionConfig?.opacity || 0.3} onChange={(e) => updateImage(selectedId, { reflectionConfig: { ...(selectedImage?.reflectionConfig || {}), opacity: parseFloat(e.target.value) } as any })} />
              </div>
            )}

            {/* Color Grading Sliders */}
            <h4 style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)', marginTop: '8px', marginBottom: '4px', textTransform: 'uppercase' }}>Color Grade</h4>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Brightness</span>
                <span>{Math.round((images.find(i => i.id === selectedId)?.filters.brightness || 0) * 100)}</span>
              </div>
              <input 
                type="range" min="-1" max="1" step="0.05"
                value={images.find(i => i.id === selectedId)?.filters.brightness || 0}
                onChange={(e) => updateImage(selectedId, { filters: { ...images.find(i => i.id === selectedId)?.filters, brightness: parseFloat(e.target.value) } })}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Contrast</span>
                <span>{Math.round((images.find(i => i.id === selectedId)?.filters.contrast || 0))}</span>
              </div>
              <input 
                type="range" min="-100" max="100" step="1"
                value={images.find(i => i.id === selectedId)?.filters.contrast || 0}
                onChange={(e) => updateImage(selectedId, { filters: { ...images.find(i => i.id === selectedId)?.filters, contrast: parseFloat(e.target.value) } })}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>
                <span>Saturation</span>
                <span>{Math.round((images.find(i => i.id === selectedId)?.filters.saturation || 0) * 100)}</span>
              </div>
              <input 
                type="range" min="-2" max="2" step="0.1"
                value={images.find(i => i.id === selectedId)?.filters.saturation || 0}
                onChange={(e) => updateImage(selectedId, { filters: { ...images.find(i => i.id === selectedId)?.filters, saturation: parseFloat(e.target.value) } })}
              />
            </div>
            
            {/* Cinematic Presets */}
            <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
              <button 
                className="glass-button" style={{ flexGrow: 1, padding: '6px', fontSize: '11px' }}
                onClick={() => updateImage(selectedId, { filters: { brightness: -0.1, contrast: 20, saturation: -0.5 } })}
              >
                Noir
              </button>
              <button 
                className="glass-button" style={{ flexGrow: 1, padding: '6px', fontSize: '11px' }}
                onClick={() => updateImage(selectedId, { filters: { brightness: 0.1, contrast: 10, saturation: 1.2 } })}
              >
                Vibrant
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
