import { describe, expect, it } from 'vitest';
import { streetLightSchema } from '../../apps/admin/src/schemas/streetLightSchema';

describe('streetLightSchema', () => {
  it('coerces admin coordinate input strings into numeric values', () => {
    const result = streetLightSchema.safeParse({
      inventoryNumber: 'SYNTHETIC-1',
      latitude: '48.7164',
      longitude: '21.2611',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.latitude).toBe(48.7164);
      expect(result.data.longitude).toBe(21.2611);
    }
  });

  it('keeps localized validation messages for non-numeric coordinates', () => {
    const result = streetLightSchema.safeParse({
      inventoryNumber: 'SYNTHETIC-1',
      latitude: 'north',
      longitude: 'east',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.find(({ path }) => path[0] === 'latitude')?.message).toBe(
        'Zadajte platnú zemepisnú šírku',
      );
      expect(result.error.issues.find(({ path }) => path[0] === 'longitude')?.message).toBe(
        'Zadajte platnú zemepisnú dĺžku',
      );
    }
  });

  it('accepts a text pole ID with a comma and spaces unchanged', () => {
    const result = streetLightSchema.safeParse({
      inventoryNumber: 'SOL 001, Aténska',
      latitude: '48.7',
      longitude: '21.2',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.inventoryNumber).toBe('SOL 001, Aténska');
  });

  it.each([
    ['a blank pole number', { inventoryNumber: '   ' }, 'inventoryNumber'],
    ['a latitude past the pole', { latitude: '90.1' }, 'latitude'],
    ['a longitude past the date line', { longitude: '-180.1' }, 'longitude'],
    ['a blank coordinate, which is not zero', { latitude: ' ' }, 'latitude'],
  ])('refuses %s', (_case, change, field) => {
    const result = streetLightSchema.safeParse({
      inventoryNumber: 'X-1',
      latitude: '48.7',
      longitude: '21.2',
      ...change,
    });
    expect(result.error?.issues.map(({ path }) => path[0])).toEqual([field]);
  });

  it.each([
    [
      'swapped coordinates',
      { latitude: '21.2', longitude: '48.7' },
      'Zemepisná šírka a dĺžka sú zrejme prehodené',
      'latitude',
    ],
    ['0, 0', { latitude: '0', longitude: '0' }, 'Súradnice sú 0, 0 – poloha chýba', 'latitude'],
    ['a latitude off the globe', { latitude: '90.1' }, 'Zemepisná šírka musí byť od -90 do 90', 'latitude'],
    ['a longitude off the globe', { longitude: '181' }, 'Zemepisná dĺžka musí byť od -180 do 180', 'longitude'],
    [
      'a number of 201 characters',
      { inventoryNumber: 'x'.repeat(201) },
      'Číslo stožiara je príliš dlhé (najviac 200 znakov)',
      'inventoryNumber',
    ],
    [
      'a line break inside the number',
      { inventoryNumber: 'L\n1' },
      'Číslo stožiara obsahuje neplatné znaky',
      'inventoryNumber',
    ],
  ])('explains why %s cannot be saved, like the server does', (_case, change, message, field) => {
    const result = streetLightSchema.safeParse({
      inventoryNumber: 'X-1',
      latitude: '48.7',
      longitude: '21.2',
      ...change,
    });
    expect(result.error?.issues.map((issue) => [issue.path[0], issue.message])).toEqual([[field, message]]);
  });

  it('drops removed lamp fields instead of passing them to the API', () => {
    const result = streetLightSchema.safeParse({
      inventoryNumber: 'X-1',
      latitude: '48.7',
      longitude: '21.2',
      externalId: 'E1',
      address: 'A',
      district: 'D',
      lampType: 'LED',
      status: 'active',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(Object.keys(result.data).sort()).toEqual(['inventoryNumber', 'latitude', 'longitude']);
    }
  });
});
