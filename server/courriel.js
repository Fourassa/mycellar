import nodemailer from 'nodemailer';

/** Envoi des codes de connexion. Renvoie null si la messagerie n'est pas configurée. */
export function creerCourriel({ hote, port = 465, utilisateur, motDePasse, ...options }) {
  if (!hote || !utilisateur || !motDePasse) return null;
  const transport = nodemailer.createTransport({
    host: hote,
    port,
    secure: port === 465,
    // Sur un autre port, l'envoi échoue plutôt que de passer en clair.
    requireTLS: port !== 465,
    auth: { user: utilisateur, pass: motDePasse },
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
    ...options,
  });
  return {
    verifier: () => transport.verify(),
    envoyerCode: (destinataire, code) => transport.sendMail({
      from: { name: 'Ma cave', address: utilisateur },
      to: { name: '', address: destinataire },
      subject: `Votre code de connexion : ${code}`,
      text: `Votre code pour entrer dans Ma cave est ${code}.\n\nIl est valable 10 minutes. Ne le donnez à personne.\nSi vous n'avez rien demandé, ignorez ce message.\n`,
    }),
  };
}
