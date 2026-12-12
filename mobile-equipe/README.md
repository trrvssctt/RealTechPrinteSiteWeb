# RealTech : application Android des employés

Enveloppe Capacitor autour de **https://realtechprint.com/equipe** (ventes, encaissements, livraisons,
stock, inventaires, dépenses, pointage, congés, bulletins). Les écrans font partie du site React :
une mise à jour du site met à jour l'application, sans republier d'APK. L'APK n'apporte que le natif :
empreinte digitale pour déverrouiller, bouton retour, ouverture et partage des PDF, écran hors connexion.

Pas de Firebase : l'application des employés ne reçoit pas de notifications push (elle affiche ses
notifications à l'ouverture). Icône verte, pour ne pas la confondre avec l'application du patron (bleue).

## Compiler

```bash
cd mobile-equipe
npm install
export ANDROID_HOME=$HOME/Android/Sdk
# Un JDK 17 ou 21 : le JDK d'Android Studio (Java 25) est trop récent pour Gradle 8.11
export JAVA_HOME=$HOME/.gradle/jdks/eclipse_adoptium-21-amd64-linux.2
npm run apk
# → android/app/build/outputs/apk/debug/app-debug.apk
```

## Mettre l'APK à disposition des employés

L'APK n'est jamais dans le dépôt. Sur le VPS, le copier dans `backend/downloads/realtech-equipe.apk`
(ou indiquer un autre chemin avec la variable `EMPLOYEE_APK_FILE` dans `backend/.env`) :

```bash
scp android/app/build/outputs/apk/debug/app-debug.apk <vps>:<dossier du site>/backend/downloads/realtech-equipe.apk
```

Il est alors proposé :
- sur **realtechprint.com/application** (page publique, ouverte par le QR code ou le lien WhatsApp) ;
- sur l'écran « L'administration est réservée au gestionnaire » qu'un employé voit en ouvrant /admin.

Pas besoin de redémarrer le serveur : le fichier est lu à chaque téléchargement.

Installation sur le téléphone : autoriser une fois l'installation depuis le navigateur
(Paramètres › Autoriser cette source), puis se connecter avec son numéro et son code.

## Version signée

L'APK de débogage s'installe sans problème. Pour une version signée (Play Store ou mises à jour
sans désinstaller entre deux ordinateurs), créer une clé dans Android Studio
(*Build › Generate Signed App Bundle / APK*) et ne jamais la commiter.
