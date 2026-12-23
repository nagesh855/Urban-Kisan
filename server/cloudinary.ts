/**
 * Image storage on Cloudinary (plant scan photos, fertilizer and crop pictures).
 *
 * Set either CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>
 * or CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET.
 * Without them, images stay as data URLs in the database (old behaviour).
 * Uploads are signed on the server, so the secret never reaches the app.
 */
import crypto from 'node:crypto';

interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

function config(): CloudinaryConfig | null {
  const url = process.env.CLOUDINARY_URL?.trim();
  if (url) {
    const match = /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/.exec(url);
    if (match) return { apiKey: match[1], apiSecret: match[2], cloudName: match[3] };
  }
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
}

export function isCloudinaryConfigured(): boolean {
  return config() !== null;
}

export interface UploadedImage {
  url: string;
  publicId: string;
  width?: number;
  height?: number;
  bytes?: number;
}

/**
 * Uploads a data URL (or remote image URL) and returns a small, fast delivery URL
 * (auto format, auto quality, max 1000 px wide).
 */
export async function uploadImage(source: string, folder: string): Promise<UploadedImage> {
  const cfg = config();
  if (!cfg) throw new Error('Cloudinary is not configured.');
  const timestamp = Math.floor(Date.now() / 1000);
  const fullFolder = `urbankisan/${folder}`;
  const toSign = `folder=${fullFolder}&timestamp=${timestamp}${cfg.apiSecret}`;
  const signature = crypto.createHash('sha1').update(toSign).digest('hex');

  const form = new FormData();
  form.append('file', source);
  form.append('api_key', cfg.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', fullFolder);
  form.append('signature', signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await response.json()) as {
    secure_url?: string;
    public_id?: string;
    width?: number;
    height?: number;
    bytes?: number;
    error?: { message?: string };
  };
  if (!response.ok || !data.secure_url || !data.public_id) {
    throw new Error(`Cloudinary upload failed: ${data.error?.message || response.status}`);
  }
  return {
    url: optimizedUrl(data.secure_url),
    publicId: data.public_id,
    width: data.width,
    height: data.height,
    bytes: data.bytes,
  };
}

/** Inserts f_auto,q_auto,w_1000 so phones on slow data get small images. */
export function optimizedUrl(secureUrl: string, width = 1000): string {
  return secureUrl.replace('/image/upload/', `/image/upload/f_auto,q_auto,c_limit,w_${width}/`);
}

/**
 * Upload when Cloudinary is set up; otherwise (or if the upload fails) keep the original
 * data URL so nothing is lost.
 */
export async function storeImage(dataUrl: string, folder: string): Promise<string> {
  if (!isCloudinaryConfigured() || !dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    return (await uploadImage(dataUrl, folder)).url;
  } catch (error) {
    console.warn('[cloudinary]', error instanceof Error ? error.message : error);
    return dataUrl;
  }
}
