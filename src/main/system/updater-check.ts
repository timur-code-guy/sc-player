/**
 * Builds that can't replace themselves are only told a new version exists (with a link to the release):
 * - a portable Windows .exe;
 * - Linux, except an AppImage (a .deb belongs to the package manager).
 */
export function isPortableRelease(platform = process.platform, isPortableEnv = !!process.env.PORTABLE_EXECUTABLE_DIR, isAppImage = !!process.env.APPIMAGE): boolean {
  return isPortableEnv || (platform === "linux" && !isAppImage);
}
