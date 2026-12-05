import 'server-only';

/**
 * A photo made ready for the model (owner taste pass): turned upright from its EXIF orientation,
 * the long side at most 1,568 pixels (the size the model reads at without downscaling it again),
 * and under 5 MB, the API's limit for one image. HEIC photos from iPhones are converted when this
 * server's image library can decode them; when it cannot, the caller is told to send a JPEG.
 */
export const IMAGE_MAX_SIDE = 1568;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export class ImageUnreadable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageUnreadable';
  }
}

const HEIC = /^image\/hei[cf]$/;

export async function normaliseImage(data: Buffer, mediaType: string): Promise<{ data: Buffer; mediaType: string }> {
  let sharp: typeof import('sharp').default;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    // Without the image library the photo goes as it is, if the API will take it.
    if (HEIC.test(mediaType)) throw new ImageUnreadable('HEIC photos cannot be read here. Please save it as a JPEG and send it again.');
    if (data.length > IMAGE_MAX_BYTES) throw new ImageUnreadable('This picture is larger than 5 MB. Please send a smaller copy.');
    return { data, mediaType };
  }
  try {
    const base = sharp(data, { failOn: 'none' }).rotate().resize({
      width: IMAGE_MAX_SIDE,
      height: IMAGE_MAX_SIDE,
      fit: 'inside',
      withoutEnlargement: true,
    });
    for (const quality of [85, 70, 55]) {
      const out = await base.clone().jpeg({ quality, mozjpeg: true }).toBuffer();
      if (out.length <= IMAGE_MAX_BYTES) return { data: out, mediaType: 'image/jpeg' };
    }
    throw new ImageUnreadable('This picture is too large to read, even made smaller. Please send a smaller copy.');
  } catch (error) {
    if (error instanceof ImageUnreadable) throw error;
    if (HEIC.test(mediaType)) throw new ImageUnreadable('HEIC photos cannot be read here. Please save it as a JPEG and send it again.');
    throw new ImageUnreadable('This picture could not be opened. Please send it as a JPEG or PNG.');
  }
}
