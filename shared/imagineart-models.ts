// Curated ImagineArt catalog: the models wired into Settings and validated
// before submission. One IMAGINE_API_KEY covers both lists. Model ids and
// input fields follow GET https://api.imagine.art/v1/models; the API rejects
// unknown fields, so only the fields each entry declares are ever sent.

export interface ImagineArtImageModel {
  id: string;
  label: string;
  aspectRatios: readonly string[];
}

export const IMAGINEART_IMAGE_MODELS: readonly ImagineArtImageModel[] = [
  {
    id: 'imagineart-2.0',
    label: 'ImagineArt 2.0',
    aspectRatios: ['1:1', '9:16', '16:9', '4:3', '3:4', '2:3', '3:2', '21:9', '4:5', '5:4'],
  },
  {
    id: 'imagineart-1.5-pro',
    label: 'ImagineArt 1.5 Pro',
    aspectRatios: ['1:1', '9:16', '16:9', '4:3', '3:4', '1:3', '3:1', '2:3', '3:2'],
  },
  {
    id: 'imagineart-1.5',
    label: 'ImagineArt 1.5',
    aspectRatios: ['1:1', '9:16', '16:9', '4:3', '3:4', '1:3', '3:1', '2:3', '3:2'],
  },
];

export interface ImagineArtVideoModel {
  id: string;
  label: string;
}

// Partner Seedance models on the same key. Duration, ratio and resolution
// limits differ per model and are enforced by the API with a clear 400
// before a task is created, so no per-model limits are kept here.
export const IMAGINEART_VIDEO_MODELS: readonly ImagineArtVideoModel[] = [
  { id: 'seedance-2.0', label: 'Seedance 2.0' },
  { id: 'seedance-2.0-fast', label: 'Seedance 2.0 Fast' },
  { id: 'seedance-2.5', label: 'Seedance 2.5' },
];

export function imagineArtImageModel(id: string): ImagineArtImageModel | undefined {
  return IMAGINEART_IMAGE_MODELS.find((model) => model.id === id);
}

export function imagineArtVideoModel(id: string): ImagineArtVideoModel | undefined {
  return IMAGINEART_VIDEO_MODELS.find((model) => model.id === id);
}
