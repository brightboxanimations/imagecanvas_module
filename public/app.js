function switchTab(tab) {
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.module').forEach(mod => mod.classList.remove('active'));
  
  if (tab === 'camera') {
    document.querySelector('.tab-btn:nth-child(1)').classList.add('active');
    document.getElementById('module-camera').classList.add('active');
  } else {
    document.querySelector('.tab-btn:nth-child(2)').classList.add('active');
    document.getElementById('module-extend').classList.add('active');
  }
}

// Interactive 3D Camera Grid Setup
const frontGrid = document.getElementById('front-grid');
const backGrid = document.getElementById('back-grid');
const statusLog = document.getElementById('status-log');
const cameraPrompt = document.getElementById('camera-prompt');
const cameraStatus = document.getElementById('camera-status');

let sourcePointData = null;
let targetPointData = null;
let currentCameraZoom = 1;

const cameraZoomSelect = document.getElementById('camera-zoom-select');
const cameraImageInner = document.getElementById('camera-image-inner');
if (cameraZoomSelect && cameraImageInner) {
  cameraZoomSelect.addEventListener('change', (e) => {
    currentCameraZoom = parseFloat(e.target.value);
    cameraImageInner.style.transform = `scale(${currentCameraZoom})`;
    if (sourcePointData && targetPointData && window.generateComplexCameraPrompt) {
      cameraPrompt.value = window.generateComplexCameraPrompt(
        sourcePointData.type, sourcePointData.index,
        targetPointData.type, targetPointData.index,
        currentCameraZoom
      );
    }
  });
}

function drawLaserLine(src, tgt) {
  let oldLine = document.getElementById('active-laser');
  if (oldLine) oldLine.remove();
  
  const getCoords = (data) => {
    const col = data.index % 3;
    const row = Math.floor(data.index / 3);
    const x = (col - 1) * (700 / 3);
    const y = (row - 1) * (400 / 3);
    const z = data.type === 'front' ? 150 : -150;
    return {x, y, z};
  };
  
  const s = getCoords(src);
  const t = getCoords(tgt);
  
  const dx = t.x - s.x;
  const dy = t.y - s.y;
  const dz = t.z - s.z;
  const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);
  
  const rotY = Math.atan2(dz, dx);
  const rotZ = Math.asin(dy / dist);
  
  const line = document.createElement('div');
  line.id = 'active-laser';
  line.className = 'laser-line';
  
  if (src.type === 'back') {
    line.style.color = 'rgba(255, 100, 150, 0.9)'; // Red
  } else {
    line.style.color = 'rgba(100, 200, 255, 0.9)'; // Blue
  }
  
  line.style.width = `${dist}px`;
  line.style.left = `400px`;
  line.style.top = `250px`;
  line.style.transform = `translate3d(${s.x}px, ${s.y}px, ${s.z}px) rotateY(${-rotY}rad) rotateZ(${rotZ}rad)`;
  
  document.querySelector('.container-3d').appendChild(line);
}

let selectedPoint = null;

function createGrid(container, type) {
  for (let i = 0; i < 9; i++) {
    const pt = document.createElement('div');
    pt.className = 'point';
    pt.dataset.type = type;
    pt.dataset.index = i;
    
    // Add camera icon SVG
    const icon = document.createElement('div');
    icon.className = 'camera-icon';
    icon.innerHTML = '🎥';
    pt.appendChild(icon);

    pt.addEventListener('click', () => {
      const pointData = { type, index: i };
      
      if (!sourcePointData || (sourcePointData && targetPointData)) {
        // Reset and set source
        sourcePointData = pointData;
        targetPointData = null;
        document.querySelectorAll('.point').forEach(p => {
          p.classList.remove('has-camera');
          p.style.boxShadow = '';
        });
        pt.classList.add('has-camera');
        let oldLine = document.getElementById('active-laser');
        if (oldLine) oldLine.remove();
        
        cameraStatus.textContent = `Camera placed at: ${type.toUpperCase()} point ${i+1}. Now click target.`;
        log(`Camera source set to ${type}-${i}`);
      } else {
        // Set target
        targetPointData = pointData;
        pt.style.boxShadow = '0 0 20px #fff'; // Highlight target
        
        drawLaserLine(sourcePointData, targetPointData);
        
        cameraStatus.textContent = `Target set to: ${type.toUpperCase()} point ${i+1}.`;
        log(`Camera target set to ${type}-${i}`);
        
        if (window.generateComplexCameraPrompt) {
          cameraPrompt.value = window.generateComplexCameraPrompt(
            sourcePointData.type, sourcePointData.index,
            targetPointData.type, targetPointData.index,
            currentCameraZoom
          );
        }
      }
    });
    
    container.appendChild(pt);
  }
}

createGrid(frontGrid, 'front');
createGrid(backGrid, 'back');

// Make the 3D scene draggable to rotate
const scene3d = document.querySelector('.container-3d');
let isSceneDragging = false;
let sceneStartX = 0, sceneStartY = 0;
let sceneRotX = 15, sceneRotY = -20;

document.getElementById('scene-3d').addEventListener('mousedown', (e) => {
  if (e.target.closest('.point')) return; // let points be clickable
  isSceneDragging = true;
  sceneStartX = e.clientX;
  sceneStartY = e.clientY;
});

document.addEventListener('mousemove', (e) => {
  if (!isSceneDragging) return;
  const deltaX = e.clientX - sceneStartX;
  const deltaY = e.clientY - sceneStartY;
  
  sceneRotY += deltaX * 0.5;
  sceneRotX -= deltaY * 0.5;
  
  scene3d.style.transform = `rotateX(${sceneRotX}deg) rotateY(${sceneRotY}deg)`;
  
  sceneStartX = e.clientX;
  sceneStartY = e.clientY;
});

document.addEventListener('mouseup', () => {
  isSceneDragging = false;
});

function log(msg) {
  statusLog.textContent = `[${new Date().toLocaleTimeString()}] ${msg}\n` + statusLog.textContent;
}

async function generate(module) {
  const models = Array.from(document.querySelectorAll(`#module-${module} .model-checkbox input:checked`)).map(input => input.value);
  
  if (models.length === 0) {
    alert('Please select at least one model.');
    return;
  }

  let prompt = '';
  let imageUrl = '';

  if (module === 'camera') {
    if (!selectedPoint) {
      alert('Please place the camera on a point first!');
      return;
    }
    prompt = cameraPrompt.value;
    imageUrl = 'bedroom.png'; // For the camera tool
  } else {
    let userPrompt = document.getElementById('extend-prompt').value.trim();
    let zoomText = '';
    if (typeof currentScale !== 'undefined' && currentScale < 1) {
      zoomText = ` The camera has zoomed out.`;
    }
    
    prompt = `Use exact same image 1 and complete the empty space with seamless background extension that should preserve same style, light and colors, seamlessly and logically completing the space.${zoomText}\n${userPrompt ? `{${userPrompt}}\n` : ''}The quality should match the same level of detail quality and 4k of the original image.`;
    
    imageUrl = 'panther.png'; // For the extend tool
  }

  log(`Initiating generation with PixVerse CLI...`);
  log(`Prompt: "${prompt}"`);
  log(`Models: ${models.join(', ')}`);

  const btn = document.querySelector(`#module-${module} .send-btn`);
  const originalText = btn.textContent;
  btn.textContent = 'Generating...';
  btn.disabled = true;

  try {
    const response = await fetch('http://localhost:3005/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, imageUrl, models })
    });
    const data = await response.json();
    
    if (data.ok) {
      data.results.forEach(res => {
        log(`✓ Success [${res.model}]: CLI process started.`);
      });
    } else {
      log(`Error: ${data.error}`);
    }
  } catch (err) {
    log(`Fetch error: ${err.message}`);
  } finally {
    btn.textContent = originalText;
    btn.disabled = false;
  }
}

// Image Extend Draggable Logic
const extendImage = document.querySelector('.extend-image');
let isDragging = false;
let startX, startY, initialX = 0, initialY = 0;
let xOffset = 0, yOffset = 0;
let currentScale = 1;
let currentRotation = 0;

const zoomSelect = document.getElementById('zoom-select');
if (zoomSelect) {
  zoomSelect.addEventListener('change', (e) => {
    currentScale = parseFloat(e.target.value);
    updateImageTransform();
  });
}

function updateImageTransform() {
  extendImage.style.transform = `translate3d(${xOffset}px, ${yOffset}px, 0) scale(${currentScale}) rotate(${currentRotation}deg)`;
}

extendImage.addEventListener('mousedown', dragStart);
document.addEventListener('mouseup', dragEnd);
document.addEventListener('mousemove', drag);

extendImage.addEventListener('wheel', (e) => {
  e.preventDefault();
  const zoomSensitivity = 0.05;
  if (e.deltaY < 0) {
    currentScale += zoomSensitivity; // Zoom in
  } else {
    currentScale -= zoomSensitivity; // Zoom out
  }
  // Constrain scale
  currentScale = Math.max(0.1, Math.min(currentScale, 4));
  updateImageTransform();
  
  if (zoomSelect) {
    const match = Array.from(zoomSelect.options).find(opt => parseFloat(opt.value) === Math.round(currentScale * 4) / 4);
    if (match) zoomSelect.value = match.value;
  }
}, { passive: false });

function dragStart(e) {
  initialX = e.clientX - xOffset;
  initialY = e.clientY - yOffset;
  if (e.target === extendImage) {
    isDragging = true;
    extendImage.style.cursor = 'grabbing';
  }
}

function dragEnd(e) {
  initialX = xOffset;
  initialY = yOffset;
  isDragging = false;
  extendImage.style.cursor = 'grab';
}

function drag(e) {
  if (isDragging) {
    e.preventDefault();
    const dx = e.clientX - initialX;
    const dy = e.clientY - initialY;
    
    if (e.altKey) {
      // Rotation Mode
      currentRotation += dx * 0.3; // Sensitivity
      initialX = e.clientX; // Reset to avoid compounding
    } else {
      // Pan Mode
      xOffset = dx;
      yOffset = dy;
    }
    updateImageTransform();
  }
}
extendImage.style.cursor = 'grab';

window.previewCrop = function() {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 450;
  const ctx = canvas.getContext('2d');
  
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  const imgWidth = extendImage.naturalWidth;
  const imgHeight = extendImage.naturalHeight;
  
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.translate(xOffset, yOffset);
  ctx.scale(currentScale, currentScale);
  ctx.rotate(currentRotation * Math.PI / 180);
  
  let drawWidth = imgWidth;
  let drawHeight = imgHeight;
  const maxWidth = canvas.width * 0.6;
  const maxHeight = canvas.height * 0.8;
  const ratio = Math.min(maxWidth / imgWidth, maxHeight / imgHeight);
  if (ratio < 1) {
    drawWidth *= ratio;
    drawHeight *= ratio;
  }
  
  ctx.drawImage(extendImage, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  ctx.restore();
  
  const dataUrl = canvas.toDataURL('image/png');
  const win = window.open();
  win.document.write(`<body style="background: #222; display: flex; flex-direction: column; justify-content: center; align-items: center; height: 100vh; margin: 0; font-family: sans-serif;"><h2 style="color:#fff; margin-bottom: 20px;">Transparent Crop Ready for Extension</h2><img style="box-shadow: 0 0 40px #000; border: 1px solid #444; max-width: 800px; width: 100%; background: repeating-conic-gradient(#444 0% 25%, #222 0% 50%) 50% / 20px 20px;" src="${dataUrl}"/><br/><a href="${dataUrl}" download="crop_reference.png" style="color: #fff; background: var(--accent, #d4af37); padding: 10px 20px; text-decoration: none; border-radius: 5px; font-weight: bold; margin-top: 20px;">Download Transparent 16:9 Canvas</a></body>`);
};

// --- IMAGE DRAG AND DROP REPLACEMENT ---

// 3D Camera Drop Zone
const sceneDropZone = document.querySelector('.container-3d');
sceneDropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  sceneDropZone.style.border = '2px dashed var(--accent)';
});
sceneDropZone.addEventListener('dragleave', (e) => {
  e.preventDefault();
  sceneDropZone.style.border = 'none';
});
sceneDropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  sceneDropZone.style.border = 'none';
  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
    const file = e.dataTransfer.files[0];
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        cameraImageInner.style.backgroundImage = `url('${e.target.result}')`;
        log(`New 3D Camera reference image loaded.`);
      };
      reader.readAsDataURL(file);
    }
  }
});

// Image Extend Drop Zone
const extendPreview = document.querySelector('.extend-preview');
const extendOverlay = document.querySelector('.extend-overlay');
extendPreview.addEventListener('dragover', (e) => {
  e.preventDefault();
  extendPreview.style.border = '2px dashed var(--accent)';
});
extendPreview.addEventListener('dragleave', (e) => {
  e.preventDefault();
  extendPreview.style.border = '1px solid var(--glass-border)';
});
extendPreview.addEventListener('drop', (e) => {
  e.preventDefault();
  extendPreview.style.border = '1px solid var(--glass-border)';
  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
    const file = e.dataTransfer.files[0];
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        extendImage.src = e.target.result;
        extendOverlay.style.backgroundImage = `url('${e.target.result}')`;
        log(`New Extend reference image loaded.`);
      };
      reader.readAsDataURL(file);
    }
  }
});
