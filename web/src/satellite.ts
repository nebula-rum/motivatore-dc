import type { RasterSourceSpecification } from "maplibre-gl";

const ESRI = "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile";

/** Free for non-commercial use with this credit. Ten metres a pixel, so closer than zoom 14 it only gets bigger. */
export const BLURRY: RasterSourceSpecification = {
  type: "raster",
  tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg"],
  tileSize: 256,
  maxzoom: 14,
  attribution: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)',
};

/** Half a metre a pixel or better in most places. Needs a free key, see the settings page. */
export const sharp = (key: string): RasterSourceSpecification => ({
  type: "raster",
  // Without blankTile=false, places with no close-up photo come back as a grey "not available" picture.
  tiles: [`${ESRI}/{z}/{y}/{x}?blankTile=false&token=${encodeURIComponent(key)}`],
  tileSize: devicePixelRatio > 1.4 ? 128 : 256, // dense screens get four times the photos, at full sharpness
  maxzoom: 19,
  attribution: "Powered by Esri | Source: Esri, Vantor, GeoEye, Earthstar Geographics, CNES/Airbus DS, USDA, USGS, AeroGRID, IGN, and the GIS User Community",
});

/** Asks Esri for one photo. Its refusals can also arrive as a normal answer with an error written in it. */
export async function keyWorks(key: string): Promise<boolean> {
  const answer = await fetch(`${ESRI}/1/0/1?token=${encodeURIComponent(key)}`);
  return answer.ok && (answer.headers.get("content-type") ?? "").startsWith("image/");
}
