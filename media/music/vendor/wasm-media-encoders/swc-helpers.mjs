// Minimal ES-module equivalents of the three @swc/helpers (Apache-2.0, SWC project) helpers
// that wasm-media-encoders' prebuilt bundle imports. Behaviour matches the upstream helpers.
export function _define_property(obj, key, value) {
  if (key in obj) Object.defineProperty(obj, key, { value, enumerable: true, configurable: true, writable: true });
  else obj[key] = value;
  return obj;
}
export function _object_spread(target, ...sources) {
  for (const source of sources) if (source != null) {
    for (const key of Object.keys(source)) _define_property(target, key, source[key]);
    for (const sym of Object.getOwnPropertySymbols(source))
      if (Object.getOwnPropertyDescriptor(source, sym).enumerable) _define_property(target, sym, source[sym]);
  }
  return target;
}
export function _object_spread_props(target, source) {
  source = source != null ? source : {};
  Object.defineProperties(target, Object.getOwnPropertyDescriptors(source));
  return target;
}
