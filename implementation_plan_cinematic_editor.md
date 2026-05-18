# Implementation Plan: Cinematic AI Image Editor

## 1. Project Vision
To create a high-fidelity image editing suite tailored for rapid prototyping in the Aisha Cannes Showcase. This editor will bridge the gap between traditional design tools (Canva) and advanced AI manipulation (Stable Diffusion/Pixverse), allowing for seamless integration of generated assets into cinematic collages.

---

## 2. Technical Architecture

### Frontend (The Editor)
- **Framework**: React (Vite)
- **Canvas Engine**: `Konva.js` / `react-konva`. 
  - *Why?* Better handling of complex layering, event listening (drag/drop), and built-in filter support compared to raw Canvas API.
- **State Management**: Zustand (lightweight, perfect for canvas state).
- **Styling**: Vanilla CSS (Cinematic Dark Mode / Glassmorphism).

### Backend (The AI Engine)
- **Server**: Node.js (Express) - existing `server.js` in this folder.
- **CLI Integration**: Wrapper for `pixverse-cli`.
- **AI Models**:
  - **BG Removal**: RMBG-1.4 (via Transformers.js in the browser) or BiRefNet (via Python backend for ultimate hair detail).
  - **Inpainting**: SDXL Inpainting (via local Python script or API).

---

## 3. Feature Breakdown & Implementation

### A. Layers & Canvas (The Canva Core)
- **Canvas Setup**: A responsive container with a fixed aspect ratio (e.g., 16:9).
- **Layer List**: A sidebar showing thumbnails of all images on the canvas.
- **Selection Logic**: Clicking an image focuses it, revealing transform handles (Rotate, Scale, Flip).
- **Crop Tool**: A non-destructive crop using Konva's `clip` property.

### B. "Perfect" Background Removal
- **Method**: 
  1. Use **RMBG-1.4**. It is currently the best open-source model for hair.
  2. Implement **Alpha Matting**: Use a secondary pass to refine the edges.
  3. **Manual Eraser**: A brush tool that modifies the image's alpha channel directly for precision.
- **Isolation**: A "Magic Selection" tool using **Segment Anything (SAM)** to click and isolate specific objects.

### C. Smart Inpainting ("Grab & Heal")
- **Mechanism**:
  1. User selects a part of an image.
  2. The part is duplicated into a new layer.
  3. The original area is masked and sent to the backend.
  4. The backend uses a "Content-Aware Fill" (Inpainting) model to reconstruct the background as if the object was never there.

### D. Cinematic Lighting & Shadows
- **Dynamic Shadows**:
  - A "Drop Shadow" component that calculates position based on a global "Sun" gizmo.
  - Properties: `offset`, `blur`, `opacity`, `color`.
- **Reflections**:
  - An "Environment Reflection" toggle. It creates a blurred, inverted duplicate of the layer on the "floor" plane.
- **Directional Light**:
  - A UI-controlled light source (Point/Directional).
  - **Edge Lighting (Rim Light)**: A shader-like effect that adds a bright highlight to the edges of isolated subjects based on the light direction.

### E. Professional Color Suite
- **Sliders**: 
  - `Brightness`, `Contrast`, `Exposure`, `Saturation`, `Vibrance`.
  - `Tint` (Green-Magenta), `Temperature` (Blue-Yellow).
  - `High/Low` (Whites/Blacks).
- **Presets**: Cinematic LUTs (Teal & Orange, Noir, Dreamy).

### F. AI Generation (Pixverse CLI)
- **Prompt Box**: A floating modal that supports the specified models:
  - `GPT2 2K Medium`
  - `Nano Banana 2`
  - `Nano Banana Pro 2K` (16:9 default)
- **Workflow**: User inputs prompt -> Backend calls `pixverse-cli` -> Image is downloaded to `/public` -> Automatically added to Canvas.

---

## 4. Implementation Steps

### Step 1: Foundation (UI & Konva)
- Initialize Vite project.
- Implement the "Canvas" component with draggable layers.
- Build the "Property Panel" for basic transforms (Crop, Flip).

### Step 2: AI Background Removal
- Integrate `transformers.js` for client-side RMBG-1.4.
- Implement the "Remove Background" button with a loading state.
- Add the manual eraser brush.

### Step 3: The Lighting System
- Create the "Light Source" gizmo.
- Implement the shadow and reflection logic (Konva `Group` with calculated offsets).

### Step 4: Backend & Generation
- Update `server.js` to handle mask-based inpainting.
- Connect the Prompt Box to the `pixverse-cli` endpoint.

### Step 5: Color Grading & Polish
- Add the GLSL/CSS filter sliders.
- Final UI polish (Cinematic styling).

---

## 5. Research Items
1. **SAM (Segment Anything)**: Check performance of `segment-anything-js` for real-time object isolation.
2. **Inpainting Models**: Evaluate if `pixverse-cli` supports an "edit" mode for inpainting, or if a separate SDXL instance is needed.
3. **WebGL Rim Lighting**: Prototype a shader that uses the alpha mask to generate directional highlights.
