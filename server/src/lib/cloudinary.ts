import crypto from 'node:crypto';
import type { CloudinaryUploadResult } from '../../../shared/src/types.ts';
import { FIELD_LIMITS } from '../../../shared/src/validation.ts';

export const MAX_IMAGE_UPLOAD_BYTES = FIELD_LIMITS.maxUploadBytes; // 2 MB

export type DetectedImageFormat = 'png' | 'jpeg' | 'webp' | 'gif';

export class ImageValidationError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'INVALID_IMAGE_FILE') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class IntegrationUnconfiguredError extends Error {
  readonly statusCode = 501;
  readonly code = 'INTEGRATION_NOT_CONFIGURED';
  readonly missingEnvVars: string[];

  constructor(message: string, missingEnvVars: string[]) {
    super(message);
    this.missingEnvVars = missingEnvVars;
  }
}

/**
 * Inspects actual binary magic bytes rather than trusting MIME types or extensions.
 * Blocks SVG/HTML scripts and disguised non-image payloads.
 */
export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // GIF: GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return 'gif';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
}

export function validateImageUpload(buffer: Buffer | undefined): {
  format: DetectedImageFormat;
  mimeType: string;
} {
  if (!buffer || buffer.length === 0) {
    throw new ImageValidationError('No image file uploaded or file is empty.', 400, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
    throw new ImageValidationError(
      'Image exceeds the maximum allowed size of 2 MB.',
      413,
      'FILE_TOO_LARGE',
    );
  }

  const format = detectImageFormat(buffer);
  if (!format) {
    throw new ImageValidationError(
      'Invalid image content. Only verified PNG, JPEG, WebP, or GIF binary images are accepted.',
      400,
      'INVALID_IMAGE_FILE',
    );
  }

  const mimeMap: Record<DetectedImageFormat, string> = {
    png: 'image/png',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
  };

  return { format, mimeType: mimeMap[format] };
}

export function getCloudinaryConfig(): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} | null {
  const cloudName = process.env['CLOUDINARY_CLOUD_NAME']?.trim();
  const apiKey = process.env['CLOUDINARY_API_KEY']?.trim();
  const apiSecret = process.env['CLOUDINARY_API_SECRET']?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }
  return { cloudName, apiKey, apiSecret };
}

export function getMissingCloudinaryEnvVars(): string[] {
  const missing: string[] = [];
  if (!process.env['CLOUDINARY_CLOUD_NAME']?.trim()) missing.push('CLOUDINARY_CLOUD_NAME');
  if (!process.env['CLOUDINARY_API_KEY']?.trim()) missing.push('CLOUDINARY_API_KEY');
  if (!process.env['CLOUDINARY_API_SECRET']?.trim()) missing.push('CLOUDINARY_API_SECRET');
  return missing;
}

export function buildOptimizedCloudinaryUrl(
  secureUrl: string,
  kind: 'avatar' | 'project',
): string {
  const marker = '/image/upload/';
  if (!secureUrl.includes(marker)) {
    return secureUrl;
  }
  const transform =
    kind === 'avatar'
      ? 'f_auto,q_auto:good,w_512,h_512,c_fill,g_face'
      : 'f_auto,q_auto:good,w_1280,c_limit';
  return secureUrl.replace(marker, `${marker}${transform}/`);
}

export interface CloudinaryUploader {
  uploadImage(params: {
    buffer: Buffer;
    mimeType: string;
    folder: string;
    kind: 'avatar' | 'project';
  }): Promise<CloudinaryUploadResult>;
}

export const defaultCloudinaryUploader: CloudinaryUploader = {
  async uploadImage({ buffer, mimeType, folder, kind }) {
    const config = getCloudinaryConfig();
    if (!config) {
      throw new IntegrationUnconfiguredError(
        'Cloudinary media uploads require CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Settings > Secrets.',
        getMissingCloudinaryEnvVars(),
      );
    }

    const safeFolder = `devconnect/${folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads'}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const eager =
      kind === 'avatar'
        ? 'f_auto,q_auto:good,w_512,h_512,c_fill,g_face'
        : 'f_auto,q_auto:good,w_1280,c_limit';

    // Cloudinary requires parameters sorted alphabetically before appending API secret
    const toSign = `eager=${eager}&folder=${safeFolder}&timestamp=${timestamp}${config.apiSecret}`;
    const signature = crypto.createHash('sha1').update(toSign).digest('hex');

    const formData = new FormData();
    const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
    formData.append('file', blob, `upload.${mimeType.split('/')[1] || 'png'}`);
    formData.append('api_key', config.apiKey);
    formData.append('timestamp', String(timestamp));
    formData.append('folder', safeFolder);
    formData.append('eager', eager);
    formData.append('signature', signature);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
      {
        method: 'POST',
        body: formData,
      },
    );

    const payload = (await response.json()) as {
      secure_url?: string;
      public_id?: string;
      width?: number;
      height?: number;
      format?: string;
      bytes?: number;
      error?: { message?: string };
    };

    if (!response.ok || !payload.secure_url || !payload.public_id) {
      throw new Error(payload.error?.message || 'Cloudinary image upload failed.');
    }

    return {
      url: buildOptimizedCloudinaryUrl(payload.secure_url, kind),
      publicId: payload.public_id,
      width: payload.width ?? 0,
      height: payload.height ?? 0,
      format: payload.format ?? 'auto',
      bytes: payload.bytes ?? buffer.length,
    };
  },
};
