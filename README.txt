COPOTINS V5 — ÉVÉNEMENTS, ALBUMS PHOTO ET INSTALLATION

FONCTIONNALITÉS
- Création d'événements (nom, date, heure, lieu, description).
- Chaque membre peut répondre : Présent, Absent ou Je dois demander.
- Les réponses et leurs compteurs sont synchronisés en direct.
- Chaque événement possède un album photo partagé.
- Ajout de photos depuis mobile ou ordinateur, compressées dans le navigateur et enregistrées directement dans Firestore (sans Firebase Storage).
- Bouton « Télécharger l’app » : installation PWA sur les navigateurs compatibles.
- Sur iPhone/iPad : Safari > Partager > Sur l'écran d'accueil.
- Le planning, le logo, la charte graphique et le copyright EDG sont conservés.

CONFIGURATION FIREBASE À FAIRE
1. Firebase Console > Authentication : activer Adresse e-mail/Mot de passe.
2. Firestore Database : ouvrir Règles, remplacer par firestore.rules et Publier.
3. Aucun bucket Firebase Storage n'est nécessaire : les photos compressées sont enregistrées dans les documents Firestore.
4. Authentication > Paramètres > Domaines autorisés : ajouter le domaine Firebase Hosting.

TEST LOCAL
Depuis le dossier du projet :
  python -m http.server 8000
Ouvrir http://localhost:8000/login.html
Les fonctions PWA d'installation nécessitent HTTPS (ou localhost). Firebase Hosting fournit HTTPS.

PUBLICATION
Dans le dossier :
  firebase login
  firebase deploy --only hosting
Pour publier les règles :
  firebase deploy --only firestore:rules,storage
Ou coller les deux fichiers de règles dans la console Firebase.

IMPORTANT — VIE PRIVÉE ET PHOTOS
Les événements, les réponses et les photos sont visibles par les comptes connectés au projet Copotins.
Les règles autorisent les comptes connectés à consulter les albums et les réponses ; les utilisateurs ne peuvent modifier que leurs propres réponses et téléverser leurs propres photos.
Le lien d'accès au site n'est pas une invitation privée : toute personne qui crée un compte peut rejoindre le groupe. Il faudra ajouter un code d'invitation côté serveur pour réserver l'accès au cercle d'amis.
Avant de publier des photos de quelqu'un, demande son accord. Évite les images contenant des informations personnelles ou sensibles.
Les photos sont stockées dans Firestore sous forme d'images JPEG compressées (environ 650 Ko maximum visé par photo, avec limite technique de sécurité). Firestore impose 1 Mio maximum par document et son offre gratuite comporte des quotas de stockage, lectures et écritures. Surveille la consommation dans Firebase Console ; de nombreux albums volumineux peuvent dépasser les quotas gratuits.

SIGNATURE
© 2026 EDG · Tous droits réservés.

V6 : Firebase Storage supprimé. Les photos sont compressées dans le navigateur et stockées directement dans Firestore.
