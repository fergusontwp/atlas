// The SDK modules the startup setup steps import (section 68), asked for at once right after the view is ready. Each
// setup step in app.js imports its own with $arcgis.import when it runs, and the steps run one after another, so on the
// real map each step waited for its modules (and theirs) to download before the next could start: Measure for the geodetic
// operators, Point info for the locator, What's in this parcel for the geometry operators, the styles for smart mapping.
// Asked for here, they download in parallel while the map's layers load; each step's own import then finds them loaded.
// Nothing is run or created: a module that fails here is simply asked for again by its step (which reports the error).
// Keep the list to modules a setup step imports at startup; a tool's own modules (Print, the georeferencing workspace,
// the plan image layers) still load when the tool is first used.
export const STARTUP_SDK_MODULES = [
  "@arcgis/core/Basemap.js",
  "@arcgis/core/Graphic.js",
  "@arcgis/core/core/reactiveUtils.js",
  "@arcgis/core/geometry/Multipoint.js",
  "@arcgis/core/geometry/Point.js",
  "@arcgis/core/geometry/Polygon.js",
  "@arcgis/core/geometry/SpatialReference.js",
  "@arcgis/core/geometry/operators/areaOperator.js",
  "@arcgis/core/geometry/operators/bufferOperator.js",
  "@arcgis/core/geometry/operators/geodeticAreaOperator.js",
  "@arcgis/core/geometry/operators/geodeticLengthOperator.js",
  "@arcgis/core/geometry/operators/intersectionOperator.js",
  "@arcgis/core/geometry/operators/labelPointOperator.js",
  "@arcgis/core/geometry/operators/lengthOperator.js",
  "@arcgis/core/geometry/operators/projectOperator.js",
  "@arcgis/core/geometry/operators/unionOperator.js",
  "@arcgis/core/layers/FeatureLayer.js",
  "@arcgis/core/layers/GraphicsLayer.js",
  "@arcgis/core/layers/GroupLayer.js",
  "@arcgis/core/layers/TileLayer.js",
  "@arcgis/core/portal/Portal.js",
  "@arcgis/core/rest/locator.js",
  "@arcgis/core/smartMapping/renderers/color.js",
  "@arcgis/core/smartMapping/renderers/type.js",
  "@arcgis/core/widgets/BasemapGallery/support/LocalBasemapsSource.js",
];

// Ask for every module, one request each (one failure doesn't hold up the rest); never throws, never awaited by app.js.
export function prefetchStartupSdk(modules = STARTUP_SDK_MODULES) {
  return Promise.allSettled(modules.map((m) => globalThis.$arcgis.import(m)));
}
