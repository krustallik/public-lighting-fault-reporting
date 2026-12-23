export interface LightPointRow {
  id: number;
  inventory_number: string;
  latitude: string;
  longitude: string;
}

export interface CreateLightPointInput {
  inventory_number: string;
  latitude: number;
  longitude: number;
  /** The operator has seen that the lamp lies outside the city and wants it all the same. */
  allow_outside?: boolean;
}

/** `updated_at` is the time the operator saw: it reveals a change somebody else made meanwhile. */
export type UpdateLightPointInput = Partial<CreateLightPointInput> & { updated_at?: string };
