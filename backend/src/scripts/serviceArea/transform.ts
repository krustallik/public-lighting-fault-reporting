import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fail, type GeometryJson } from './common.js';

const TRANSFORMER_PATH = fileURLToPath(new URL('../transformKosiceServiceArea.py', import.meta.url));
export const EXPECTED_DATABASE_HASHES = {
  'linux-x86_64': 'a25d85a2ebfc4584eba65186b7c41743b084ce5d391941cbb41c805947b77109',
  'windows-amd64': '47a7205d83ba6b7774b763f276ab57331f4dade2b2cfbcc0d486677e6543350b',
} as const;
const OPERATION_PIPELINE =
  '+proj=pipeline +step +inv +proj=krovak +lat_0=49.5 +lon_0=24.8333333333333 +alpha=30.2881397527778 +k=0.9999 +x_0=0 +y_0=0 +ellps=bessel +step +proj=push +v_3 +step +proj=cart +ellps=bessel +step +proj=helmert +x=485.021 +y=169.465 +z=483.839 +rx=-7.786342 +ry=-4.397554 +rz=-4.102655 +s=0 +convention=coordinate_frame +step +inv +proj=cart +ellps=WGS84 +step +proj=pop +v_3 +step +proj=unitconvert +xy_in=rad +xy_out=deg';

interface TransformResult {
  geometry: GeometryJson;
  toolchain: {
    pyprojVersion: string;
    projVersion: string;
    projDatabaseSha256: string;
    platformKey: keyof typeof EXPECTED_DATABASE_HASHES;
    operationAuthority: string;
    operationCode: number;
    operationName: string;
    accuracyMetres: number;
    pipeline: string;
    axisOrder: string;
    alwaysXY: boolean;
    networkGridAccess: string;
    gridFiles: string[];
    outputDecimalPlaces: number;
  };
}

/** Converts S-JTSK coordinates to WGS84 with one exact, offline version of PROJ, so that the result never drifts. */
export function transformGeometry(sourceGeometry: GeometryJson): TransformResult {
  const python = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const result = spawnSync(python, [TRANSFORMER_PATH], {
    input: JSON.stringify(sourceGeometry),
    encoding: 'utf8',
    maxBuffer: 12 * 1024 * 1024,
    env: { ...process.env, PROJ_NETWORK: 'OFF' },
  });
  if (result.error || result.status !== 0 || !result.stdout) {
    fail('Pinned offline EPSG:8368 transformation failed');
  }
  let transformed: TransformResult;
  try {
    transformed = JSON.parse(result.stdout) as TransformResult;
  } catch {
    return fail('Pinned offline EPSG:8368 transformation returned malformed output');
  }
  const toolchain = transformed.toolchain;
  if (
    toolchain.pyprojVersion !== '3.7.2' ||
    toolchain.projVersion !== '9.5.1' ||
    !Object.hasOwn(EXPECTED_DATABASE_HASHES, toolchain.platformKey) ||
    toolchain.operationAuthority !== 'EPSG' ||
    toolchain.operationCode !== 8368 ||
    toolchain.accuracyMetres !== 1 ||
    toolchain.pipeline !== OPERATION_PIPELINE ||
    toolchain.axisOrder !== 'easting,northing -> longitude,latitude' ||
    toolchain.alwaysXY !== true ||
    toolchain.networkGridAccess !== 'disabled' ||
    toolchain.gridFiles.length !== 0 ||
    toolchain.outputDecimalPlaces !== 10 ||
    toolchain.projDatabaseSha256 !== EXPECTED_DATABASE_HASHES[toolchain.platformKey]
  )
    fail('Pinned offline EPSG:8368 toolchain evidence did not match');
  return transformed;
}
