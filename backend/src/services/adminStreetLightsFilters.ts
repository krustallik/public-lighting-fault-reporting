export interface StreetLightFilters {
  search?: string;
}

/** Shared parameterized filters keep list and export results identical. */
export function buildStreetLightFilters(filters: StreetLightFilters): { where: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const search = filters.search?.trim().slice(0, 100) ?? '';

  if (search) {
    const termIndex = params.push(`%${search}%`);
    const searchAlternatives = [`inventory_number ILIKE $${termIndex}`];
    if (/^\d+$/.test(search) && Number(search) <= 2_147_483_647) {
      searchAlternatives.push(`id = $${params.push(Number(search))}::integer`);
    }
    conditions.push(`(${searchAlternatives.join(' OR ')})`);
  }

  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}
