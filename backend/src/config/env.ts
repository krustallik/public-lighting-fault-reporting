import { readFileSync } from 'node:fs';

export type Env = Record<string, string | undefined>;

export function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export function port(env: Env, name: string, fallback?: number): number {
  const raw = env[name] || (fallback === undefined ? required(env, name) : String(fallback));
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be an integer.`);
  const value = Number(raw);
  if (value < 1 || value > 65535) throw new Error(`${name} is outside its allowed range.`);
  return value;
}

/** A secret given directly as NAME, or as the path of a file in NAME_FILE. */
export function secret(env: Env, name: string): string | undefined {
  const direct = env[name];
  const file = env[`${name}_FILE`];
  if (direct !== undefined && file !== undefined) {
    throw new Error(`Set either ${name} or ${name}_FILE, not both.`);
  }
  if (file === undefined) return direct;
  try {
    return readFileSync(file, 'utf8').replace(/[\r\n]+$/, '');
  } catch {
    throw new Error(`${name}_FILE could not be read.`);
  }
}

export function requiredSecret(env: Env, name: string): string {
  const value = secret(env, name);
  if (!value) throw new Error(`${name} is required.`);
  return value;
}
