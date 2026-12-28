import { h } from './dom.js';
import { versJpeg } from './photo.js';

/** Absent sur le réseau local en http : les navigateurs réservent la caméra aux pages en https. */
export const cameraPossible = () => Boolean(navigator.mediaDevices?.getUserMedia);

/** Caméra affichée dans la page, pour enchaîner les photos sans quitter le site. */
export function creerCamera() {
  const video = h('video', { muted: true, autoplay: true, playsInline: true, 'aria-label': 'Image de la caméra' });
  const lampe = h('button', { type: 'button', hidden: true, 'aria-pressed': 'false', onclick: () => eclairer(!allumee) }, 'Lampe');
  let flux = null;
  let allumee = false;
  let fermee = false;

  async function demarrer() {
    const recu = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } },
    });
    // La page a pu être quittée pendant la demande d'autorisation.
    if (fermee) return couper(recu);
    if (flux) couper(flux);
    flux = recu;
    video.srcObject = flux;
    allumee = false;
    lampe.setAttribute('aria-pressed', 'false');
    lampe.hidden = !flux.getVideoTracks()[0].getCapabilities?.().torch;
    await video.play();
  }

  async function eclairer(voulue) {
    try {
      await flux.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: voulue }] });
      allumee = voulue;
      lampe.setAttribute('aria-pressed', String(allumee));
    } catch {
      lampe.hidden = true;
    }
  }

  const couper = (f) => f.getTracks().forEach((piste) => piste.stop());

  return {
    video,
    lampe,
    demarrer,
    /** Vrai si le téléphone a coupé la caméra, par exemple après une mise en veille. */
    coupee: () => !flux || flux.getVideoTracks()[0].readyState === 'ended',
    async prendre() {
      if (!video.videoWidth) throw new Error("La caméra n'est pas encore prête. Réessayez.");
      return versJpeg(video, video.videoWidth, video.videoHeight);
    },
    fermer() {
      fermee = true;
      if (flux) couper(flux);
    },
  };
}
