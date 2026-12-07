import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
  maskDinerPhone,
  MODULE_METADATA,
  type AdminLoyaltyOverviewResponseDTO,
  type CreateLoyaltyRewardInput,
  type DinerLoyaltyProfileDTO,
  type LoyaltyProgramDTO,
  type LoyaltyRewardDTO,
  type PublicLoyaltyOverviewDTO,
  type RequestDinerOtpInput,
  type RequestDinerOtpResponseDTO,
  type UpdateLoyaltyProgramInput,
  type UpdateLoyaltyRewardInput,
  type VerifyDinerOtpInput,
  type VerifyDinerOtpResponseDTO,
} from '@tiptable/shared';
import { env } from '../config/env.js';
import {
  BadRequestError,
  ForbiddenError,
  ModuleNotIncludedError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
} from '../errors/appError.js';
import { loyaltyRepository } from '../repositories/loyaltyRepository.js';
import { qrTokenRepository } from '../repositories/qrTokenRepository.js';
import { SYSTEM_ACTOR_ID } from './accountLifecycleService.js';
import { auditService } from './auditService.js';
import { encryptVpa } from './crypto.js';
import type { AuditActorContext } from './inventoryService.js';
import { otpProviderService } from './otpProviderService.js';

export interface DinerTokenClaims {
  sub: string;
  restaurantId: string;
  realm: 'diner';
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function deriveDinerJwtSecret(): string {
  const configured = env.DINER_JWT_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return configured;
  }
  return crypto
    .createHmac('sha256', env.ADMIN_JWT_SECRET)
    .update('tiptable:diner-jwt-v1')
    .digest('hex');
}

function deriveDinerHmacKey(): Buffer {
  return crypto
    .createHmac('sha256', Buffer.from(env.VPA_ENCRYPTION_KEY, 'hex'))
    .update('tiptable:diner-phone-hmac-v1')
    .digest();
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export class LoyaltyService {
  computePhoneHash(restaurantId: string, normalizedPhone: string): string {
    return crypto
      .createHmac('sha256', deriveDinerHmacKey())
      .update(`${restaurantId}:${normalizedPhone}`)
      .digest('hex');
  }

  computeOtpHash(restaurantId: string, challengeId: string, otp: string): string {
    return crypto
      .createHmac('sha256', deriveDinerHmacKey())
      .update(`${restaurantId}:${challengeId}:${otp}`)
      .digest('hex');
  }

  computeIpHash(ipAddress: string | undefined): string | null {
    if (!ipAddress) return null;
    return crypto.createHmac('sha256', deriveDinerHmacKey()).update(ipAddress).digest('hex');
  }

  signDinerToken(
    dinerProfileId: string,
    restaurantId: string,
  ): { token: string; expiresInSeconds: number } {
    const token = jwt.sign(
      {
        sub: dinerProfileId,
        restaurantId,
        realm: 'diner',
      } satisfies DinerTokenClaims,
      deriveDinerJwtSecret(),
      {
        expiresIn: env.DINER_JWT_EXPIRES_IN as NonNullable<jwt.SignOptions['expiresIn']>,
        issuer: 'tiptable-api',
        audience: 'tiptable-diner',
      },
    );

    const decoded = jwt.decode(token) as { exp?: number; iat?: number } | null;
    const expiresInSeconds =
      decoded?.exp && decoded?.iat ? Math.max(60, decoded.exp - decoded.iat) : 30 * 24 * 3600;
    return { token, expiresInSeconds };
  }

  verifyDinerToken(token: string): DinerTokenClaims {
    let payload: unknown;
    try {
      payload = jwt.verify(token, deriveDinerJwtSecret(), {
        issuer: 'tiptable-api',
        audience: 'tiptable-diner',
      });
    } catch {
      throw new UnauthorizedError('Diner loyalty session has expired. Please verify OTP again.');
    }

    const claims = payload as Partial<DinerTokenClaims> | null;
    if (
      !claims ||
      claims.realm !== 'diner' ||
      !claims.sub ||
      !claims.restaurantId ||
      !UUID_REGEX.test(claims.sub) ||
      !UUID_REGEX.test(claims.restaurantId)
    ) {
      throw new UnauthorizedError('Invalid diner loyalty session token');
    }

    return {
      sub: claims.sub,
      restaurantId: claims.restaurantId,
      realm: 'diner',
    };
  }

  private async resolveOrderingQr(token: string) {
    const resolved = await qrTokenRepository.findByToken(token);
    if (!resolved) {
      throw new NotFoundError('QR code is invalid or disabled', 'TOKEN_NOT_FOUND');
    }
    if (!resolved.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError(MODULE_METADATA.ordering.label);
    }
    return resolved;
  }

  async resolveOptionalDinerForRestaurant(
    restaurantId: string,
    dinerToken: string | null,
    requireValidIfProvided = false,
  ): Promise<DinerLoyaltyProfileDTO | null> {
    if (!dinerToken) {
      return null;
    }

    let claims: DinerTokenClaims;
    try {
      claims = this.verifyDinerToken(dinerToken);
    } catch (err) {
      if (requireValidIfProvided) {
        throw err;
      }
      return null;
    }

    if (claims.restaurantId !== restaurantId) {
      if (requireValidIfProvided) {
        throw new ForbiddenError('Diner loyalty session does not belong to this restaurant');
      }
      return null;
    }

    const profile = await loyaltyRepository.getDinerProfileDTO(restaurantId, claims.sub);
    if (!profile && requireValidIfProvided) {
      throw new UnauthorizedError('Diner loyalty profile was deleted or is no longer active');
    }
    return profile;
  }

  async getPublicOverview(
    qrToken: string,
    dinerToken: string | null,
  ): Promise<PublicLoyaltyOverviewDTO> {
    const resolved = await this.resolveOrderingQr(qrToken);
    const program = await loyaltyRepository.getOrCreateProgram(resolved.restaurant.id);
    const rewards = program.isEnabled
      ? await loyaltyRepository.listRewards(resolved.restaurant.id, true)
      : [];

    const profile = program.isEnabled
      ? await this.resolveOptionalDinerForRestaurant(resolved.restaurant.id, dinerToken, false)
      : null;

    return {
      program: {
        isEnabled: program.isEnabled,
        pointsPer100Inr: program.pointsPer100Inr,
        welcomeBonusPoints: program.welcomeBonusPoints,
        pointExpiryDays: program.pointExpiryDays,
        consentNoticeVersion: program.consentNoticeVersion,
      },
      rewards,
      profile,
    };
  }

  async requestOtp(
    input: RequestDinerOtpInput,
    ipAddress: string | undefined,
  ): Promise<RequestDinerOtpResponseDTO> {
    const resolved = await this.resolveOrderingQr(input.token);
    const program = await loyaltyRepository.getOrCreateProgram(resolved.restaurant.id);
    if (!program.isEnabled) {
      throw new BadRequestError(
        'Loyalty rewards program is not enabled for this restaurant',
        'LOYALTY_NOT_ENABLED',
      );
    }

    const phoneHash = this.computePhoneHash(resolved.restaurant.id, input.phone);
    const windowSince = new Date(Date.now() - env.RATE_LIMIT_OTP_WINDOW_MS);
    const recentCount = await loyaltyRepository.countRecentOtpChallenges(
      resolved.restaurant.id,
      phoneHash,
      windowSince,
    );
    if (recentCount >= env.RATE_LIMIT_OTP_MAX) {
      throw new RateLimitError(
        'Too many verification OTP requests for this phone number. Please try again later.',
      );
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const challengeId = crypto.randomUUID();
    const otpHash = this.computeOtpHash(resolved.restaurant.id, challengeId, otp);
    const encryptedPhone = encryptVpa(input.phone);
    const phoneMasked = maskDinerPhone(input.phone);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + env.LOYALTY_OTP_TTL_SECONDS * 1000);

    await loyaltyRepository.createOtpChallenge({
      id: challengeId,
      restaurantId: resolved.restaurant.id,
      phoneHash,
      phoneCiphertext: encryptedPhone.ciphertext,
      phoneIv: encryptedPhone.iv,
      phoneTag: encryptedPhone.tag,
      phoneMasked,
      displayName: input.displayName ?? null,
      otpHash,
      consentVersion: input.consentVersion,
      consentRecordedAt: now,
      consentIpHash: this.computeIpHash(ipAddress),
      maxAttempts: env.LOYALTY_OTP_MAX_ATTEMPTS,
      expiresAt,
    });

    const delivery = await otpProviderService.sendOtp({
      phoneE164: input.phone,
      phoneMasked,
      otp,
      restaurantName: resolved.restaurant.name,
      expiresInSeconds: env.LOYALTY_OTP_TTL_SECONDS,
    });

    return {
      challengeId,
      expiresInSeconds: env.LOYALTY_OTP_TTL_SECONDS,
      phoneMasked,
      deliveryChannel: delivery.deliveryChannel,
      ...(delivery.devOtpHint ? { devOtpHint: delivery.devOtpHint } : {}),
    };
  }

  async verifyOtp(input: VerifyDinerOtpInput): Promise<VerifyDinerOtpResponseDTO> {
    const resolved = await this.resolveOrderingQr(input.token);
    const program = await loyaltyRepository.getOrCreateProgram(resolved.restaurant.id);
    if (!program.isEnabled) {
      throw new BadRequestError(
        'Loyalty rewards program is not enabled for this restaurant',
        'LOYALTY_NOT_ENABLED',
      );
    }

    const challenge = await loyaltyRepository.findOtpChallengeById(
      resolved.restaurant.id,
      input.challengeId,
    );
    if (!challenge) {
      throw new NotFoundError('OTP challenge was not found or belongs to another venue');
    }

    if (challenge.consumedAt) {
      throw new BadRequestError('Verification OTP has already been used', 'OTP_ALREADY_USED');
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
      throw new BadRequestError(
        'Verification OTP has expired. Please request a fresh code.',
        'OTP_EXPIRED',
      );
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      throw new RateLimitError(
        'Maximum OTP verification attempts exceeded. Please request a new code.',
      );
    }

    const candidateHash = this.computeOtpHash(resolved.restaurant.id, challenge.id, input.otp);
    const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
    const actualBuf = Buffer.from(candidateHash, 'hex');
    const matches =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!matches) {
      await loyaltyRepository.incrementOtpAttempts(resolved.restaurant.id, challenge.id);
      throw new UnauthorizedError('Invalid 6-digit verification OTP');
    }

    const { profile, isNewEnrollment } = await loyaltyRepository.verifyChallengeAndUpsertProfile({
      restaurantId: resolved.restaurant.id,
      challenge,
      displayName: input.displayName ?? null,
      welcomeBonusPoints: program.welcomeBonusPoints,
      syncFavoriteMenuItemIds: input.syncFavoriteMenuItemIds,
    });

    const signed = this.signDinerToken(profile.id, resolved.restaurant.id);

    if (isNewEnrollment) {
      await auditService.record({
        restaurantId: resolved.restaurant.id,
        actorId: SYSTEM_ACTOR_ID,
        actorType: 'system',
        action: 'DINER_LOYALTY_ENROLLED',
        entityType: 'diner_loyalty_profile',
        entityId: profile.id,
        afterState: {
          phoneMasked: profile.phoneMasked,
          dpdpConsentVersion: profile.dpdpConsentVersion,
          welcomeBonusPoints: program.welcomeBonusPoints,
        },
      });
    }

    return {
      dinerToken: signed.token,
      expiresInSeconds: signed.expiresInSeconds,
      profile,
      isNewEnrollment,
    };
  }

  async getAuthenticatedDinerProfile(
    qrToken: string,
    dinerToken: string | null,
  ): Promise<DinerLoyaltyProfileDTO> {
    if (!dinerToken) {
      throw new UnauthorizedError('Diner loyalty authentication token is required');
    }
    const resolved = await this.resolveOrderingQr(qrToken);
    const profile = await this.resolveOptionalDinerForRestaurant(
      resolved.restaurant.id,
      dinerToken,
      true,
    );
    return profile!;
  }

  async toggleDinerFavorite(
    qrToken: string,
    menuItemId: string,
    dinerToken: string | null,
  ): Promise<{ isFavorite: boolean; favoriteMenuItemIds: string[] }> {
    const profile = await this.getAuthenticatedDinerProfile(qrToken, dinerToken);
    return await loyaltyRepository.toggleFavorite(profile.restaurantId, profile.id, menuItemId);
  }

  async eraseAuthenticatedDinerProfile(
    qrToken: string,
    dinerToken: string | null,
  ): Promise<{ deleted: true }> {
    const profile = await this.getAuthenticatedDinerProfile(qrToken, dinerToken);
    const deleted = await loyaltyRepository.deleteDinerProfile(profile.restaurantId, profile.id);
    if (!deleted) {
      throw new NotFoundError('Diner loyalty profile not found');
    }

    await auditService.record({
      restaurantId: profile.restaurantId,
      actorId: SYSTEM_ACTOR_ID,
      actorType: 'system',
      action: 'DINER_LOYALTY_ERASED_DPDP',
      entityType: 'diner_loyalty_profile',
      entityId: profile.id,
      beforeState: {
        phoneMasked: profile.phoneMasked,
        pointsBalance: profile.pointsBalance,
        dpdpConsentVersion: profile.dpdpConsentVersion,
      },
      afterState: null,
    });

    return { deleted: true };
  }

  // ---- Admin Loyalty Management ----

  async getAdminOverview(restaurantId: string): Promise<AdminLoyaltyOverviewResponseDTO> {
    const [program, rewards, summary] = await Promise.all([
      loyaltyRepository.getOrCreateProgram(restaurantId),
      loyaltyRepository.listRewards(restaurantId, false),
      loyaltyRepository.getAdminAnalyticsSummary(restaurantId),
    ]);
    return { program, rewards, summary };
  }

  async updateProgram(
    restaurantId: string,
    input: UpdateLoyaltyProgramInput,
    actor: AuditActorContext,
  ): Promise<LoyaltyProgramDTO> {
    const before = await loyaltyRepository.getOrCreateProgram(restaurantId);
    const after = await loyaltyRepository.updateProgram(restaurantId, actor.actorId, input);

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'LOYALTY_PROGRAM_UPDATED',
      entityType: 'loyalty_program',
      entityId: after.id,
      beforeState: { ...before },
      afterState: { ...after },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return after;
  }

  async createReward(
    restaurantId: string,
    input: CreateLoyaltyRewardInput,
    actor: AuditActorContext,
  ): Promise<LoyaltyRewardDTO> {
    const created = await loyaltyRepository.createReward(restaurantId, input);

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'LOYALTY_REWARD_CREATED',
      entityType: 'loyalty_reward',
      entityId: created.id,
      afterState: { ...created },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return created;
  }

  async updateReward(
    restaurantId: string,
    rewardId: string,
    input: UpdateLoyaltyRewardInput,
    actor: AuditActorContext,
  ): Promise<LoyaltyRewardDTO> {
    const before = await loyaltyRepository.findRewardById(restaurantId, rewardId);
    if (!before) {
      throw new NotFoundError('Loyalty reward not found');
    }

    const updated = await loyaltyRepository.updateReward(restaurantId, rewardId, input);
    if (!updated) {
      throw new NotFoundError('Loyalty reward not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'LOYALTY_REWARD_UPDATED',
      entityType: 'loyalty_reward',
      entityId: updated.id,
      beforeState: { ...before },
      afterState: { ...updated },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return updated;
  }

  async deleteReward(
    restaurantId: string,
    rewardId: string,
    actor: AuditActorContext,
  ): Promise<void> {
    const before = await loyaltyRepository.findRewardById(restaurantId, rewardId);
    if (!before) {
      throw new NotFoundError('Loyalty reward not found');
    }

    await loyaltyRepository.deleteReward(restaurantId, rewardId);

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'LOYALTY_REWARD_DELETED',
      entityType: 'loyalty_reward',
      entityId: rewardId,
      beforeState: { ...before },
      afterState: null,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }
}

export const loyaltyService = new LoyaltyService();
