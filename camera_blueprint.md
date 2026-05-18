# 3D Camera Rotation & Image Extend Blueprint

## Position Variables (Grid Points)
The 3D space contains an image in the center. There are two grids (Front and Back), each with 9 points (3x3).

**FRONT GRID (magenta glow, in front of the image):**
- front-top-left
- front-top-center
- front-top-right
- front-center-left
- front-center
- front-center-right
- front-bottom-left
- front-bottom-center
- front-bottom-right

**BACK GRID (blue glow, behind the image):**
- back-top-left
- back-top-center
- back-top-right
- back-center-left
- back-center
- back-center-right
- back-bottom-left
- back-bottom-center
- back-bottom-right

## Angle Variables (Camera Rotation)
The camera can be rotated around its anchor point in 45° increments:
- **0°**: facing forward
- **45°**: diagonal right
- **90°**: facing right
- **135°**: diagonal back-right
- **180°**: facing backward/opposite
- **225°**: diagonal back-left
- **270°**: facing left
- **315°**: diagonal front-left

## Zoom Variables
**Zoom Out (uses transparent canvas extend logic):**
- 25%, 50%, 75%, 100%

**Zoom In (uses crop + prompt description):**
- 25%, 50%, 75%, 100%, 200%

## Combined Prompt Template
When generating an image from a specific 3D camera position and angle, the system will use this template structure:

Use image 1 and create another projection of the exact same space.
Only the camera angle and position changes.
Camera is now positioned at [{POSITION_VAR}],
facing [{ANGLE_VAR}] from the original viewpoint.
[{USER_NOTE if provided}]
The image's objects, positions, architecture, and characters
must remain exactly the same as reference image 1.
Only the camera perspective changes.
