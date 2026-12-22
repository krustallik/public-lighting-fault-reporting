import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import InteriorPointArea from 'jsts/org/locationtech/jts/algorithm/InteriorPointArea.js';
import { fail, sha256, type GeometryJson } from './serviceArea/common.js';
import { createDissolvedGeometry, validateOutputGeometry } from './serviceArea/geometry.js';
import {
  EXPECTED_IDS,
  EXPECTED_SOURCE_CRS,
  EXPECTED_SOURCE_HASH,
  parseSource,
  type SourceManifest,
} from './serviceArea/sourceSnapshot.js';
import { EXPECTED_DATABASE_HASHES, transformGeometry } from './serviceArea/transform.js';

const SOURCE_PATH = fileURLToPath(
  new URL('../data/service-area/source/kosice-okres-802-805.epsg8353.json', import.meta.url),
);
const SOURCE_MANIFEST_PATH = fileURLToPath(
  new URL('../data/service-area/source/kosice-okres-802-805.source.manifest.json', import.meta.url),
);
const ARTIFACT_PATH = fileURLToPath(new URL('../data/service-area/kosice-city.geojson', import.meta.url));
const MANIFEST_PATH = fileURLToPath(new URL('../data/service-area/kosice-city.manifest.json', import.meta.url));

function serialize(value: unknown): Buffer {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function generate(): { artifactBytes: Buffer; manifestBytes: Buffer } {
  const sourceBytes = readFileSync(SOURCE_PATH);
  const sourceManifest = JSON.parse(readFileSync(SOURCE_MANIFEST_PATH, 'utf8')) as SourceManifest;
  const source = parseSource(sourceBytes, sourceManifest);
  const { geometry: dissolved, projectedArea } = createDissolvedGeometry(source);
  const writer = new GeoJSONWriter();
  const sourceUnion = writer.write(dissolved) as GeometryJson;
  const transformed = transformGeometry(sourceUnion);
  const validation = validateOutputGeometry(transformed.geometry);
  const representative = InteriorPointArea.getInteriorPoint(validation.geometry);
  const representativePoint = [Number(representative.x.toFixed(10)), Number(representative.y.toFixed(10))];

  const artifactBytes = serialize(transformed.geometry);
  const manifestBytes = serialize({
    schemaVersion: 1,
    boundary: 'Košice municipality administrative product boundary; not operator asset responsibility',
    source: {
      publisher: sourceManifest.publisher,
      datasetTitle: sourceManifest.datasetTitle,
      sourceUrl: sourceManifest.sourceUrl,
      archiveUrl: sourceManifest.archiveUrl,
      archiveFileName: 'ah_gpkg_0_sjtsk03.zip',
      archiveSha256: sourceManifest.archiveSha256,
      archiveLastModified: sourceManifest.archiveLastModified,
      extractedGeoPackageFileName: sourceManifest.extractedGeoPackageFileName,
      extractedGeoPackageSha256: sourceManifest.extractedGeoPackageSha256,
      accessDate: sourceManifest.accessDate,
      dataStateDate: sourceManifest.dataStateDate,
      sourceLayer: sourceManifest.sourceLayer,
      geometryColumn: sourceManifest.geometryColumn,
      idField: sourceManifest.idField,
      selectedIds: EXPECTED_IDS,
      municipalityCode: sourceManifest.municipalityCrosswalk.municipalityCode,
      sourceCrs: EXPECTED_SOURCE_CRS,
      sourceSubsetSha256: EXPECTED_SOURCE_HASH,
      license: sourceManifest.license,
    },
    union: {
      operation: 'JSTS OverlayOp.union in ascending IDN3 order',
      sourceCrs: EXPECTED_SOURCE_CRS,
      geometryType: 'Polygon',
      componentCount: validation.components,
      holeCount: validation.holes,
      coordinateCount: validation.coordinateCount,
      projectedAreaSquareMetres: projectedArea,
    },
    transformation: {
      pyprojVersion: transformed.toolchain.pyprojVersion,
      projVersion: transformed.toolchain.projVersion,
      projDatabaseSha256ByPlatform: EXPECTED_DATABASE_HASHES,
      operationAuthority: transformed.toolchain.operationAuthority,
      operationCode: transformed.toolchain.operationCode,
      operationName: transformed.toolchain.operationName,
      accuracyMetres: transformed.toolchain.accuracyMetres,
      pipeline: transformed.toolchain.pipeline,
      axisOrder: transformed.toolchain.axisOrder,
      alwaysXY: transformed.toolchain.alwaysXY,
      networkGridAccess: transformed.toolchain.networkGridAccess,
      gridFiles: transformed.toolchain.gridFiles,
      outputDecimalPlaces: transformed.toolchain.outputDecimalPlaces,
    },
    output: {
      crs: 'OGC:CRS84',
      axisOrder: 'longitude,latitude',
      geometryType: 'Polygon',
      extent: validation.bounds,
      representativePoint,
      geojsonSha256: sha256(artifactBytes),
    },
  });
  return { artifactBytes, manifestBytes };
}

export function runServiceAreaGenerator(args: string[] = process.argv.slice(2)): void {
  const check = args.length === 1 && args[0] === '--check';
  if (args.length > 1 || (args.length === 1 && !check)) {
    fail('Usage: generateKosiceServiceArea.ts [--check]');
  }
  const generated = generate();
  if (check) {
    const committedArtifact = readFileSync(ARTIFACT_PATH);
    const committedManifest = readFileSync(MANIFEST_PATH);
    if (!committedArtifact.equals(generated.artifactBytes) || !committedManifest.equals(generated.manifestBytes)) {
      fail('Generated service-area bytes differ from the committed artifacts');
    }
    process.stdout.write('Košice service-area generator check passed.\n');
    return;
  }
  writeFileSync(ARTIFACT_PATH, generated.artifactBytes);
  writeFileSync(MANIFEST_PATH, generated.manifestBytes);
  process.stdout.write('Košice service-area artifacts generated.\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runServiceAreaGenerator();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Service-area generation failed';
    console.error(`Service-area generation failed: ${message}`);
    process.exitCode = 1;
  }
}
