import { stat, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { NormalizationInfo } from './media-normalization.ts';

// Retain some room for filesystem metadata and concurrent non-normalization work.
export const NORMALIZE_SPACE_HEADROOM_BYTES = 64 * 1024 ** 2;
export interface NormalizeDestinationSpace {
  readonly volume: string;
  readonly availableBytes: number;
}
export type ReadNormalizeSpace = (directory: string) => Promise<NormalizeDestinationSpace>;
const reservations = new Map<string, number>();

export class NormalizeLowSpaceError extends Error {
  readonly code = 'NORMALIZE_INSUFFICIENT_SPACE';
  readonly destination: string;
  readonly requiredBytes: number;
  readonly availableBytes: number;
  readonly normalization?: NormalizationInfo;
  constructor(destination: string, requiredBytes: number, availableBytes: number, normalization?: NormalizationInfo) {
    super(`Not enough destination space for media compatibility processing in ${destination}: `
      + `need approximately ${requiredBytes} additional bytes (including safety headroom), `
      + `${availableBytes} bytes available. Free space or choose another media directory and retry.`);
    this.name = 'NormalizeLowSpaceError';
    this.destination = destination;
    this.requiredBytes = requiredBytes;
    this.availableBytes = availableBytes;
    this.normalization = normalization;
  }
}

export const readNormalizeDestinationSpace: ReadNormalizeSpace = async (directory) => {
  const [info, space] = await Promise.all([stat(directory), statfs(directory)]);
  const availableBytes = space.bavail * space.bsize;
  if (!Number.isFinite(availableBytes) || availableBytes < 0) {
    throw new Error(`Cannot determine available normalization space in ${directory}`);
  }
  return { volume: String(info.dev), availableBytes };
};

/** Check the output filesystem, never the referenced input's filesystem. */
export async function checkNormalizeSpace(
  outputPath: string,
  estimatedAdditionalBytes: number,
  readSpace: ReadNormalizeSpace = readNormalizeDestinationSpace,
  info?: NormalizationInfo,
): Promise<{ volume: string; requiredBytes: number; availableBytes: number }> {
  const directory = dirname(outputPath);
  const space = await readSpace(directory);
  const availableBytes = Math.max(0, space.availableBytes - (reservations.get(space.volume) ?? 0));
  const requiredBytes = estimatedAdditionalBytes + NORMALIZE_SPACE_HEADROOM_BYTES;
  if (availableBytes < requiredBytes) {
    throw new NormalizeLowSpaceError(directory, requiredBytes, availableBytes, info);
  }
  return { volume: space.volume, requiredBytes, availableBytes };
}

/** Reserve synchronously after the asynchronous space read so concurrent jobs cannot double-admit. */
export async function reserveNormalizeSpace(
  outputPath: string,
  estimatedAdditionalBytes: number,
  readSpace: ReadNormalizeSpace = readNormalizeDestinationSpace,
  info?: NormalizationInfo,
): Promise<() => void> {
  const directory = dirname(outputPath);
  const space = await readSpace(directory);
  const reserved = reservations.get(space.volume) ?? 0;
  const required = estimatedAdditionalBytes + NORMALIZE_SPACE_HEADROOM_BYTES;
  if (space.availableBytes - reserved < required) {
    throw new NormalizeLowSpaceError(directory, required, Math.max(0, space.availableBytes - reserved), info);
  }
  reservations.set(space.volume, reserved + required);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (reservations.get(space.volume) ?? required) - required;
    if (remaining > 0) reservations.set(space.volume, remaining);
    else reservations.delete(space.volume);
  };
}
