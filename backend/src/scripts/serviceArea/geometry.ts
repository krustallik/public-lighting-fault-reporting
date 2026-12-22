import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import type Polygon from 'jsts/org/locationtech/jts/geom/Polygon.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import { fail, type GeometryJson } from './common.js';
import type { SourceCollection } from './sourceSnapshot.js';

function getPolygonCount(geometry: Polygon): number {
  return geometry.getGeometryType() === 'Polygon' ? 1 : geometry.getNumGeometries();
}

function getHoleCount(geometry: Polygon): number {
  const count = getPolygonCount(geometry);
  let holes = 0;
  for (let index = 0; index < count; index += 1) {
    holes +=
      geometry.getGeometryType() === 'Polygon'
        ? geometry.getNumInteriorRing()
        : geometry.getGeometryN(index).getNumInteriorRing();
  }
  return holes;
}

function getBounds(geometry: Polygon): [number, number, number, number] {
  const envelope = geometry.getEnvelopeInternal();
  return [envelope.getMinX(), envelope.getMinY(), envelope.getMaxX(), envelope.getMaxY()];
}

/** The four districts joined into one boundary. */
export function createDissolvedGeometry(source: SourceCollection): { geometry: Polygon; projectedArea: number } {
  const reader = new GeoJSONReader(new GeometryFactory());
  let dissolved: Polygon | undefined;
  try {
    for (const feature of source.features) {
      const geometry = reader.read(feature.geometry) as Polygon;
      const validation = new IsValidOp(geometry);
      if (geometry.isEmpty() || geometry.getArea() <= 0 || !validation.isValid()) {
        fail('Source feature failed topological validation');
      }
      dissolved = dissolved === undefined ? geometry : OverlayOp.union(dissolved, geometry);
    }
  } catch {
    return fail('JSTS source validation or district dissolve failed');
  }
  if (!dissolved) return fail('No source geometries were selected');
  const unionValidation = new IsValidOp(dissolved);
  if (
    dissolved.isEmpty() ||
    dissolved.getArea() <= 0 ||
    !unionValidation.isValid() ||
    !['Polygon', 'MultiPolygon'].includes(dissolved.getGeometryType())
  )
    fail('Dissolved boundary failed topological validation');
  return { geometry: dissolved, projectedArea: dissolved.getArea() };
}

export function validateOutputGeometry(geometryJson: GeometryJson): {
  geometry: Polygon;
  bounds: [number, number, number, number];
  components: number;
  holes: number;
  coordinateCount: number;
} {
  const reader = new GeoJSONReader(new GeometryFactory());
  const geometry = reader.read(geometryJson) as Polygon;
  const validation = new IsValidOp(geometry);
  if (
    geometry.isEmpty() ||
    geometry.getArea() <= 0 ||
    !validation.isValid() ||
    !['Polygon', 'MultiPolygon'].includes(geometry.getGeometryType())
  )
    fail('Transformed WGS84 boundary failed topological validation');
  const coordinates = geometry.getCoordinates();
  for (const coordinate of coordinates) {
    if (
      !Number.isFinite(coordinate.x) ||
      !Number.isFinite(coordinate.y) ||
      coordinate.x < -180 ||
      coordinate.x > 180 ||
      coordinate.y < -90 ||
      coordinate.y > 90
    )
      fail('Transformed boundary contains coordinates outside CRS84');
  }
  const bounds = getBounds(geometry);
  if (!(bounds[0] > 21 && bounds[2] < 21.5 && bounds[1] > 48.4 && bounds[3] < 49)) {
    fail('Transformed boundary extent is implausible for the selected source');
  }
  const components = getPolygonCount(geometry);
  const holes = getHoleCount(geometry);
  if (geometry.getGeometryType() !== 'Polygon' || components !== 1 || holes !== 0 || coordinates.length !== 3444) {
    fail('Transformed boundary characteristics differ from the verified source union');
  }
  return { geometry, bounds, components, holes, coordinateCount: coordinates.length };
}
