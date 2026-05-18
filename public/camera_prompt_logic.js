function generateComplexCameraPrompt(srcType, srcIndex, tgtType, tgtIndex, zoom = 1, userNote = '') {
  const rowWords = ['top', 'middle', 'bottom'];
  const colWords = ['left', 'center', 'right'];
  
  const srcRow = rowWords[Math.floor(srcIndex / 3)];
  const srcCol = colWords[srcIndex % 3];
  const tgtRow = rowWords[Math.floor(tgtIndex / 3)];
  const tgtCol = colWords[tgtIndex % 3];

  let promptText = `Use image 1 and create another projection of the exact same space.\nOnly the camera angle and position changes.\n`;

  // Rule: If target is back grid (red dots)
  let isBackTarget = (tgtType === 'back');
  if (isBackTarget) {
    promptText += `Camera turns 180 degrees to reveal the back (opposite) view of the space not visible on this image and that should be consistent with the style, architecture and light of the original space.\n`;
  }

  let targetSpaceName = isBackTarget ? "back (opposite side of the image)" : "space";

  let srcPosStr = srcCol.toUpperCase() + " SIDE";
  if (srcCol === 'center') srcPosStr = 'CENTER';

  let lookTowardsStr = tgtCol.toUpperCase() + " " + (tgtRow === 'top' ? 'UP' : tgtRow === 'bottom' ? 'DOWN' : 'FRONT');

  let revealVertical = '';
  if (srcRow === 'top' && tgtRow === 'bottom') {
    revealVertical = 'down side (topdown view)';
  } else if (srcRow === 'bottom' && tgtRow === 'top') {
    revealVertical = 'upper side (low angle view tilting up)';
  } else if (tgtRow === 'top') {
    revealVertical = 'top down side';
  } else if (tgtRow === 'bottom') {
    revealVertical = 'low angle';
  } else {
    revealVertical = 'front side';
  }

  let revealingStr = `revealing the ${tgtCol} ${revealVertical} of the ${targetSpaceName}`;

  let actionDesc = `Camera is now positioned on the ${srcPosStr} looking towards the ${lookTowardsStr} SIDE of the space, ${revealingStr}.`;

  let zoomDesc = '';
  if (zoom < 1) zoomDesc = ` The camera has pulled back, showing ${(1/zoom)*100}% more of the environment.`;
  else if (zoom > 1) zoomDesc = ` The camera has zoomed in closely on the subject at ${zoom*100}% scale.`;

  promptText += `${actionDesc}${zoomDesc}\n${userNote ? `[${userNote}]\n` : ''}The image's objects, positions, architecture, and characters must remain exactly the same as reference image 1.\nOnly the camera perspective changes.`;

  return promptText;
}

// Export for browser
window.generateComplexCameraPrompt = generateComplexCameraPrompt;
