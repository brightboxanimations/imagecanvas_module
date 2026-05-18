# Canvas AI Tools Plan

This editor needs two layers of tools:

1. Fast local canvas tools for layout, crop, masks, zoom, color, light, shadows, and non-destructive edits.
2. Real AI services for object selection, object removal, smart healing, focus separation, and prompt-based inpainting.

The current local Magic Grab color-grow algorithm is not enough for Canva-like behavior. It can guess a rough region, but it cannot reliably snap to a camel, cactus, character, or prop contour, and it cannot reconstruct the background behind the object with cinematic quality. Keep it only as a temporary fallback, then replace it.

## Real Magic Grab

Goal:
- User clicks or roughly brushes an object.
- The overlay snaps to the true visible contour of that object.
- The selected object becomes a new transparent layer.
- The original layer is healed so the removed object looks like it was never there.

Correct pipeline:

1. Capture the selected layer image plus the user prompt:
   - click point
   - rough brush mask
   - optional bounding box around the brush
   - optional negative click/background points
2. Send the image and prompt data to a segmentation model:
   - preferred: SAM 2/SAM/SlimSAM backend
   - browser option: Transformers.js WebGPU Segment Anything demo path, if performance is acceptable on this Mac
   - backend option: Python FastAPI with CUDA/MPS if available
3. Receive a binary alpha mask with confidence/IoU score.
4. Refine mask:
   - feather 1-3 px
   - remove tiny islands
   - close small holes
   - expand removal mask 6-20 px for better healing
5. Create object cutout layer:
   - transparent PNG from original pixels inside mask
   - keep original scale and position on canvas
6. Heal original background:
   - fast object removal: LaMa or MAT-style inpainting
   - creative replacement: SDXL/Flux/Gemini/nano-banana style inpainting endpoint using base image + white mask + prompt
7. Replace original layer URL with healed background URL.
8. Add the transparent cutout as a new selected layer.

Why:
- SAM is designed for promptable masks from points/boxes and can generate masks for objects in an image.
- LaMa is specifically strong for high-resolution object removal and periodic/structured background completion.
- Diffusion inpainting is for prompt-guided changes in a white masked area while preserving the black/unmasked area.

## Smart Inpaint / Freepik-Style Edit

Goal:
- User paints an area.
- User writes or dictates "change only this area to..."
- The rest of the image remains unchanged.
- Optional reference images can guide the new object, pose, texture, or style.

Correct pipeline:

1. Store the mask as an editable mask layer.
2. Export:
   - base image
   - white mask image where the edit should happen
   - text prompt
   - optional reference image list
   - model choice
3. Send to an inpainting endpoint:
   - local SDXL inpaint or similar for open-source workflow
   - external model adapter when the app has API access
4. Use mask blur/feather for clean seams.
5. Return result as either:
   - new layer above original, or
   - replacement of the selected layer, with history snapshot.

## Focus / Rack Focus

Goal:
- Blur background while foreground subject remains sharp, or reverse it.

Correct pipeline:

1. Use segmentation/depth:
   - SAM for selected subject masks
   - depth estimation for distance-based focus when no subject is selected
2. Apply variable blur:
   - keep selected mask sharp, blur inverse mask for background blur
   - or blur mask and keep background sharp for foreground blur
3. Store focus settings non-destructively.

## Backend Contract

Recommended endpoints:

```txt
POST /api/segment
input: image, points, boxes, roughMask
output: maskPng, bbox, score

POST /api/magic-grab
input: image, points/roughMask/box, healMode
output: cutoutPng, healedPng, bbox, maskPng

POST /api/inpaint
input: image, maskPng, prompt, referenceImages[], model, maskBlur
output: editedPng, metadata

POST /api/focus-mask
input: image, point/box/subjectMode
output: foregroundMaskPng, depthPng optional
```

## Implementation Order

1. Finish local editor quality:
   - zoom/scroll
   - non-destructive crop
   - color adjust panel
   - multi-light UI
   - mask drawing/history
2. Replace local Magic Grab with real `/api/magic-grab` service.
3. Add `/api/inpaint` for Photoshop/Freepik-style masked edits.
4. Add segmentation-backed focus blur.
5. Add history snapshots for every AI operation.

## Sources

- SAM documentation: https://huggingface.co/docs/transformers/en/model_doc/sam
- Meta Segment Anything repository: https://github.com/facebookresearch/segment-anything
- Transformers.js examples, including Segment Anything WebGPU: https://github.com/huggingface/transformers.js-examples
- LaMa inpainting: https://github.com/advimman/lama
- Hugging Face Diffusers inpainting guide: https://github.com/huggingface/diffusers/blob/main/docs/source/en/using-diffusers/inpaint.md
- Inpaint Anything, which combines SAM and inpainting models: https://github.com/geekyutao/Inpaint-Anything
