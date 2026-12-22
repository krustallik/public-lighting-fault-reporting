import { fail, sha256 } from './common.js';

export const EXPECTED_IDS = [802, 803, 804, 805];
export const EXPECTED_SOURCE_CRS = 'EPSG:8353';
export const EXPECTED_SOURCE_HASH = 'b1cc7cbc2c38ea6a2eabbf3972c88e57c7e46671bdc98eaed67c4498cb1dd277';
const SOURCE_ATTRIBUTION = 'GKÚ Bratislava (ZBGIS), CC BY 4.0';
const SOURCE_URL = 'https://www.gku.sk/gku/produkty-sluzby/na-stiahnutie/zbgis.html';
const ARCHIVE_URL = 'https://opendata.skgeodesy.sk/static/ZBGIS/usj/ah_gpkg_0_sjtsk03.zip';
const EXPECTED_ARCHIVE_HASH = '807fc19d5419df0b0986c23a03fa883e11cbef43ce8a09169fc3d5e418f4b1b4';
const EXPECTED_GPKG_HASH = 'a4a4b6c1be877426120110c35b8ec3f60c2a4b96a6973f4ce90b2815a355dab3';
const EXPECTED_ARCHIVE_LAST_MODIFIED = '2026-09-02T11:11:03Z';

export interface SourceManifest {
  publisher: string;
  datasetTitle: string;
  sourceUrl: string;
  archiveUrl: string;
  archiveSha256: string;
  archiveLastModified: string;
  accessDate: string;
  dataStateDate: string;
  extractedGeoPackageFileName: string;
  extractedGeoPackageSha256: string;
  sourceLayer: string;
  geometryColumn: string;
  idField: string;
  selectedIds: number[];
  municipalityCrosswalk: { city: string; municipalityCode: number };
  sourceCrs: string;
  license: { identifier: string; url: string; attribution: string };
  sourceSubsetFile: string;
  sourceSubsetSha256: string;
}

export interface SourceFeature {
  type: 'Feature';
  id: number;
  properties: { IDN3: number };
  geometry: {
    type: 'MultiPolygon';
    coordinates: number[][][][];
  };
}

export interface SourceCollection {
  type: 'FeatureCollection';
  sourceCrs: string;
  features: SourceFeature[];
}

export function validatePosition(value: unknown, source: string): asserts value is [number, number, number] {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    typeof value[0] !== 'number' ||
    !Number.isFinite(value[0]) ||
    typeof value[1] !== 'number' ||
    !Number.isFinite(value[1]) ||
    typeof value[2] !== 'number' ||
    !Number.isFinite(value[2]) ||
    value[2] !== 0
  )
    fail(`Invalid ${source} coordinate structure`);
}

export function validateRings(geometry: SourceFeature['geometry']): void {
  for (const polygon of geometry.coordinates) {
    if (!Array.isArray(polygon) || polygon.length === 0) fail('Source polygon has no rings');
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) fail('Source ring has too few positions');
      for (const position of ring) validatePosition(position, 'source');
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1] || first[2] !== last[2]) fail('Source ring is not closed');
      let twiceArea = 0;
      for (let index = 0; index < ring.length - 1; index += 1) {
        const current = ring[index];
        const next = ring[index + 1];
        twiceArea += current[0] * next[1] - next[0] * current[1];
      }
      if (!Number.isFinite(twiceArea) || twiceArea === 0) fail('Source ring has zero area');
    }
  }
}

function validateSourceManifest(sourceBytes: Buffer, manifest: SourceManifest): void {
  if (
    sha256(sourceBytes) !== EXPECTED_SOURCE_HASH ||
    manifest.sourceSubsetSha256 !== EXPECTED_SOURCE_HASH ||
    manifest.publisher !== 'Geodetický a kartografický ústav Bratislava (GKÚ), ZBGIS' ||
    manifest.datasetTitle !== 'Administrative boundaries — basic level, S-JTSK03 GeoPackage' ||
    manifest.sourceUrl !== SOURCE_URL ||
    manifest.archiveUrl !== ARCHIVE_URL ||
    manifest.archiveSha256 !== EXPECTED_ARCHIVE_HASH ||
    manifest.archiveLastModified !== EXPECTED_ARCHIVE_LAST_MODIFIED ||
    manifest.extractedGeoPackageFileName !== 'USJ_hranice_0.gpkg' ||
    manifest.extractedGeoPackageSha256 !== EXPECTED_GPKG_HASH ||
    manifest.sourceCrs !== EXPECTED_SOURCE_CRS ||
    manifest.sourceLayer !== 'okres_0' ||
    manifest.idField !== 'IDN3' ||
    JSON.stringify(manifest.selectedIds) !== JSON.stringify(EXPECTED_IDS) ||
    manifest.municipalityCrosswalk.municipalityCode !== 599981 ||
    manifest.license.url !== 'https://creativecommons.org/licenses/by/4.0/' ||
    manifest.license.identifier !== 'CC-BY-4.0' ||
    manifest.license.attribution !== SOURCE_ATTRIBUTION ||
    manifest.sourceSubsetFile !== 'kosice-okres-802-805.epsg8353.json'
  )
    fail('Source provenance manifest or committed source checksum is invalid');
}

/** The committed copy of the four city districts, refused when a single byte of it or of its origin differs. */
export function parseSource(sourceBytes: Buffer, manifest: SourceManifest): SourceCollection {
  validateSourceManifest(sourceBytes, manifest);
  let source: SourceCollection;
  try {
    source = JSON.parse(sourceBytes.toString('utf8')) as SourceCollection;
  } catch {
    return fail('Committed source snapshot is not valid JSON');
  }
  if (
    source.type !== 'FeatureCollection' ||
    source.sourceCrs !== EXPECTED_SOURCE_CRS ||
    !Array.isArray(source.features) ||
    JSON.stringify(source.features.map((feature) => feature.id)) !== JSON.stringify(EXPECTED_IDS)
  )
    fail('Committed source snapshot has an unexpected schema, CRS, or identifier set');

  for (const feature of source.features) {
    if (
      feature.type !== 'Feature' ||
      feature.id !== feature.properties.IDN3 ||
      feature.geometry?.type !== 'MultiPolygon' ||
      !Array.isArray(feature.geometry.coordinates)
    )
      fail('Committed source feature is malformed');
    validateRings(feature.geometry);
  }
  return source;
}
