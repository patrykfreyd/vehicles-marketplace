import type { ImagePickerAsset } from 'expo-image-picker';

export function appendPickedImage(
  form: FormData,
  field: string,
  asset: ImagePickerAsset,
  name: string,
) {
  if (asset.file) {
    form.append(field, asset.file);
    return;
  }
  const extension = (asset.fileName ?? asset.uri).split('.').pop()?.toLowerCase();
  const type =
    asset.mimeType ??
    (extension && ['png', 'heic', 'heif'].includes(extension)
      ? `image/${extension}`
      : 'image/jpeg');
  // React Native FormData accepts URI parts, while Expo web supplies a File.
  form.append(field, {
    uri: asset.uri,
    type,
    name: asset.fileName ?? `${name}.${type.split('/')[1]}`,
  } as unknown as Blob);
}
