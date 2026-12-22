import { z } from '@shared/zod';

function coordinateSchema(label: string, name: string, minimum: number, maximum: number) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce
      .number({ error: `Zadajte platnú zemepisnú ${label}` })
      .min(minimum, `Zemepisná ${name} musí byť od ${minimum} do ${maximum}`)
      .max(maximum, `Zemepisná ${name} musí byť od ${minimum} do ${maximum}`),
  );
}

/** The same rules as on the server (`backend/src/domain/lampRules.ts`), so the reason appears next to the field. */
export const streetLightSchema = z
  .object({
    inventoryNumber: z
      .string()
      .trim()
      .min(1, 'Zadajte číslo stožiara')
      .max(200, 'Číslo stožiara je príliš dlhé (najviac 200 znakov)')
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Číslo stožiara obsahuje neplatné znaky'),
    latitude: coordinateSchema('šírku', 'šírka', -90, 90),
    longitude: coordinateSchema('dĺžku', 'dĺžka', -180, 180),
  })
  .superRefine(({ latitude, longitude }, context) => {
    const swapped = latitude >= 16.8 && latitude <= 22.6 && longitude >= 47.7 && longitude <= 49.6;
    const missing = latitude === 0 && longitude === 0;
    if (swapped || missing) {
      context.addIssue({
        code: 'custom',
        path: ['latitude'],
        message: swapped ? 'Zemepisná šírka a dĺžka sú zrejme prehodené' : 'Súradnice sú 0, 0 – poloha chýba',
      });
    }
  });

export type StreetLightFormValues = z.infer<typeof streetLightSchema>;
export type StreetLightFormInput = z.input<typeof streetLightSchema>;
