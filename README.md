# mycellar

Site web pour gérer une cave à vin, avec une place pour les whiskys, rhums et autres bouteilles : on photographie une étiquette, la fiche se préremplit, et le site indique quelles bouteilles ouvrir en premier. Il s'installe sur son propre serveur avec Docker et s'utilise depuis un téléphone ou un ordinateur. L'interface est en français.

## Ce que fait le site

- **Ajout par photo.** La photo de l'étiquette préremplit la fiche (domaine, appellation, millésime, couleur…). Si l'étiquette de devant ne dit pas tout, on ajoute celle de derrière : les deux sont lues ensemble. Les champs incertains sont signalés, et rien n'est enregistré sans relecture. Sans service de lecture configuré, la fiche se remplit à la main.
- **Fiches en double.** Deux photos du même vin ne sont pas toujours lues pareil. Avant de créer une fiche, le site propose celles qui se ressemblent, même avec une faute de lecture ou un millésime manquant. Deux fiches déjà créées se réunissent depuis l'une d'elles, avec « Fusionner avec une autre fiche » : on tranche leurs désaccords, et le stock, les cases, l'historique et toutes les photos sont gardés. Le site ne fusionne jamais seul.
- **Vins et autres bouteilles.** Une fiche est un vin par défaut. Elle peut aussi être un whisky, un rhum, un autre spiritueux ou « autre » (bière, cidre…), avec l'âge et le degré à la place de l'appellation et de la couleur.
- **Entrées et sorties.** Chaque mouvement est daté, avec un motif facultatif. Le stock en découle. Le site demande toujours confirmation avant de sortir une bouteille, pour éviter les erreurs au doigt.
- **Conseils de garde.** Chaque vin est classé : à boire en priorité, à boire maintenant, à garder ou dépassé. L'estimation part de l'appellation, sinon de la région, sinon de la couleur, et peut être corrigée sur la fiche. Un spiritueux affiche des conseils de conservation à la place.
- **Rangement.** La cave se découpe en zones, et chaque zone en cases (B3 = colonne B, ligne 3). Une zone se renomme, s'agrandit ou se réduit après coup ; la réduction est refusée tant qu'une bouteille occupe une case à enlever. Le mode « Déplacer des bouteilles » permet de déplacer ou d'échanger une ou plusieurs bouteilles sur le plan, y compris vers une autre zone. Depuis une fiche, le plan de la zone mène aussi aux fiches des autres bouteilles : il suffit de toucher leur case.
- **Remplissage d'une zone en photos.** Le site demande une case après l'autre (A1, B1, C1…) : on photographie, on répète la même bouteille ou on passe. L'étiquette de derrière s'ajoute sur le moment ou à la vérification. Les étiquettes sont lues pendant qu'on continue, et les fiches se vérifient ensuite, une par une. En attendant, les photos restent sur l'appareil : le remplissage peut s'interrompre et reprendre sur ce même appareil. La caméra intégrée à la page demande une adresse en `https` ([règle des navigateurs](https://developer.mozilla.org/docs/Web/API/MediaDevices/getUserMedia)) ; sinon, le site ouvre l'appareil photo du téléphone.
- **Impression en PDF.** Le plan des zones montre chaque bouteille dans sa case, puis donne par ordre alphabétique les cases où la trouver. La liste reprend toutes les bouteilles en cave, avec quantité, conseil de garde, rangement et prix estimé.
- **Valeur de la cave.** Le total additionne les prix saisis, avec leur source et leur date. Un prix de plus de 12 mois est signalé comme à revoir.
- **Sur téléphone.** Le menu se place en bas de l'écran, les filtres de la liste se replient derrière un bouton et les plans se touchent au doigt.
- **Une cave par personne.** Chaque compte ne voit que ses bouteilles ; l'administrateur peut ouvrir la cave d'un membre pour l'aider. Les inscriptions sont fermées au départ.

À savoir :

- Les durées de garde sont des ordres de grandeur. Leurs sources sont citées dans [`garde-durees.js`](public/shared/garde-durees.js).
- Le site ne va pas chercher les prix : il propose des liens de recherche, et c'est vous qui saisissez le montant.

## Installation avec Docker

Il faut [Docker](https://docs.docker.com/engine/install/) avec [Docker Compose](https://docs.docker.com/compose/install/), et Git.

```sh
git clone https://github.com/Fourassa/mycellar.git
cd mycellar
cp .env.example .env
```

Ouvrez `.env` et choisissez un `MOT_DE_PASSE` d'au moins 8 caractères, puis démarrez :

```sh
docker compose up -d --build
```

Le site répond sur `http://adresse-du-serveur:3000`. Entrez avec le mot de passe choisi : il ouvre la cave de l'administrateur.

Si le site ne démarre pas, `docker compose logs mycellar` en donne la raison.

## Réglages

Les réglages se trouvent dans `.env`, que Git ignore. N'écrivez jamais de vraie valeur dans `.env.example`. Seul `MOT_DE_PASSE` est obligatoire.

| Variable | Rôle |
| --- | --- |
| `MOT_DE_PASSE` | Mot de passe de l'administrateur. 8 caractères minimum, 12 pour l'accès par internet. |
| `PORT_NAS` | Port du serveur où le site est joignable avec Docker. 3000 par défaut. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Lecture des étiquettes par Cloudflare Workers AI. |
| `ANTHROPIC_API_KEY` | Lecture des étiquettes par l'API Claude. Ignorée si Cloudflare est configuré. |
| `MODELE_ETIQUETTE` | Autre modèle de lecture, à choisir chez le service configuré. |
| `ADRESSE_SITE` | Adresse publique du site en `https`, nécessaire à la connexion avec Google. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Connexion avec Google. |
| `SMTP_HOTE`, `SMTP_PORT`, `SMTP_UTILISATEUR`, `SMTP_MOT_DE_PASSE` | Connexion par code reçu par e-mail. Port 465 par défaut. |
| `PORT`, `DOSSIER_DONNEES` | Port et dossier des données, seulement sans Docker. |

Si une valeur contient `$` ou `#`, mettez-la entre apostrophes : `MOT_DE_PASSE='…'` ([syntaxe du fichier](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/#env-file-syntax)).

Après une modification de `.env`, relancez `docker compose up -d`.

### Lecture des étiquettes

La photo, ou les deux si l'étiquette de derrière est ajoutée, est envoyée au service choisi :

- **Cloudflare Workers AI** : [créer le jeton et trouver l'identifiant de compte](https://developers.cloudflare.com/workers-ai/get-started/rest-api/), [quota gratuit et tarifs](https://developers.cloudflare.com/workers-ai/platform/pricing/). La consommation du jour se lit dans le [tableau de bord](https://dash.cloudflare.com/?to=/:account/ai/workers-ai).
  Si le modèle principal (Gemma 4) est saturé ou trop lent, un second modèle du même service, [Qwen 3.8](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/), prend le relais.
- **API Claude**, payante : [obtenir une clé](https://platform.claude.com/docs/en/get-api-key).

Renvoyer une photo déjà lue ne refait pas d'appel, tant que le site n'a pas redémarré. Les deux étiquettes d'une bouteille partent dans un même appel. Pendant le remplissage d'une zone, la dernière photo attend 10 secondes avant d'être lue, le temps d'y joindre celle de derrière.

### Accès par internet

Le container ouvre un second port, 3001, réservé à [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/). Il reste fermé si `MOT_DE_PASSE` a moins de 12 caractères.

Reliez le container `cloudflared` au réseau Docker de mycellar, puis dirigez le tunnel vers `http://mycellar:3001`. Ne publiez pas ce port et ne dirigez pas le tunnel vers le port 3000 : le site ne distinguerait plus internet du réseau local.

### Connexion avec Google

1. Renseignez `ADRESSE_SITE`, par exemple `https://cave.exemple.fr`.
2. Créez un identifiant OAuth de type « Application Web » ([documentation de Google](https://developers.google.com/identity/openid-connect/openid-connect)).
3. Déclarez comme adresse de retour `https://cave.exemple.fr/api/google/retour`, avec votre propre adresse.
4. Renseignez `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`.
5. Entrez sur le site par son adresse publique avec le mot de passe, puis reliez votre compte Google dans la page Compte. Le mot de passe ne fonctionne alors plus que sur le réseau local.

### Ouvrir le site à d'autres personnes

L'administrateur ouvre les inscriptions dans la page Compte, une fois la connexion avec Google ou par e-mail configurée. Il doit d'abord relire le texte sur les données personnelles et y mettre son adresse de contact.

Chaque compte, sauf celui de l'administrateur, est limité à 500 fiches, 3 000 bouteilles rangées dans des cases, 200 Mo de photos et 100 lectures d'étiquettes par jour. Les lectures de tous ces comptes sont aussi plafonnées à 400 par jour.

Dans la page Compte, « Ouvrir ce compte » fait entrer l'administrateur dans la cave d'un membre, pour la consulter ou la corriger à sa place. Un bandeau rappelle de qui est la cave, avec un bouton pour revenir à la sienne. Le membre n'est pas prévenu : le texte sur les données personnelles doit annoncer cette possibilité. Relier Google, fermer les sessions ou supprimer le compte restent réservés au membre dans ce mode.

Les PDF sont créés un par un. Une personne ne peut en demander qu'un à la fois.

## Sauvegarde et mise à jour

La base SQLite et les photos sont dans le volume Docker `cave`. `docker compose down` le garde, `docker compose down -v` l'efface.

### Sauvegarder

Arrêtez le site pendant la copie, pour que la base et les photos correspondent ([méthode décrite par Docker](https://docs.docker.com/engine/storage/volumes/#back-up-restore-or-migrate-data-volumes)) :

```sh
mkdir -p backups
docker compose stop
docker run --rm --volumes-from "$(docker compose ps -aq mycellar)" -v "$PWD/backups:/backup" alpine \
  tar czf "/backup/cave-$(date +%F).tar.gz" -C /data .
docker compose start
```

Git ignore le dossier `backups/`. Gardez une copie sur un autre appareil, ainsi que de votre `.env`.

### Restaurer

Ces commandes remplacent tout le contenu actuel de la cave. Adaptez le nom du fichier :

```sh
docker compose stop
docker run --rm --volumes-from "$(docker compose ps -aq mycellar)" -v "$PWD/backups:/backup" alpine \
  sh -c 'tar tzf /backup/cave-2026-01-31.tar.gz >/dev/null && rm -rf /data/* && tar xzf /backup/cave-2026-01-31.tar.gz -C /data'
docker compose start
```

### Mettre à jour

Faites une sauvegarde, puis :

```sh
git pull
docker compose up -d --build
```

La base est adaptée automatiquement au démarrage.

## Développement

Il faut [Node.js](https://nodejs.org/) 22.13 ou plus récent. La base utilise le [module SQLite de Node](https://nodejs.org/api/sqlite.html), et les pages n'ont pas d'étape de compilation.

```sh
npm ci
cp .env.example .env   # puis renseigner MOT_DE_PASSE
npm run dev            # http://localhost:3000, redémarre à chaque modification
npm test
```

Sans Docker, les données vont dans le dossier `data/`, que Git ignore.

| Dossier | Contenu |
| --- | --- |
| `server/` | Serveur HTTP, API, comptes, base, PDF et lecture des étiquettes |
| `server/migrations/` | Évolutions de la base, appliquées dans l'ordre des noms |
| `public/` | Pages du site |
| `public/shared/` | Règles communes au navigateur et au serveur : types de bouteilles, garde, prix, rangement, rapprochement des fiches |
| `test/` | Tests |

Tout changement visible, ou tout nouveau réglage, met à jour ce README dans la même pull request.

## Licence

[MIT](LICENSE)
