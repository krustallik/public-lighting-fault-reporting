export function isValidReportCoordinates(
  latitude: number | null,
  longitude: number | null
): boolean {
  if (latitude == null || longitude == null) {
    return false;
  }

  return (
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}
