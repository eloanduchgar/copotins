COPOTINS — VERSION NOTIFICATIONS ONESIGNAL + CLOUDFLARE

CONTENU
- Calendrier partagé et disponibilités.
- Événements et réponses Présent / Absent / Je dois demander.
- Albums photo stockés dans Firestore (sans Firebase Storage).
- Centre de notifications interne Firestore.
- Notifications Web Push OneSignal envoyées par un Cloudflare Worker.
- PWA : le service worker sw.js conserve le cache hors ligne et intègre le SDK OneSignal.

ARCHITECTURE DES NOTIFICATIONS
1. Chaque membre se connecte à Firebase Authentication.
2. Le SDK OneSignal associe l'appareil à l'identifiant Firebase UID avec OneSignal.login(uid).
3. Le membre active les notifications depuis le bouton de la cloche.
4. Lors d'un événement, d'une réponse ou d'un ajout de photo, Copotins crée d'abord la notification interne Firestore.
5. Le navigateur appelle le Worker Cloudflare avec le jeton Firebase de l'utilisateur connecté.
6. Le Worker vérifie le jeton Firebase, l'appartenance de l'expéditeur et du destinataire au groupe, ainsi que l'événement/réponse/photo concerné, puis demande à OneSignal d'envoyer le push.

CONFIGURATION ONESIGNAL
- App ID utilisé : 028e5ea8-c344-429a-bfb7-868425554f39
- Dans les réglages Web Push OneSignal, configure le site avec l'origine https://eloanduchgar.github.io.
- GitHub Pages utilise le chemin /copotins/ ; le SDK OneSignal est configuré pour le service worker /copotins/sw.js avec le scope /copotins/.
- La clé REST API OneSignal ne doit jamais être ajoutée aux fichiers du site ou au dépôt GitHub.

CONFIGURATION CLOUDFLARE WORKER
1. Ouvrir le Worker Cloudflare nommé copotins.
2. Remplacer son code par cloudflare-worker/worker.js.
3. Dans Settings > Variables and Secrets, créer ou vérifier un Secret nommé ONESIGNAL_REST_API_KEY contenant la clé REST API OneSignal (valeur saisie uniquement dans Cloudflare).
4. Déployer le Worker.
5. Son URL doit être https://copotins.eloan-duch.workers.dev/ ; si l'URL est différente, modifier PUSH_WORKER_URL dans app.js avant publication.
6. Le Worker refuse les appels dont l'origine HTTP n'est pas https://eloanduchgar.github.io. Le test direct depuis l'aperçu Cloudflare peut donc afficher « Origine non autorisée » ; cela ne prouve pas que le Worker est en panne.

PUBLICATION DU SITE
- Remplacer les fichiers du dépôt GitHub Pages par le contenu du dossier copotins.
- Publier le dépôt, puis ouvrir https://eloanduchgar.github.io/copotins/.
- Le fichier sw.js existant a été conservé et intègre maintenant le SDK OneSignal. Il ne faut pas ajouter un deuxième service worker OneSignal au même scope.
- Les anciens caches PWA sont invalidés avec copotins-shell-v4.

RÈGLES FIRESTORE
- Le fichier firestore.rules conserve les règles du calendrier, des événements, des réponses, des photos et des notifications internes.
- Publier firestore.rules dans Firebase Console > Firestore Database > Rules.
- Aucune collection pushTokens n'est nécessaire dans cette version.
- Aucun déploiement Firebase Cloud Functions n'est requis.

ACTIVATION PAR CHAQUE MEMBRE
- Chaque membre ouvre Copotins, se connecte, ouvre la cloche et clique sur « Activer les notifications push ».
- Chaque navigateur/appareil doit être autorisé individuellement.
- Sur iPhone/iPad, le site doit être ajouté à l'écran d'accueil et ouvert depuis son icône. Web Push nécessite iOS/iPadOS 16.4 ou ultérieur.
- Sur Android/ordinateur, utiliser un navigateur compatible et autoriser les notifications.

TEST CONSEILLÉ
1. Publier d'abord le Worker et le site.
2. Ouvrir Copotins depuis son URL GitHub Pages et activer les notifications sur deux comptes/appareils de test.
3. Depuis le premier compte, créer un événement : le second doit recevoir le push.
4. Répondre à l'événement depuis le second compte : le créateur doit recevoir le push.
5. Ajouter une photo : les autres membres doivent recevoir le push.
6. Vérifier également que les notifications apparaissent dans le centre interne de Copotins.

LIMITES ET SÉCURITÉ
- Les quotas et conditions des offres gratuites OneSignal et Cloudflare peuvent évoluer ; vérifier les tableaux de bord fournisseurs.
- Le Worker valide les requêtes avec Firebase Authentication et les règles Firestore ; CORS seul n'est pas une authentification.
- La clé REST API OneSignal reste uniquement dans le secret Cloudflare.
- Les notifications internes restent dans Firestore même si l'envoi push échoue.
- Les notifications push nécessitent que chaque destinataire ait activé OneSignal sur son appareil.
- Cette archive est préparée mais n'est pas publiée automatiquement sur GitHub Pages ou Cloudflare.

DONNÉES EXISTANTES
- Les chemins Firestore existants du calendrier, des événements, des réponses, des albums et des notifications sont conservés.
- Aucun transfert ou effacement des données Firestore n'est effectué par cette archive.
- La version remplace l'ancien système Firebase Cloud Messaging client/Cloud Functions par OneSignal + Cloudflare Worker.

© 2026 EDG · Tous droits réservés.


CONFIGURATION ONESIGNAL / GITHUB PAGES
--------------------------------------
- Le fichier OneSignalSDKWorker.js est placé à la racine publiée, au même niveau que index.html.
- Le worker contient le SDK OneSignal et le cache PWA Copotins dans une seule inscription.
- app.js utilise le service worker /copotins/OneSignalSDKWorker.js avec le scope /copotins/.
- L'App ID et le Safari Web ID proviennent de la configuration OneSignal du site.
- La clé REST OneSignal reste uniquement dans le secret Cloudflare ONESIGNAL_REST_API_KEY.
- Ne pas enregistrer un deuxième service worker avec le même scope /copotins/. OneSignal s'occupe de l'inscription.
- Après publication, ouvrir Copotins depuis son adresse HTTPS, se connecter, puis activer les notifications dans le panneau.
- Sur iPhone/iPad, ouvrir l'app installée depuis l'écran d'accueil, puis activer les notifications.


NOUVEAUTÉS SOCIALES — VERSION PSEUDOS ET AMIS
--------------------------------------------------
- Chaque membre peut réserver un @pseudo unique (3 à 20 caractères : a-z, chiffres, point et tiret bas).
- Le pseudo est enregistré dans groups/copotins/usernames/{pseudo} et associé au compte Firebase UID.
- Recherche d'un ami par @pseudo et envoi de demande.
- Acceptation/refus des demandes et liste d'amis.
- Invitation à activer les notifications affichée sur l'accueil si elles ne sont pas activées ; « Plus tard » masque la proposition pour la session en cours.
- Le nom existant du profil et les disponibilités sont conservés.

MISE À JOUR IMPORTANTE
1. Publier tous les fichiers du dossier copotins sur GitHub Pages.
2. Mettre à jour les règles Firestore avec le fichier firestore.rules fourni.
3. Ne pas supprimer les collections existantes.
4. À la première ouverture, chaque membre choisit son @pseudo. Le pseudo est unique et les collisions sont refusées.
5. Tester avec deux comptes distincts : réserver les pseudos, rechercher l'autre, envoyer puis accepter une demande.

Les groupes privés, événements ciblés et conversations de groupe ne sont pas encore inclus dans cette étape : ils nécessitent des règles d'accès dédiées et seront ajoutés dans une étape suivante pour éviter d'exposer les conversations ou événements privés.


NOUVEAUTÉS — GROUPES PRIVÉS, ÉVÉNEMENTS CIBLÉS ET DISCUSSIONS
----------------------------------------------------------------
- Création de groupes privés depuis la section « Groupes privés & discussions ».
- Sélection des amis à inviter ; le créateur est automatiquement membre.
- Liste des groupes dont le compte connecté est membre.
- Discussion de groupe en temps réel via Firestore onSnapshot.
- Messages limités à 1 000 caractères ; affichage différencié des messages envoyés.
- Création d'événements pour « Tout le monde » ou pour un groupe privé.
- Les événements privés, leurs réponses et leurs albums photos sont stockés sous le document du groupe privé.
- Les règles Firestore contrôlent la lecture et l'écriture des métadonnées, messages, événements, réponses et photos selon l'appartenance au groupe.
- Les événements publics et leurs chemins Firestore existants sont conservés.
- Le cache PWA est renouvelé (copotins-shell-v5).

MISE À JOUR
1. Publier le contenu complet du dossier copotins sur GitHub Pages.
2. Remplacer les règles Firestore par le fichier firestore.rules de cette archive.
3. Ne pas effacer les collections Firestore existantes.
4. Tester avec au moins deux comptes déjà amis : créer un groupe, sélectionner l'ami, envoyer des messages et vérifier que le groupe apparaît chez les deux membres.
5. Créer un événement public puis un événement privé ciblé ; vérifier que l'événement privé n'apparaît qu'aux membres du groupe.
6. Tester réponses et photos sur un événement privé.

LIMITES DE CETTE VERSION
- Les messages sont synchronisés en temps réel dans l'application, mais les notifications push OneSignal pour chaque nouveau message ne sont pas encore raccordées.
- La gestion avancée des invitations (accepter/refuser avant d'être ajouté au groupe), le départ d'un groupe, l'exclusion de membres et les rôles d'administration ne sont pas inclus.
- Pour cette première version, seuls les amis déjà acceptés peuvent être sélectionnés dans le formulaire ; l'accès effectif est limité aux UID enregistrés dans memberIds.
- Les messages et les photos consomment les quotas Firestore ; les photos restent soumises à la limite du document Firestore.

CALENDRIER
- Le clic sur une date alterne entre Disponible et Non disponible.
- Les changements sont affichés immédiatement, les écritures Firestore sont sérialisées pour éviter qu'un clic rapide écrase une modification précédente, et l'état local est conservé pendant l'enregistrement.
- Les boutons de date exposent aussi leur statut aux technologies d'assistance.

IMPORTANT : cette archive contient le code du Worker, mais n'installe pas elle-même le secret ni le déclencheur dans ton compte Cloudflare. La synchronisation horaire ne fonctionnera qu'après configuration des étapes ci-dessus.


V6 - Navigation par onglets Chat / Calendrier / Événements / Amis. Les listes affichent uniquement les pseudos. Un pseudo est obligatoire avant accès à l’application. Les sélecteurs de membres affichent les amis déjà acceptés.


VERSION 14 - PSEUDOS ET CALENDRIER
- Pseudos jusqu’à 100 caractères (espaces, accents, ponctuation et emojis).
- Bouton « Modifier mon pseudo » dans l’onglet Amis.
- Calendrier : état local immédiat, écritures Firestore sérialisées et protection contre les snapshots anciens pendant une sauvegarde.
- Publier également firestore.rules dans la console Firebase.


CORRECTIF V15 — PSEUDOS AVEC ESPACES ET ACCENTS
La réservation des pseudos utilise une clé Firestore encodée. Les règles Firestore comparent désormais usernameKey au chemin du document, et non le pseudo visible. Après publication des fichiers, republier également firestore.rules dans Firebase Console (Firestore Database > Règles).


VERSION V27 — NOTIFICATIONS ET DATES COMMUNES

Nouveautés :
- Notification interne et push lors d'une demande d'ami et de son acceptation.
- Notification administrateur lors de la création du profil Copotins d'un nouveau compte.
- Notification lors d'un nouveau message privé ou de groupe.
- Notification lorsqu'une date atteint pour la première fois le seuil de deux membres disponibles.
- Une date commune est désormais affichée dès que deux membres minimum sont disponibles.

INSTALLATION V27 :
1. Remplacer les fichiers du site GitHub Pages par ceux de cette archive.
2. Publier le fichier firestore.rules dans Firebase Console > Firestore Database > Règles.
3. Déployer aussi cloudflare-worker/worker.js sur le Worker Cloudflare existant (garder le secret ONESIGNAL_REST_API_KEY configuré).
4. Vérifier que les utilisateurs ont autorisé les notifications push dans Copotins et dans leur navigateur/appareil.

Les notifications internes dans la cloche sont indépendantes de l'autorisation push. Les notifications push nécessitent le Worker Cloudflare à jour et un abonnement OneSignal actif sur l'appareil destinataire.


V28 - Correctif synchronisation calendrier mobile
- Le calcul des dates communes utilise le minimum de 2 personnes.
- Le calendrier commun se met à jour immédiatement après un clic de disponibilité.
- Le profil courant utilise son état local optimiste pendant la synchronisation Firestore.
- Cache PWA renouvelé (v6) et fichiers JS/HTML/CSS revalidés.
Après publication, fermer complètement l'application installée puis la rouvrir.
