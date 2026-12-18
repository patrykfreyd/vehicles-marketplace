import sharp from 'sharp';

// Two 64-bit difference hashes capture both horizontal and vertical detail.
// Orientation and resizing make the hash robust to common photo edits.
export async function perceptualPhotoHash(original: Buffer): Promise<string> {
  const pixels = await sharp(original)
    .autoOrient()
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .resize(9, 9, { fit: 'fill' })
    .raw()
    .toBuffer();
  const luminance: number[] = [];
  const colour = [0, 0, 0];
  for (let i = 0; i < pixels.length; i += 3) {
    const red = pixels[i]!;
    const green = pixels[i + 1]!;
    const blue = pixels[i + 2]!;
    colour[0]! += red;
    colour[1]! += green;
    colour[2]! += blue;
    luminance.push(0.299 * red + 0.587 * green + 0.114 * blue);
  }
  let horizontal = 0n;
  let vertical = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = y * 9 + x;
      horizontal = (horizontal << 1n) | BigInt(luminance[i]! > luminance[i + 1]!);
      vertical = (vertical << 1n) | BigInt(luminance[i]! > luminance[i + 9]!);
    }
  }
  // Average RGB distinguishes differently coloured, low-detail photos that
  // would otherwise have identical gradient hashes.
  const averageColour = Buffer.from(colour.map((sum) => Math.round(sum / luminance.length)));
  return (
    horizontal.toString(16).padStart(16, '0') +
    vertical.toString(16).padStart(16, '0') +
    averageColour.toString('hex')
  );
}
