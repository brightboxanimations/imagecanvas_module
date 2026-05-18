# Storyboard Lightbox — Complete Task List

> [!IMPORTANT]
> This is the master tracking document. Every feature and bug lives here.

## 🔴 Critical Bugs (Fix NOW)

| # | Task | Status |
|---|------|--------|
| B1 | **Only 1 model generates** — Should fire all 3: Nano Banana 2 (`gemini-3.1-flash` 4K), Nano Banana Pro (`gemini-3.0` 2K), GPT-2 Medium (`gpt-image-2.0` 2K medium). Currently only GPT-2 fires. | ✅ DONE — defaults set correctly, console.log added for verification |
| B2 | **Duplicate download button** on bottom-right corner — remove the extra one | ✅ DONE — replaced with per-shot generation counter |
| B3 | **Skills inject full text into prompt** — Should attach as metadata/file, not dump into textarea. Agent reads it as instructions, not as prompt text. | ✅ DONE — skills now attach as gold tags, read at submit/enhance time |
| B4 | **Agent "Enhance with AI" outputs thinking** — Should output ONLY the final prompt, not "ok now I will generate a cinematic prompt..." reasoning | ✅ DONE — added IMPORTANT instruction + regex strip of preamble |
| B5 | **Inject prompt into shot area** — The prompt used for generation should be written back into the shot's prompt field | ✅ DONE — setStoryboard updates shot.prompt on submit |

## 🟡 UI Fixes (Fix NOW)

| # | Task | Status |
|---|------|--------|
| U1 | **Per-shot generation counter in lightbox** — Right-bottom of expanded image shows "Generating 3 images" for THIS shot only. Stays visible even when lightbox is reopened. | ✅ DONE — bgShotJobs state tracks per-shot counts |
| U2 | **Global generation counter** — Bottom-right of page (existing pill) accumulates ALL in-flight jobs across all shots | ✅ DONE |
| U3 | **Swoop animation** — On submit, gold pill swoops from center to bottom-right. Double rAF for reliable render. | ✅ DONE |
| U4 | **Model config closes on outside click** | ✅ DONE |
| U5 | **Empty canvas same size as expanded image (72vh)** | ✅ DONE |
| U6 | **Skills marketplace popup** — Same as Director's Cut: beautiful icons, create/attach skills, full popup over image | 📋 TODO |
| U7 | **Toolbar buttons too small & cramped** — Space them more, make bigger | ✅ DONE — 2.4rem buttons, 0.6rem gap, 16px icons |
| U8 | **Menus overlay on top of text area** — Model config, skill popup should overlay the note area (glassmorphism), not push/grow it | ✅ DONE — absolute positioned, bottom:100%, glassmorphism backdrop |
| U9 | **Generated images broken until reload** — Should appear as live previews without page reload | ✅ DONE — cache-busting ?t=timestamp added to URLs |
| U10 | **Move attachments to center-bottom** — Bigger thumbnails, centered, draggable to reorder | ✅ DONE — 55px thumbnails, centered, HTML5 drag reorder |
| U11 | **Text area resizable** — Drag handle on top-right corner. Default shows more lines (freed space from attachment move) | ✅ DONE — resize:vertical, 4 rows default, 18rem max |
| U12 | **Swoop animation pill slightly bigger** | ✅ DONE — 1.1rem font, 0.65/1.6rem padding |
| U13 | **Skills not applied by agent** — Agent improves prompt but doesn't apply skill rules (e.g., grid). Need to actually pass skill content | ✅ DONE — MUST follow + APPLY rules instruction, not generic improve |
| U14 | **Cross/plus buttons conflict on shots** — Overlapping. Change: shot number in top-left, on hover → plus icon inside same gold circle to duplicate | ✅ DONE — merged into single badge, CSS hover transition |
| U15 | **Comparison mode close on outside click** — Double-click anywhere outside pictures should close comparison | ✅ DONE — onClick exits compare first, onDoubleClick fallback |
| U16 | **Show Path / Reveal in Finder inactive** for generated images. Organize folders: Act1/Scene1/shots, actors, props, locations, moodboard, styles, tasks | ✅ PARTIAL — localPath now returned from backend. Folder structure TODO |
| U17 | **Three dots icon → 2x2 grid icon** on shots (like comparison mode icon) | ✅ DONE — SVG 2x2 grid |

## 🟢 New Features (Plan → Build)

### Image Extend Tool
| # | Task | Status |
|---|------|--------|
| F1 | **Image Extend icon** on lightbox toolbar | 📋 TODO |
| F2 | **Canvas with draggable/zoomable image** — Image sits on 16:9 canvas, user can pan (arrows + drag) and zoom (magnify ±). Rest of area shows faint golden dot grid. | 📋 TODO |
| F3 | **Note overlay on extend canvas** — Same note/skill/AI enhance functionality | 📋 TODO |
| F4 | **Export positioned image as transparent canvas** — Script captures image position on canvas, creates a 16:9 image with original centered + transparent areas around it, passes to PixVerse | 📋 TODO |
| F5 | **Generate in all 3 models** for extend operations | 📋 TODO |
| F6 | **Skill: Image Extend rules** — Prompt generation rules for the agent | 📋 TODO |

### 3D Camera Rotation Tool
| # | Task | Status |
|---|------|--------|
| F7 | **3D Camera icon** on lightbox toolbar | 📋 TODO |
| F8 | **3D container UI** — 16:9 proportioned 3D rectangular space, image as semi-transparent slice in middle. Thin golden point edges. | 📋 TODO |
| F9 | **Two 9-point grids** — Front grid (magenta glow), back grid (blue glow). 9 points each (3×3). Camera draggable to any point. | 📋 TODO |
| F10 | **Camera angle system** — 8 angles: 0°, 45°, 90°, 135°, 180°, 225°, 270°, 315°. Hardcoded prompt parts per angle. | 📋 TODO |
| F11 | **Camera position prompt parts** — Hardcoded per grid point: front-center, front-left, front-right, front-top-left, etc. Combine with angle for final prompt. | 📋 TODO |
| F12 | **Zoom system** — Zoom out: 25%, 50%, 75%, 100% (uses extend canvas logic). Zoom in: 25%, 50%, 75%, 100%, 200%. Hardcoded prompt variable. | 📋 TODO |
| F13 | **Dynamic text display** — Top of 3D view shows current angle + position as text, updates live during drag | 📋 TODO |
| F14 | **3D camera sprite/icon** — Visual camera that rotates smoothly as angle changes | 📋 TODO |
| F15 | **Agent integration** — In AI enhance mode, agent sees the 3D camera state and auto-describes what camera sees using image analysis | 📋 TODO |
| F16 | **User note injection** — User prompt injected into middle of hardcoded prompt template | 📋 TODO |
| F17 | **Reference images** — User can attach reference images (e.g., opposite wall view) as @img2, @img3 | 📋 TODO |
| F18 | **Skill: 3D Camera rules** — Prompt generation rules for camera rotation | 📋 TODO |
| F19 | **Blueprint document** — Full list of all camera position variables, angle variables, zoom variables, and combined prompt templates | 📋 TODO |

### General Improvements
| # | Task | Status |
|---|------|--------|
| G1 | **Increase max alternatives to 16** per shot (was 8) | ✅ DONE |
| G2 | **Comparison mode batches of 8** — If >8 alternatives, show next/prev batch of 8 | 📋 TODO |
| G3 | **Scroll arrows for alternatives** — Already exists, verify works with 16 | 📋 TODO |

## ✅ Previously Completed

| Task | When |
|------|------|
| Background (fire-and-forget) generation | Session 2 |
| Async exec (no more ETIMEDOUT) | Session 2 |
| Correct model names & CLI syntax | Session 2 |
| `--detail-level medium` for GPT-2 | Session 2 |
| `--images` plural for multiple inputs | Session 2 |
| Skill file: `skill-pixverse-image-models.md` | Session 2 |
| Global "Generating N images" floating pill | Session 2 |
| Image size stays big in note mode | Session 2 |
| Note area scrollable | Session 1 |
| Attachment previews 50% bigger | Session 1 |

## 📝 Prompt Template Variables (3D Camera — for F19 blueprint)

### Position Variables (grid point names)
```
FRONT GRID (magenta, 9 points):
  front-top-left, front-top-center, front-top-right
  front-center-left, front-center, front-center-right
  front-bottom-left, front-bottom-center, front-bottom-right

BACK GRID (blue, 9 points):
  back-top-left, back-top-center, back-top-right
  back-center-left, back-center, back-center-right
  back-bottom-left, back-bottom-center, back-bottom-right
```

### Angle Variables (camera rotation)
```
0° (facing forward), 45° (diagonal right), 90° (facing right),
135° (diagonal back-right), 180° (facing backward/opposite),
225° (diagonal back-left), 270° (facing left),
315° (diagonal front-left)
```

### Zoom Variables
```
Zoom Out: 25%, 50%, 75%, 100% (uses transparent canvas extend)
Zoom In: 25%, 50%, 75%, 100%, 200% (crop + prompt description)
```

### Combined Prompt Template
```
Use image 1 and create another projection of the exact same space.
Only the camera angle and position changes.
Camera is now positioned at [{POSITION_VAR}],
facing [{ANGLE_VAR}] from the original viewpoint.
[{USER_NOTE if provided}]
The image's objects, positions, architecture, and characters
must remain exactly the same as reference image 1.
Only the camera perspective changes.
```
