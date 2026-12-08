# Carburants en Vendée

Carte interactive des prix des carburants (données officielles prix-carburants.gouv.fr) avec historique par station et par carburant.
Site 100 % statique (GitHub Pages), mis à jour par GitHub Actions. Aucun serveur, aucune clé API, aucune dépendance Python.

## Fonctionnement

```
index.html, assets/        interface (Leaflet + OpenStreetMap, Chart.js)
scripts/update.py          téléchargement, filtre Vendée, historisation
.github/workflows/update.yml   exécution automatique
data/stations.json         photo actuelle des stations (alimente la carte)
data/history/<id>.json     historique d'une station : {"since": ..., "series": {"Gazole": [[date, prix], ...]}}
data/meta.json             dernière vérification réussie, départements suivis
```

1. Toutes les 30 minutes, l'Action télécharge le flux instantané avec ruptures (ZIP de ~1 Mo, repli sur le flux sans ruptures), garde les stations dont le code postal commence par `85` et dont les coordonnées GPS sont dans l'emprise de la Vendée, puis réécrit `data/`.
2. Chaque prix est daté par la source (`maj`). Un relevé n'est ajouté à l'historique que si le prix a changé : pas de doublon, pas de faux changement.
3. Chaque jour (~7 h), le flux quotidien de la veille rattrape les changements intervenus entre deux exécutions.
4. En cas d'échec (réseau, fichier illisible, flux anormalement petit), le script s'arrête **avant** d'écrire : les données existantes sont conservées. Les fichiers sont écrits de façon atomique.
5. Le navigateur ne lit que des JSON du même site (pas de CORS, pas de ZIP côté navigateur).

## Ce que la source contient (et ne contient pas)

- Format : XML dans un ZIP. Latitude et longitude sont à diviser par 100 000. Dates au format `AAAA-MM-JJ HH:mm:ss` (heure locale, sans fuseau).
- **Ni le nom ni la marque des stations ne sont publiés.** L'application affiche donc « Enseigne non fournie par la source officielle » et n'invente rien. Seuls l'identifiant, l'adresse, la ville, le code postal et les coordonnées sont disponibles.
- Les ruptures en cours (`rupture` sans `fin`) et les fermetures (`fermeture`, définitive ou temporaire) sont repérées et signalées.
- La source ne fournit pas de code département : il est déduit du code postal, puis les coordonnées sont contrôlées. Une station aux coordonnées invalides est ignorée (visible dans le journal de l'Action).

## Publication

1. Créez un dépôt **public** sur GitHub et déposez-y tous ces fichiers (y compris le dossier `.github`).
2. **Settings → Pages** : Source « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. **Settings → Actions → General → Workflow permissions** : « Read and write permissions ».
4. **Actions → Mise à jour des prix → Run workflow** (mode `instantane`) : la première collecte remplit `data/`. Le site est ensuite à jour tout seul.
5. Le site est disponible sur `https://<utilisateur>.github.io/<dépôt>/` (comptez quelques minutes après chaque commit de données).

GitHub peut désactiver les workflows planifiés après 60 jours sans activité sur le dépôt ; en cas d'arrêt, réactivez-les depuis l'onglet Actions.

## Historique antérieur au lancement

Lancez manuellement le workflow avec :
- mode `annee`, argument `2025` (puis `2024`, `2023`...) : archives annuelles officielles (15 à 35 Mo, disponibles depuis 2007) ;
- mode `jour`, argument `AAAAMMJJ` : l'un des 30 derniers jours.

Les imports se fusionnent avec l'existant dans n'importe quel ordre, sans doublon. Ordre de grandeur : quelques centaines de Ko par station pour de nombreuses années ; commencez par 2022 ou 2023 plutôt que 2007. Chaque fiche indique depuis quelle date l'historique est conservé.

## Étendre le périmètre

**Settings → Secrets and variables → Actions → Variables** : créez `DEPARTEMENTS` = `85,44,49,79,17` (Vendée et voisins) ou une liste de votre choix. Le contrôle GPS s'élargit alors à la France métropolitaine. Pour la France entière, prévoyez un `stations.json` de plusieurs Mo et adaptez le titre dans `index.html`.

## Limites connues

- L'Action est planifiée « au mieux » : un retard de quelques minutes est normal.
- Le flux quotidien `jour/AAAAMMJJ` et les archives annuelles n'ont pas pu être testés à la conception : vérifiez le journal de la première exécution.
- Données sous Licence Ouverte Etalab 2.0 ; fond de carte © contributeurs OpenStreetMap.
