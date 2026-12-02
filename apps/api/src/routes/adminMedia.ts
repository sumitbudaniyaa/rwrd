import { Router, type NextFunction, type Request, type Response } from 'express';
import multer, { MulterError } from 'multer';
import {
  RESTAURANT_MANAGEMENT_ROLES,
  requireAuth,
  requireModule,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import { BadRequestError, ValidationError } from '../errors/appError.js';
import { auditService } from '../services/auditService.js';
import { MAX_MEDIA_UPLOAD_BYTES, mediaStorageService } from '../services/mediaStorageService.js';

export const adminMediaRouter = Router();

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_MEDIA_UPLOAD_BYTES,
    files: 1,
  },
}).single('file');

function runSingleUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    uploadMiddleware(req, res, (err: unknown) => {
      if (!err) {
        resolve();
        return;
      }
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          reject(new ValidationError('Uploaded file exceeds maximum allowed size of 5 MB'));
          return;
        }
        reject(new BadRequestError(`Upload rejected: ${err.message}`, 'INVALID_UPLOAD'));
        return;
      }
      reject(err);
    });
  });
}

/**
 * POST /api/v1/admin/restaurants/:restaurantId/media/upload
 * Validates magic bytes, strips EXIF, converts to WebP, and stores in S3/MinIO or local dev media storage.
 */
adminMediaRouter.post(
  '/admin/restaurants/:restaurantId/media/upload',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await runSingleUpload(req, res);
      if (!req.file) {
        throw new ValidationError('No image file provided under multipart field "file"');
      }

      const restaurantId = req.params.restaurantId as string;
      const result = await mediaStorageService.uploadMenuImage(restaurantId, req.file.buffer);

      await auditService.record({
        restaurantId,
        actorId: req.user!.id,
        actorType: 'restaurant_user',
        action: 'MENU_MEDIA_UPLOADED',
        entityType: 'menu_media',
        entityId: restaurantId,
        afterState: {
          key: result.key,
          url: result.url,
          sizeBytes: result.sizeBytes,
          contentType: result.contentType,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);
