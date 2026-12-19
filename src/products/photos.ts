import { maxBytes, maxPhotos, type Photo } from './catalog';

export async function addPictures({ existing, files }: { existing: Photo[]; files: File[] }) {
  if (existing.length + files.length > maxPhotos ||
    existing.reduce((n, p) => n + atob(p.data.split(',')[1]).length, 0) + files.reduce((n, f) => n + f.size, 0) > maxBytes) throw Error('photo');
  const photos = [...existing];
  for (const file of files) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('photo');
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error('photo'));
      reader.readAsDataURL(file);
    });
    if (photos.some(p => p.data === data)) continue;
    const img = new Image();
    img.src = data;
    await img.decode().catch(() => { throw Error('photo'); });
    photos.push({ data, name: file.name });
  }
  return photos;
}

export function photoFile(photo: Photo) {
  const type = photo.data.slice(5, photo.data.indexOf(';'));
  const bytes = Uint8Array.from(atob(photo.data.split(',')[1]), char => char.charCodeAt(0));
  const ext = type === 'image/jpeg' ? 'jpg' : type.slice(6);
  return new File([bytes], (photo.name.replace(/\.[^.]+$/, '') || 'product') + '.' + ext, { type });
}
