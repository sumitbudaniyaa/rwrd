import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { authService } from '../src/services/authService.js';
import {
  PlatformMetricsRepository,
  platformMetricsRepository,
} from '../src/repositories/platformMetricsRepository.js';
import type { Database } from '../src/db/index.js';
import { formatDateInTimeZone } from '../src/utils/timezone.js';

describe('Portal Platform Metrics Routes', () => {
  const app = createApp();
  const superAdminId = '99999999-9999-9999-9999-999999999999';
  const supportUserId = '88888888-8888-8888-8888-888888888888';

  const superAdminToken = authService.generateAccessToken({
    sub: superAdminId,
    role: 'super_admin',
    realm: 'portal',
  });

  const supportToken = authService.generateAccessToken({
    sub: supportUserId,
    role: 'support',
    realm: 'portal',
  });

  const adminToken = authService.generateAccessToken({
    sub: 'some-admin-user',
    role: 'owner',
    realm: 'admin',
    restaurantId: '11111111-1111-1111-1111-111111111111',
  });

  const mockMetricsPayload = {
    summary: {
      activeRestaurants: 24,
      suspendedRestaurants: 2,
      totalRestaurants: 26,
      newRestaurants30d: 3,
      churnedRestaurants: 1,
      churnRatePercent: 3.7,
      scansToday: 4892,
      scansAllTime: 128450,
      tipsInitiatedTodayCount: 1280,
      tipsInitiatedTodayVolumeInr: 142800,
      tipsInitiatedAllTimeCount: 34120,
      tipsInitiatedAllTimeVolumeInr: 3840000,
      reviewTapsToday: 842,
      reviewTapsAllTime: 21500,
      estimatedMrrInr: 23976,
      inboundLeadsCount: 7,
      pendingLeadsCount: 3,
    },
    timeline30d: [
      {
        date: '2026-11-05',
        scans: 120,
        tipsInitiatedCount: 35,
        tipsInitiatedVolumeInr: 3900,
        reviewTaps: 25,
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/v1/portal/metrics returns global telemetry for super_admin', async () => {
    vi.spyOn(platformMetricsRepository, 'getGlobalMetrics').mockResolvedValue(mockMetricsPayload);

    const res = await request(app)
      .get('/api/v1/portal/metrics')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.summary).toBeDefined();
    expect(res.body.summary.activeRestaurants).toBe(24);
    expect(res.body.summary.scansToday).toBe(4892);
    expect(res.body.summary.tipsInitiatedTodayVolumeInr).toBe(142800);
    expect(res.body.summary.estimatedMrrInr).toBe(23976);
    expect(res.body.timeline30d.length).toBe(1);
    expect(res.body.timeline30d[0].date).toBe('2026-11-05');
  });

  it('GET /api/v1/portal/metrics returns global telemetry for support staff', async () => {
    vi.spyOn(platformMetricsRepository, 'getGlobalMetrics').mockResolvedValue(mockMetricsPayload);

    const res = await request(app)
      .get('/api/v1/portal/metrics')
      .set('Authorization', `Bearer ${supportToken}`);

    expect(res.status).toBe(200);
    expect(res.body.summary.inboundLeadsCount).toBe(7);
  });

  it('rejects unauthenticated requests with 401 Unauthorized', async () => {
    const res = await request(app).get('/api/v1/portal/metrics');
    expect(res.status).toBe(401);
  });

  it('rejects restaurant admin tokens due to realm mismatch with 401 Unauthorized', async () => {
    const res = await request(app)
      .get('/api/v1/portal/metrics')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(401);
  });

  it('serializes raw SQL filter timestamps as ISO strings rather than Date objects', async () => {
    const { PgDialect, QueryBuilder } = await import('drizzle-orm/pg-core');
    const dialect = new PgDialect();
    const qb = new QueryBuilder();
    const capturedQueries: Array<{ sql: string; params: unknown[] }> = [];

    interface MockSelectChain {
      leftJoin: (...args: unknown[]) => MockSelectChain;
      where: (...args: unknown[]) => MockSelectChain;
      groupBy: (...args: unknown[]) => MockSelectChain;
      getSQL: () => Parameters<typeof dialect.sqlToQuery>[0];
      then: (resolve: (rows: unknown[]) => void) => void;
    }

    const wrapChain = (node: unknown): MockSelectChain => {
      const builder = node as MockSelectChain;
      return {
        leftJoin: (...args: unknown[]) => wrapChain(builder.leftJoin(...args)),
        where: (...args: unknown[]) => wrapChain(builder.where(...args)),
        groupBy: (...args: unknown[]) => wrapChain(builder.groupBy(...args)),
        getSQL: () => builder.getSQL(),
        then: (resolve: (rows: unknown[]) => void) => {
          capturedQueries.push(dialect.sqlToQuery(builder.getSQL()));
          resolve([]);
        },
      };
    };

    const fakeDb = {
      select: (fields: Record<string, unknown>) => ({
        from: (table: unknown) => wrapChain(qb.select(fields as never).from(table as never)),
      }),
    } as unknown as Database;

    const repo = new PlatformMetricsRepository(fakeDb);
    const result = await repo.getGlobalMetrics();

    expect(result.summary.totalRestaurants).toBe(0);
    expect(capturedQueries).toHaveLength(8);
    // Ensure raw sql`` params never contain raw Date objects that break postgres.js Bind()
    for (const q of capturedQueries) {
      for (const param of q.params) {
        if (q.sql.includes('filter (where') && param instanceof Date) {
          throw new Error(`Unexpected Date parameter in filter(where): ${q.sql}`);
        }
      }
      if (q.sql.includes('filter (where') && q.sql.includes('>=')) {
        expect(q.params.some((p) => typeof p === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(p))).toBe(
          true,
        );
      }
    }
  });

  it('passes tz query param and aligns Asia/Kolkata 12:00 AM midnight & 30-day timeline', async () => {
    const spy = vi
      .spyOn(platformMetricsRepository, 'getGlobalMetrics')
      .mockResolvedValueOnce(mockMetricsPayload);

    const res = await request(app)
      .get('/api/v1/portal/metrics?tz=Asia/Kolkata')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('Asia/Kolkata');

    const { PgDialect, QueryBuilder } = await import('drizzle-orm/pg-core');
    const dialect = new PgDialect();
    const qb = new QueryBuilder();
    const capturedQueries: Array<{ sql: string; params: unknown[] }> = [];

    interface MockSelectChain {
      leftJoin: (...args: unknown[]) => MockSelectChain;
      where: (...args: unknown[]) => MockSelectChain;
      groupBy: (...args: unknown[]) => MockSelectChain;
      getSQL: () => Parameters<typeof dialect.sqlToQuery>[0];
      then: (resolve: (rows: unknown[]) => void) => void;
    }

    const wrapChain = (node: unknown): MockSelectChain => {
      const builder = node as MockSelectChain;
      return {
        leftJoin: (...args: unknown[]) => wrapChain(builder.leftJoin(...args)),
        where: (...args: unknown[]) => wrapChain(builder.where(...args)),
        groupBy: (...args: unknown[]) => wrapChain(builder.groupBy(...args)),
        getSQL: () => builder.getSQL(),
        then: (resolve: (rows: unknown[]) => void) => {
          capturedQueries.push(dialect.sqlToQuery(builder.getSQL()));
          resolve([]);
        },
      };
    };

    const fakeDb = {
      select: (fields: Record<string, unknown>) => ({
        from: (table: unknown) => wrapChain(qb.select(fields as never).from(table as never)),
      }),
    } as unknown as Database;

    const repo = new PlatformMetricsRepository(fakeDb);
    const result = await repo.getGlobalMetrics('Asia/Kolkata');

    expect(result.timeline30d).toHaveLength(30);
    expect(result.timeline30d[result.timeline30d.length - 1]?.date).toBe(
      formatDateInTimeZone(new Date(), 'Asia/Kolkata'),
    );

    const istTzQueries = capturedQueries.filter((q) =>
      q.sql.includes("at time zone 'Asia/Kolkata'"),
    );
    expect(istTzQueries).toHaveLength(3);

    const istTodayFilterQueries = capturedQueries.filter(
      (q) =>
        q.sql.includes('filter (where') &&
        q.sql.includes('::timestamptz') &&
        q.params.some((p) => typeof p === 'string' && p.endsWith('T18:30:00.000Z')),
    );
    // All 3 daily telemetry summary queries (page_events, tip_intents, review_taps) must bind
    // 00:00:00 Asia/Kolkata (18:30:00.000Z of the prior UTC calendar date)
    expect(istTodayFilterQueries).toHaveLength(3);
  });
});
