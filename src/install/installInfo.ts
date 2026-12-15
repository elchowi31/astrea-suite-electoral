/** Datos de la página pública /instalar. La app se publica en las versiones de GitHub del repositorio. */
export const RELEASE_REPOSITORY = 'elchowi31/astrea-suite-electoral';
export const APK_NAME = 'Astrea-Suite-release.apk';
/** GitHub redirige este enlace fijo al APK de la versión publicada más reciente. */
export const LATEST_APK_URL = `https://github.com/${RELEASE_REPOSITORY}/releases/latest/download/${APK_NAME}`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases/latest`;
export const PRODUCTION_ORIGIN = 'https://astrea-suite-electoral.vercel.app';
export const INSTALL_PATH = '/instalar';

/** Enlace que se comparte y se codifica en el QR: dentro de la app nativa o en local se usa el dominio público. */
export function installPageUrl(location: Pick<Location, 'protocol' | 'hostname' | 'origin'>) {
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1' || !/^https?:$/.test(location.protocol);
  return `${local ? PRODUCTION_ORIGIN : location.origin}${INSTALL_PATH}`;
}

export type DevicePlatform = 'android' | 'ios' | 'other';
export function detectPlatform(userAgent: string): DevicePlatform {
  if (/android/i.test(userAgent)) return 'android';
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && /mobile/i.test(userAgent))) return 'ios';
  return 'other';
}

type ReleaseResponse = { tag_name?: string; name?: string; published_at?: string; assets?: { name?: string; size?: number; browser_download_url?: string }[] };
/** Resume la versión más reciente; devuelve null si no hay APK publicado. */
export function describeRelease(release: ReleaseResponse) {
  const apk = release.assets?.find(asset => asset.name === APK_NAME);
  if (!apk?.browser_download_url) return null;
  const version = (release.tag_name || '').replace(/^v/i, '') || release.name || '';
  const date = release.published_at ? new Date(release.published_at).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' }) : '';
  const size = apk.size ? `${(apk.size / 1048576).toFixed(1)} MB` : '';
  return { version, url: apk.browser_download_url, text: ['Versión ' + version, date && `publicada el ${date}`, size].filter(Boolean).join(' · ') };
}
