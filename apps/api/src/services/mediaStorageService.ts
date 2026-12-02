import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { ValidationError } from '../errors/appError.js';
import { logger } from '../utils/logger.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_WEBP_FILENAME_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i;
export const MAX_MEDIA_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export type DetectedImageFormat = 'jpeg' | 'png' | 'webp' | 'gif';

/**
 * Inspects file magic bytes to verify the buffer starts with a supported raster image header.
 * Rejects SVG, HTML, executables, and spoofed Content-Type payloads.
 */
export function detectRasterImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (!buffer || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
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
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'webp';
  }

  return null;
}

export interface UploadedMediaResult {
  url: string;
  key: string;
  contentType: 'image/webp';
  sizeBytes: number;
}

export interface StoredMediaObject {
  buffer: Buffer;
  contentType: 'image/webp';
}

export class MediaStorageService {
  private s3Client: S3Client | null = null;

  private getS3Client(): S3Client {
    if (!this.s3Client) {
      this.s3Client = new S3Client({
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
        credentials: {
          accessKeyId: env.S3_ACCESS_KEY,
          secretAccessKey: env.S3_SECRET_KEY,
        },
      });
    }
    return this.s3Client;
  }

  private getLocalMediaRoot(): string {
    if (process.env.VITEST === 'true') {
      return path.join(os.tmpdir(), 'glup-media-test');
    }
    return path.resolve(process.cwd(), 'uploads');
  }

  private buildObjectKey(restaurantId: string, filename: string): string {
    return `restaurants/${restaurantId}/menu/${filename}`;
  }

  private buildPublicUrl(restaurantId: string, filename: string): string {
    const publicBase = env.S3_PUBLIC_BASE_URL?.trim();
    if (publicBase) {
      return `${publicBase.replace(/\/$/, '')}/${this.buildObjectKey(restaurantId, filename)}`;
    }
    return `${env.API_BASE_URL.replace(/\/$/, '')}/api/v1/public/media/${restaurantId}/${filename}`;
  }

  /**
   * Validates magic bytes, strips EXIF metadata & normalizes to WebP via sharp,
   * and persists into S3/MinIO (with local fallback in non-production if S3 is offline).
   */
  async uploadMenuImage(restaurantId: string, rawBuffer: Buffer): Promise<UploadedMediaResult> {
    if (!UUID_REGEX.test(restaurantId)) {
      throw new ValidationError('Invalid restaurant identifier for media upload');
    }
    if (!rawBuffer || rawBuffer.length === 0) {
      throw new ValidationError('Image file buffer is empty');
    }
    if (rawBuffer.length > MAX_MEDIA_UPLOAD_BYTES) {
      throw new ValidationError('Image exceeds maximum upload limit of 5 MB');
    }

    const detectedFormat = detectRasterImageFormat(rawBuffer);
    if (!detectedFormat) {
      throw new ValidationError(
        'Unsupported or malformed image file. Only JPEG, PNG, WebP, and GIF images are allowed.',
      );
    }

    let normalizedBuffer: Buffer;
    try {
      // `.rotate()` applies EXIF orientation first, then `.webp()` emits clean stripped image bytes without EXIF.
      normalizedBuffer = await sharp(rawBuffer)
        .rotate()
        .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch (error) {
      logger.warn({ err: error, restaurantId }, 'Failed to process uploaded image with sharp');
      throw new ValidationError('Invalid image payload: unable to decode raster pixels');
    }

    const filename = `${randomUUID()}.webp`;
    const objectKey = this.buildObjectKey(restaurantId, filename);

    // Avoid external network hangs inside unit/integration test runs unless explicitly configured
    const shouldTryS3 = process.env.VITEST !== 'true';
    let storedToS3 = false;

    if (shouldTryS3) {
      try {
        await this.getS3Client().send(
          new PutObjectCommand({
            Bucket: env.S3_BUCKET,
            Key: objectKey,
            Body: normalizedBuffer,
            ContentType: 'image/webp',
            CacheControl: 'public, max-age=31536000, immutable',
          }),
        );
        storedToS3 = true;
      } catch (error) {
        if (env.NODE_ENV === 'production') {
          logger.error(
            { err: error, restaurantId, objectKey },
            'S3 media upload failed in production',
          );
          throw error;
        }
        logger.warn(
          { err: error, restaurantId, objectKey },
          'S3/MinIO unavailable in non-production; falling back to local media directory',
        );
      }
    }

    if (!storedToS3) {
      const tenantDir = path.join(this.getLocalMediaRoot(), restaurantId);
      await fs.mkdir(tenantDir, { recursive: true });
      await fs.writeFile(path.join(tenantDir, filename), normalizedBuffer);
    }

    return {
      url: this.buildPublicUrl(restaurantId, filename),
      key: objectKey,
      contentType: 'image/webp',
      sizeBytes: normalizedBuffer.length,
    };
  }

  /**
   * Streams an uploaded WebP image back for a given restaurant and canonical UUID filename.
   */
  async readMenuImage(restaurantId: string, filename: string): Promise<StoredMediaObject | null> {
    if (!UUID_REGEX.test(restaurantId) || !SAFE_WEBP_FILENAME_REGEX.test(filename)) {
      return null;
    }

    const localFile = path.join(this.getLocalMediaRoot(), restaurantId, filename);
    try {
      const buffer = await fs.readFile(localFile);
      return { buffer, contentType: 'image/webp' };
    } catch {
      // Not stored on local disk; fall through to S3 lookup
    }

    if (process.env.VITEST === 'true') {
      return null;
    }

    try {
      const response = await this.getS3Client().send(
        new GetObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: this.buildObjectKey(restaurantId, filename),
        }),
      );
      if (!response.Body) {
        return null;
      }
      const byteArray = await response.Body.transformToByteArray();
      return { buffer: Buffer.from(byteArray), contentType: 'image/webp' };
    } catch {
      return null;
    }
  }
}

export const mediaStorageService = new MediaStorageService();
