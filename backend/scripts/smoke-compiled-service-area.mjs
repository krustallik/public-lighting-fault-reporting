import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const backendRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const runtimeDirectory = join(backendRoot, 'dist', 'data', 'service-area');
const runtimeAssets = ['kosice-city.geojson', 'kosice-city.manifest.json'];

for (const assetName of runtimeAssets) {
  await access(join(runtimeDirectory, assetName), constants.R_OK);
}

const compiledModuleUrl = pathToFileURL(join(backendRoot, 'dist', 'domain', 'serviceArea.js')).href;
const { kosiceServiceAreaClassifier } = await import(compiledModuleUrl);

// A point inside the city, stored beside the boundary by the script that generates both.
const manifest = JSON.parse(await readFile(join(runtimeDirectory, 'kosice-city.manifest.json'), 'utf8'));
const [longitude, latitude] = manifest.output.representativePoint;
const representativeResult = kosiceServiceAreaClassifier({ longitude, latitude });
if (representativeResult !== 'inside') {
  throw new Error(`Representative point should be inside Košice, received: ${representativeResult}`);
}

// (0, 0) is in the Gulf of Guinea, far outside the Košice municipal boundary.
const outsideResult = kosiceServiceAreaClassifier({ longitude: 0, latitude: 0 });
if (outsideResult !== 'outside') {
  throw new Error(`The deterministic outside point should be outside, received: ${outsideResult}`);
}

console.log(
  JSON.stringify(
    {
      runtimeAssets,
      representativePoint: { longitude, latitude },
      representativeClassification: representativeResult,
      outsidePoint: { longitude: 0, latitude: 0 },
      outsideClassification: outsideResult,
    },
    null,
    2,
  ),
);
