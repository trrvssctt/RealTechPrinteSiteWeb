# RealTech Patron : application Android du gérant

L'application est une enveloppe Capacitor autour de l'espace **https://realtechprint.com/patron**.
Les écrans (Accueil, Ventes, Immobilier, Activité, Plus) font partie du site React : une mise à jour
du site met à jour l'application, sans republier d'APK. L'APK n'apporte que le natif : notifications
push, ouverture et partage des PDF, icône, écran hors connexion.

Accès réservé aux comptes **admin**. Les employés sont renvoyés vers leur espace.

## 1. Côté serveur (une seule fois)

1. Exécuter les migrations, dans cet ordre, sur la base :
   `backend/sql/20261206_immobilier.sql` puis `backend/sql/20261207_activity_push.sql`.
2. Créer un projet sur https://console.firebase.google.com (gratuit).
3. Console Firebase › Paramètres du projet › **Comptes de service** › *Générer une nouvelle clé privée*.
   Copier le fichier JSON sur le VPS, hors du dépôt, par exemple `/opt/realtech/firebase-service-account.json`.
4. Dans `backend/.env` du VPS :
   `FCM_SERVICE_ACCOUNT_FILE=/opt/realtech/firebase-service-account.json`
5. Redémarrer le backend. Sans cette variable, tout fonctionne (fil d'activité compris), mais aucune notification n'est envoyée.

## 2. Côté application

1. Console Firebase › Ajouter une application **Android**, nom du package : `com.realtech.patron`.
2. Télécharger `google-services.json` et le placer dans `mobile/android/app/` (ignoré par git).
3. Compiler :

```bash
cd mobile
npm install
export ANDROID_HOME=$HOME/Android/Sdk
# Un JDK 17 ou 21 complet : le Java système n'a pas javac, celui d'Android Studio (Java 25) est trop récent pour Gradle 8.11
export JAVA_HOME=$HOME/.gradle/jdks/eclipse_adoptium-21-amd64-linux.2
npm run apk
# → android/app/build/outputs/apk/debug/app-debug.apk
```

Installer l'APK sur le téléphone, se connecter avec le compte admin, puis **Plus › Activer les notifications**
et **Envoyer une notification d'essai**.

Pour le Play Store : `npm run release` (bundle signé, il faut créer une clé de signature dans Android Studio
et ne jamais la commiter).

Node 20 suffit : le projet utilise Capacitor 7 (Capacitor 9 exige Node 24).

## Ce qui déclenche une notification

Par défaut : nouvelle vente ou commande, encaissement, vente annulée, facture générée ou annulée,
produit créé ou supprimé, dépense, loyer encaissé ou annulé, nouveau bail, préavis, fin de bail.
Le réglage se fait par téléphone dans **Plus**. Le fil **Activité** contient tout, notifié ou non.

## Tester contre un serveur local

Remplacer temporairement `server.url` dans `capacitor.config.json` par `http://10.0.2.2:8080/patron`
(émulateur) avec `"cleartext": true`, puis `npx cap sync android`. Remettre l'adresse de production avant de compiler.
