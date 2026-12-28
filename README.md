# SPATIA

Galerie locale et espace privé Supabase avec analyse locale et studio Three.js. Le salon illustré est un SVG décoratif, pas une génération IA.

## Développement sous PowerShell

Depuis la racine du dépôt avec Node.js 24 et npm :

```powershell
Set-Location .\apps\web
npm ci
npm run dev
```

Ouvrir l’adresse affichée par Vite. Conserver le même hôte, protocole et port pour retrouver les projets locaux.

## Validation

Depuis `apps\web` :

```powershell
npm run build
npx playwright install chromium --only-shell
npm test
```

Playwright lance son propre serveur. Les captures dans `test-results` permettent de comparer la galerie à 375 et 1440 px. Vérifier le cadrage, la lisibilité des noms longs, le focus clavier, la fermeture par Échap et le retour à la galerie.

## Principes de conception

Les couleurs, la typographie et les styles partagés se trouvent dans `src\style.css`. Fonds papier, texte vert sombre, titres à empattements et libellés sans empattements. Les états de navigation combinent texte et soulignement. Les transitions respectent la réduction des animations.

`src\features\projects\projects.ts` centralise la persistance locale (`spatia.projects.v1`). Les données ne sont ni chiffrées ni isolées par compte. Ne pas saisir de données sensibles. Archiver ne supprime pas le projet. Effacer les données du site supprime les projets.

## Espace privé

Copier `.env.example` dans `.env.local` sous `apps\web` et saisir uniquement l’URL Supabase et la clé **publishable**. Sans configuration, la galerie reste locale. Ne jamais exposer de clé privilégiée dans Vite. Pour un nouveau projet Supabase, appliquer la migration de `supabase\migrations` une seule fois. Activer les inscriptions par e-mail, autoriser l’origine Vite dans Auth > URL Configuration (ex. `http://localhost:5173`) et configurer un SMTP pour les destinataires externes à l’équipe.

Le SDK Auth gère la session et le nom affiché dans les métadonnées du profil, jamais utilisées pour autoriser l’accès. Les requêtes simples passent par PostgREST avec RLS, sans serveur privilégié. Un projet décrit une pièce à ce stade. Chaque écriture conserve un instantané des notes et du projet. La révision filtre les mises à jour concurrentes. Un projet archivé doit être restauré avant modification. Actualiser pour voir les changements des autres appareils.

La galerie change à la connexion sans importer les projets locaux. Se déconnecter via Mon profil pour revenir au navigateur.

Appliquer les migrations dans l’ordre. Dans l’espace privé, ouvrir **Photos** sur la carte d’un projet. Le navigateur réencode chaque JPEG, PNG ou WebP (12 Mo maximum) en WebP sans métadonnées originales, 2 400 px de côté maximum. Le bucket privé `room-photos` limite chaque fichier à 5 Mo. Le chemin `projet/uuid.webp` associe les photos au projet ; les projets archivés sont en lecture seule.

## Analyse locale et studio

Depuis la racine, dans un deuxième terminal PowerShell (Python 3.14, CPU) :

```powershell
Set-Location .\services
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\models.ps1
.\.venv\Scripts\python.exe -m unittest -v
.\.venv\Scripts\python.exe -m uvicorn vision:app --host 127.0.0.1 --port 8017 --no-access-log
```

Seule la dernière ligne est nécessaire aux démarrages suivants. Les poids sont téléchargés une fois (environ 180 Mo, révisions et SHA-256 dans `models.ps1`). Licences des modèles : [RT-DETR R18](https://huggingface.co/PekingU/rtdetr_r18vd) et [Depth Anything V2 Small](https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf), Apache-2.0. Ne pas remplacer par les variantes non commerciales. Three.js : MIT.

Sur `http://localhost:5173`, choisir **Photos > Analyser en local**. Le navigateur envoie le WebP au service local sur le même ordinateur, pas à un fournisseur externe. Service de développement uniquement : une analyse à la fois, pas de stockage des images, pas d’authentification réseau ; ne pas exposer à Internet. Les cadres proposent six catégories (chaise, canapé, lit, table, plante, écran). Les scores ne sont pas des probabilités calibrées. Une carte de profondeur relative n’est pas un relevé métrique. Un clic ajoute un objet à une position libre, pas à une position déduite de la photo.

**Studio 3D** fonctionne aussi sans IA. La pièce est rectangulaire, avec deux murs masqués pour voir l’intérieur. X et Z indiquent le centre au sol en mètres depuis le coin arrière gauche, Y pointe vers le haut. Le moteur vérifie les encombrements rectangulaires par quarts de tour, pas les ouvertures ni la circulation. Un GLB exporte la géométrie visible. La scène JSON est la référence : enregistrer explicitement chaque version ; charger une ancienne version puis enregistrer pour la recopier en tête. Les politiques Supabase interdisent la modification des versions existantes.

Les trois variantes de plan restent calculées par règles, avec prix indicatifs non marchands. Elles modifient le brouillon, contrairement aux rendus en ligne.

## Propositions IA en ligne

Dans **Studio 3D**, vérifier les dimensions, ajuster le mobilier et enregistrer. Ouvrir **Propositions IA**, choisir une photo et autoriser l'envoi avant de générer une ou trois ambiances. Aucun service Python local n'est requis. Le navigateur réduit la photo en PNG de 480 px maximum puis appelle la fonction Supabase `room-render`. Cloudflare reçoit cette copie, les notes, le type de pièce, le budget et une description du mobilier et de ses positions. Les illustrations ne changent pas la géométrie et ne garantissent pas le respect des dimensions.

Appliquer les migrations, configurer `CLOUDFLARE_ACCOUNT_ID` et `CLOUDFLARE_API_TOKEN` dans les secrets Edge Functions (jamais dans Vite), puis déployer `room-render`. La fonction valide le jeton utilisateur via `auth.getUser` au lieu du contrôle JWT historique de la passerelle. Elle vérifie le projet, la version et l'accès à la photo sous RLS avant toute écriture privilégiée. Les résultats se trouvent dans le bucket privé `ai-renders` et sont associés aux révisions du projet, de la scène et à la photo choisie. Supprimer une photo source ne supprime pas ses rendus.

Une demande par style, sans relance automatique. Les essais commencés sont limités à 24 par jour UTC pour l'ensemble de l'application. Un index interdit deux générations simultanées ou réussies pour le même style et les mêmes références. Si un traitement reste bloqué en `running`, vérifier côté fournisseur et stockage avant toute intervention. En cas de quota atteint, les rendus déjà obtenus restent visibles. Les neurones estimés ne constituent pas une facture ni une garantie de gratuité : conserver le plan Workers Free pour éviter les dépassements payants. [Tarifs Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/).

`supabase\tests\projects.sql` vérifie l’isolation de deux comptes temporaires et l’historique dans une transaction annulée. Playwright utilise un serveur simulé pour les parcours de compte. Pour la recette réelle, confirmer une adresse autorisée, créer un projet, rouvrir la session sur un autre appareil et comparer les versions après archivage et restauration.
