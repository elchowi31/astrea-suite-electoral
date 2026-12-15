import QRCode from 'qrcode';
import './install.css';
import { LATEST_APK_URL, LATEST_RELEASE_API, describeRelease, detectPlatform, installPageUrl } from './installInfo';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pageUrl = installPageUrl(window.location);
const download = byId<HTMLAnchorElement>('download');
const release = byId<HTMLParagraphElement>('release');
const otherDevice = byId<HTMLParagraphElement>('other-device');
const pageLink = byId<HTMLAnchorElement>('page-link');
const qr = byId<HTMLImageElement>('qr');
const share = byId<HTMLButtonElement>('share');
const shareStatus = byId<HTMLParagraphElement>('share-status');

download.href = LATEST_APK_URL;
pageLink.href = pageUrl;
pageLink.textContent = pageUrl;

const platform = detectPlatform(navigator.userAgent);
if (platform === 'ios') {
  otherDevice.hidden = false;
  otherDevice.textContent = 'Este archivo solo funciona en Android. En iPhone use la opción «Agregar a inicio» que aparece más abajo.';
} else if (platform === 'other') {
  otherDevice.hidden = false;
  otherDevice.textContent = 'Está viendo esta página en un computador. Escanee el código QR con el celular Android para descargarla allí.';
}

void QRCode.toDataURL(pageUrl, { margin: 1, width: 440, errorCorrectionLevel: 'M' }).then(url => { qr.src = url; qr.hidden = false; }).catch(() => undefined);

void fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } })
  .then(response => response.ok ? response.json() : null)
  .then(data => {
    const info = data && describeRelease(data);
    if (!info) return;
    download.href = info.url;
    release.textContent = info.text;
  })
  .catch(() => undefined);

share.addEventListener('click', async () => {
  shareStatus.textContent = '';
  try {
    if (navigator.share) { await navigator.share({ title: 'Instalar Astrea Suite', text: 'Descargue Astrea Suite para Android:', url: pageUrl }); return; }
    await navigator.clipboard.writeText(pageUrl);
    shareStatus.textContent = 'Enlace copiado. Péguelo en WhatsApp o en un mensaje.';
  } catch (error) {
    if ((error as DOMException)?.name !== 'AbortError') shareStatus.textContent = `Copie este enlace: ${pageUrl}`;
  }
});
