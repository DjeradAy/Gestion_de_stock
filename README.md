# Le Fournil

Application de stock pour une boulangerie. Le catalogue initial reprend les articles lisibles sur la page du bon de livraison fournie. Les fiches s’utilisent par nom. Elles démarrent à zéro, avec des prix de vente à renseigner si nécessaire. Vérifier les libellés sur le bon original avant la première réception.

## Démarrer sur le PC de la boulangerie

Installer et démarrer Docker Desktop. Ouvrir PowerShell dans le dossier contenant `docker-compose.yml`, puis lancer :

```powershell
docker compose up --build -d
docker compose ps
```

Ouvrir http://localhost:8080. Sur la tablette, se connecter au même Wi-Fi et ouvrir `http://IP_DU_PC:8080`. La commande `ipconfig` affiche l’adresse IPv4 à utiliser. Le PC doit rester allumé et son pare-feu doit autoriser le port 8080 sur le réseau privé.

L’application fonctionne sur un réseau de confiance. Elle n’a pas de comptes utilisateurs. Éviter la redirection du port sur Internet.

## Utilisation

- **Stock** affiche les quantités en réserve et en boutique. On peut ajouter un article par son nom, choisir son unité et corriger le stock après comptage.
- **Réception** ajoute plusieurs lignes à la réserve en une seule validation. Saisir les quantités en pièces, kg ou litres. Par exemple, deux cartons de 5 kg donnent une saisie de 10 kg. Une référence de bon facultative permet de bloquer sa deuxième validation.
- **Sortie boutique** déplace le stock de la réserve vers la boutique. Une ligne invalide bloque tout le lot.
- **Ventes** retire du stock boutique. Renseigner un prix à la pièce dans **Stock → Prix** pour faire apparaître l’article dans cet écran. Le mode « Total de la journée » déduit les ventes déjà saisies.
- **Historique** affiche les mouvements et le chiffre d’affaires de la journée choisie. Le bouton **Actualiser** recharge les saisies des autres appareils.

La base SQLite est conservée dans un volume Docker. Les anciennes données de la démo React restent dans le navigateur. Faire un comptage initial et le saisir via **Ajuster → Fixer le stock compté** avant de démarrer.

## Sauvegarde

Dans PowerShell, depuis le dossier du projet, arrêter brièvement le service pour obtenir une copie cohérente, copier la base puis redémarrer :

```powershell
docker compose stop fournil
docker compose cp fournil:/data/stock.sqlite "./stock-$(Get-Date -Format yyyy-MM-dd-HHmm).sqlite"
docker compose start fournil
```

Conserver une copie sur un autre support. `docker compose down` conserve le volume. L’option `-v` supprime le volume et ses données.

## Publier sur GitHub

Extraire l’archive dans un dossier temporaire. Copier **le contenu** de `Gestion_de_stock-main`, y compris `.gitignore` et `.dockerignore`, à la racine du dépôt local existant. Garder son dossier `.git`. Puis, dans ce dépôt :

```powershell
git status --short
git add -A
git diff --cached --stat
git commit -m "feat: ajouter les réceptions et sorties boutique"
git push origin main
```

Pour une mise à jour sur le PC qui héberge l’appli, récupérer le code puis relancer `docker compose up --build -d` depuis le même dossier Compose. Le volume est réutilisé.

## Démarrer sans Docker

Installer Node.js 24 ou supérieur, puis lancer `npm ci`, `npm run build` et `npm start`. Ouvrir http://localhost:8080. SQLite utilise alors le dossier local `data/`.

Pour développer, laisser `npm start` tourner dans un terminal et lancer `npm run dev` dans un second. Vite transfère les appels API vers le serveur local.

## Architecture

React et Vite pour l’interface, serveur HTTP Node.js, SQLite pour les données. Le déploiement utilise un conteneur et un volume pour une seule boulangerie. Le stockage et la validation sont centralisés côté serveur. Les mises à jour d’un lot sont atomiques et les nouvelles tentatives avec le même identifiant de requête ne doublonnent pas un mouvement.
