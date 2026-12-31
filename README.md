# SPATIA

Espace privé Supabase (connexion obligatoire) avec analyse locale et studio Three.js. Le salon illustré est un SVG décoratif, pas une génération IA.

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

La connexion est requise avant de commencer un projet. Les projets créés auparavant sans compte (`spatia.projects.v1` dans le navigateur) sont proposés à l’ajout après connexion, puis retirés du navigateur un par un dès leur enregistrement confirmé. Des données illisibles sont laissées intactes.

## Espace privé

Copier `.env.example` dans `.env.local` sous `apps\web` et saisir uniquement l’URL Supabase et la clé **publishable**. Sans configuration, la connexion est indisponible et aucun projet ne peut être créé. Ne jamais exposer de clé privilégiée dans Vite. Pour un nouveau projet Supabase, appliquer la migration de `supabase\migrations` une seule fois. Activer les inscriptions par e-mail, autoriser l’origine Vite dans Auth > URL Configuration (ex. `http://localhost:5173`) et configurer un SMTP pour les destinataires externes à l’équipe.

Le SDK Auth gère la session et le nom affiché dans les métadonnées du profil, jamais utilisées pour autoriser l’accès. Les requêtes simples passent par PostgREST avec RLS, sans serveur privilégié. Un projet décrit une pièce à ce stade. Chaque écriture conserve un instantané des notes et du projet. La révision filtre les mises à jour concurrentes. Un projet archivé doit être restauré avant modification. Actualiser pour voir les changements des autres appareils.

Se déconnecter via **Mon profil** masque les projets et revient à la page d’accueil.

**Mot de passe oublié ?** envoie un lien Supabase vers l’origine courante, qui doit figurer dans Auth > URL Configuration > Redirect URLs. **Mon profil > Changer mon mot de passe** vérifie d’abord le mot de passe actuel. Dans les deux cas, les autres sessions sont révoquées ; un jeton d’accès déjà émis reste valable jusqu’à son expiration.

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

Le studio ne propose plus de plans prédéfinis. Dans **Décrire mon projet**, choisir de 1 à 5 plans (1 par défaut). **Affiner cette piste** transmet le plan choisi avec le texte modifiable ; **Demander d’autres variantes** indique à Qwen les noms des pistes à éviter. Chaque envoi nécessite un nouveau consentement et compte pour une tentative, quel que soit le nombre de plans. Les prix sont indicatifs ; le budget de la scène reste le plafond, même si le texte indique un montant supérieur.

## Propositions IA en ligne

**Décrire mon projet** ouvre le conseiller sans exiger de scène sauvegardée. Depuis un nouveau projet privé, utiliser **Créer et décrire mon projet**. Saisir le brief ou le dicter en français, arrêter la dictée puis corriger le texte. La Web Speech API dépend du navigateur et peut utiliser son service distant. SPATIA ne reçoit ni ne stocke l’audio. Choisir éventuellement une photo existante. Le consentement autorise l’envoi du texte, du contexte de la scène et de la photo réduite à Cloudflare.

La fonction `room-plan` utilise les mêmes secrets que `room-render`, vérifie la session et appelle [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/). Appliquer la migration `qwen_plans` avant déploiement. Six tentatives par jour UTC pour toute l’application, quota Workers AI partagé. Les demandes et réponses structurées sont privées ; les dix dernières réussies sont consultables dans le conseiller. Les plans sont adaptés à la scène courante. Les meubles existants sont conservés, les collisions et le coût sont recalculés à partir du catalogue. Les placements et dimensions sont indicatifs. **Ouvrir en 3D** modifie un brouillon, pas la version enregistrée. Les images FLUX sont une étape distincte.

Depuis **Photos → Imaginer cette pièce**, décrire son projet et choisir une piste Qwen. Chaque carte visible affiche une maquette Three.js du mobilier disponible. **Explorer en 3D** active la rotation et le zoom ; **Plan 2D** affiche la vue de dessus, même sans WebGL. **Préparer le rendu photo** reprend la photo, le texte et le plan dans le brouillon. Vérifier les dimensions et enregistrer avant d’autoriser FLUX. **Essayer une autre piste** repart de la scène précédant la première application, pendant cette session. Sur téléphone, faire défiler les pistes horizontalement puis glisser sur l’image pour comparer avant/après.

La version enregistrée contient la direction choisie (`scene.direction`, facultative). `room-render` reconstruit les instructions depuis cette version, en donnant priorité aux dimensions, couleurs et positions finales du mobilier sur le texte de Qwen. Pour une scène manuelle, les notes du projet servent de brief. Cloudflare reçoit aussi une copie PNG de la photo (480 px maximum), le type de pièce et le budget. Les illustrations ne modifient pas la géométrie et ne garantissent pas le respect des dimensions.

Appliquer les migrations, configurer `CLOUDFLARE_ACCOUNT_ID` et `CLOUDFLARE_API_TOKEN` dans les secrets Edge Functions (jamais dans Vite), puis déployer `room-render`. La fonction valide le jeton utilisateur via `auth.getUser` au lieu du contrôle JWT historique de la passerelle. Elle vérifie le projet, la version et l'accès à la photo sous RLS avant toute écriture privilégiée. Les résultats se trouvent dans le bucket privé `ai-renders` et sont associés aux révisions du projet, de la scène et à la photo choisie. Supprimer une photo source ne supprime pas ses rendus.

Appliquer `scene_renders` avant la nouvelle version de `room-render`. Un seul essai simultané par scène, version du projet et photo, sans relance automatique. Les images précédentes restent consultables lors d’une régénération. Chaque essai requiert un nouveau consentement et compte dans la limite de 24 par jour UTC pour toute l’application. Si un traitement reste bloqué en `running`, vérifier côté fournisseur et stockage avant toute intervention. Les neurones estimés ne constituent pas une facture ni une garantie de gratuité. [Tarifs Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/).

`supabase\tests\projects.sql` vérifie l’isolation de deux comptes temporaires et l’historique dans une transaction annulée. Playwright utilise un serveur simulé pour les parcours de compte. Pour la recette réelle, confirmer une adresse autorisée, créer un projet, rouvrir la session sur un autre appareil et comparer les versions après archivage et restauration.
