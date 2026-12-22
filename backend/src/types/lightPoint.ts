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
}

export type UpdateLightPointInput = Partial<CreateLightPointInput>;
