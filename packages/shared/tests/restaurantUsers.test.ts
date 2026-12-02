import { describe, it, expect } from 'vitest';
import {
  CreateRestaurantUserSchema,
  ShiftPinLoginSchema,
  UpdateRestaurantUserSchema,
  isAdministrativeRole,
  isOwnerAdminRole,
  normalizeRestaurantRole,
} from '../src/schemas/restaurantUsers.js';

describe('Multi-Role Restaurant User Schemas', () => {
  it('validates creating a tablet-only waiter account with staffCode and 4-digit PIN', () => {
    const parsed = CreateRestaurantUserSchema.parse({
      fullName: 'Ramesh Captain',
      role: 'waiter',
      staffCode: 'W-01',
      pin: '4829',
    });

    expect(parsed.staffCode).toBe('w-01');
    expect(parsed.pin).toBe('4829');
    expect(parsed.email).toBeUndefined();
  });

  it('rejects setting a password without an email address', () => {
    const result = CreateRestaurantUserSchema.safeParse({
      fullName: 'Floor Manager',
      role: 'manager',
      staffCode: 'MGR-1',
      password: 'StrongPassword123!',
    });

    expect(result.success).toBe(false);
  });

  it('validates shift PIN login payload with normalized casing', () => {
    const parsed = ShiftPinLoginSchema.parse({
      restaurantSlug: 'Brik-Oven-Indiranagar',
      identifier: 'KDS_01',
      pin: '9021',
    });

    expect(parsed.restaurantSlug).toBe('brik-oven-indiranagar');
    expect(parsed.identifier).toBe('kds_01');
    expect(parsed.pin).toBe('9021');
  });

  it('rejects empty update payloads and checks role classification helpers', () => {
    expect(UpdateRestaurantUserSchema.safeParse({}).success).toBe(false);
    expect(isOwnerAdminRole('admin')).toBe(true);
    expect(isOwnerAdminRole('owner')).toBe(true);
    expect(isOwnerAdminRole('manager')).toBe(false);
    expect(isAdministrativeRole('manager')).toBe(true);
    expect(isAdministrativeRole('waiter')).toBe(false);
    expect(isAdministrativeRole('kitchen')).toBe(false);
    expect(normalizeRestaurantRole('owner')).toBe('admin');
  });
});
