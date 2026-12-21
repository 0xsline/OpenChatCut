// The category order belongs to the pinned model. Never infer it from class indices
// of an unrelated segmenter: the one-channel portrait model means foreground.
export function foregroundChannels(labels: string[], excludeAccessories: boolean) {
  if (labels.join(',') !== 'background,hair,body-skin,face-skin,clothes,others') {
    throw new Error('Unexpected body segmenter labels.');
  }
  return { background: 0, other: excludeAccessories ? 5 : undefined };
}

export function combinePersonConfidence(
  output: Float32Array, background: Float32Array, other?: Float32Array,
) {
  if (background.length !== output.length || (other && other.length !== output.length)) {
    throw new Error('Mismatched body masks.');
  }
  for (let i = 0; i < output.length; i++) {
    const person = 1 - background[i]! - (other?.[i] ?? 0);
    output[i] = Number.isFinite(person) ? Math.max(0, Math.min(1, person)) : 0;
  }
}
