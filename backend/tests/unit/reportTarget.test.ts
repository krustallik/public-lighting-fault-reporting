import { describe, expect, it, vi } from 'vitest';
import { resolveReportLamp } from '../../src/domain/reportTarget.js';

describe('server-authoritative report lamp resolution', () => {
  it('uses the PostgreSQL lamp (number and point) and runs the service-area check on it', async () => {
    const repository = {
      findLamp: vi.fn(async () => ({ inventoryNumber: 'SOL 001, Aténska', latitude: 48.7, longitude: 21.25 })),
    };
    const classifier = vi.fn(() => 'inside' as const);
    const resolved = await resolveReportLamp(42, repository, classifier);
    expect(resolved).toEqual({
      lightPointId: 42,
      inventoryNumber: 'SOL 001, Aténska',
      latitude: 48.7,
      longitude: 21.25,
    });
    expect(repository.findLamp).toHaveBeenCalledWith(42);
    expect(classifier).toHaveBeenCalledWith({ latitude: 48.7, longitude: 21.25 });
  });

  it.each([
    ['zero', 0],
    ['negative', -1],
    ['fractional', 1.5],
    ['NaN', Number.NaN],
    ['a numeric string', '42'],
    ['an object', { kind: 'light-point' }],
    ['null', null],
    ['undefined', undefined],
    ['beyond the safe integer range', 2 ** 53],
  ])('rejects %s as an invalid lamp id without touching the repository', async (_label, value) => {
    const repository = { findLamp: vi.fn() };
    await expect(resolveReportLamp(value, repository, () => 'inside')).rejects.toMatchObject({
      status: 400,
      code: 'invalid_light_point',
    });
    expect(repository.findLamp).not.toHaveBeenCalled();
  });

  it('returns stable errors for an unknown lamp, bad coordinates, outside area and unavailable boundary', async () => {
    const known = { findLamp: async () => ({ inventoryNumber: '6', latitude: 49, longitude: 22 }) };
    await expect(resolveReportLamp(5, { findLamp: async () => null }, () => 'inside')).rejects.toMatchObject({
      status: 404,
      code: 'light_point_not_found',
    });
    await expect(resolveReportLamp(6, known, () => 'outside')).rejects.toMatchObject({
      status: 422,
      code: 'outside_service_area',
    });
    await expect(resolveReportLamp(6, known, () => 'invalid-coordinate')).rejects.toMatchObject({
      status: 400,
      code: 'invalid_coordinates',
    });
    await expect(resolveReportLamp(6, known, () => 'unavailable')).rejects.toMatchObject({
      status: 503,
      code: 'service_area_unavailable',
    });
    await expect(
      resolveReportLamp(
        7,
        { findLamp: async () => ({ inventoryNumber: '7', latitude: 91, longitude: 0 }) },
        () => 'inside',
      ),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_coordinates' });
  });
});
