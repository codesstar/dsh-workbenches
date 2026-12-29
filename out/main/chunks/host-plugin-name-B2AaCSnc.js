const PROFILE_USE_FILENAME = ".desktop-profile-use";
const PROFILE_REPAIR_PENDING_FILENAME = ".desktop-profile-repair-pending.json";
const SAFE_MODE_PROFILE = "desktop-safe-mode";
const HOST_PLUGIN_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/u;
function parseDeclaredHostPlugins(metadata) {
  if (metadata === null || typeof metadata !== "object" || Array.isArray(metadata)) return void 0;
  const names = Reflect.get(metadata, "dshDesktopHostPlugins");
  if (names === void 0) return void 0;
  if (!Array.isArray(names) || !names.every((name) => typeof name === "string" && HOST_PLUGIN_NAME.test(name))) {
    throw new Error("dshDesktopHostPlugins must be an array of bare package names");
  }
  return [...new Set(names)];
}
export {
  PROFILE_USE_FILENAME as P,
  SAFE_MODE_PROFILE as S,
  PROFILE_REPAIR_PENDING_FILENAME as a,
  parseDeclaredHostPlugins as p
};
