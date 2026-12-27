/** Erreur dont le message peut être montré tel quel à l'utilisateur. */
export class ErreurApi extends Error {
  constructor(statut, message) {
    super(message);
    this.statut = statut;
  }
}
