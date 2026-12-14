# Passer « Physique-chimie de poche » sur la Forge des communs

But : héberger l'appli sur la Forge des communs numériques éducatifs (forge.apps.education.fr, service de l'Éducation nationale hébergé en France), sans casser le site GitHub actuel.

## Principe retenu

- **GitHub reste l'atelier** : c'est là que Claude travaille (la Forge n'est pas joignable depuis l'environnement de Claude).
- **La Forge devient la vitrine** : à chaque modification de `main` sur GitHub, une action recopie automatiquement le dépôt sur la Forge, qui republie le site (Pages de la Forge).
- Le site GitHub (https://phychim-poche.github.io/appli-tst2s/) **reste en ligne** tant que vous ne décidez pas de l'arrêter.

## Point important : la progression des élèves

La progression est enregistrée dans le navigateur de l'élève, **par adresse de site**. En passant de `phychim-poche.github.io` à une adresse `…forge.apps.education.fr`, chaque élève repart de zéro et doit réinstaller l'appli sur l'écran d'accueil.
→ Plus la bascule est faite tôt, moins il y a de perte. L'idéal : donner directement l'adresse Forge aux élèves, sinon basculer juste après la présentation.

## Ce qui est déjà prêt (branche `claude/project-thread-qd6sua` des 2 dépôts)

- `.gitlab-ci.yml` : publie le site sur les Pages de la Forge (sert uniquement sur la Forge).
- `.github/workflows/miroir-forge.yml` : recopie `main` de GitHub vers la Forge. Il **ne fait rien** tant que le jeton n'est pas configuré.
Ces fichiers n'affectent pas le site GitHub. Ils seront fusionnés dans `main` avec votre accord (pas avant la présentation du 15/12).

## Étapes à faire vous-même (≈ 20 min)

1. **Se connecter à la Forge** : https://forge.apps.education.fr → « Se connecter » avec vos identifiants académiques (le compte peut demander une validation la première fois).
2. **Créer un groupe** (conseillé) : « Nouveau groupe » → nom « Physique-chimie de poche », identifiant `phychim-poche` par exemple. Les adresses seront plus jolies.
3. **Créer deux projets vides** dans ce groupe : `appli-tst2s` (visibilité **Public**) et `appli-moteur` (**Privé**). Décocher « Initialiser avec un README ».
4. **Créer un jeton pour chaque projet** : dans le projet → Paramètres → Jetons d'accès → Ajouter : nom `miroir-github`, rôle **Maintainer**, droit **write_repository**, date d'expiration lointaine. Copier le jeton (il ne s'affiche qu'une fois).
5. **Sur GitHub, pour chaque dépôt** : Settings → Secrets and variables → Actions
   - onglet *Secrets* → New repository secret : `FORGE_TOKEN` = le jeton du projet Forge correspondant ;
   - onglet *Variables* → New repository variable : `FORGE_DEPOT` = chemin du projet Forge, par ex. `phychim-poche/appli-tst2s`.
6. **Me dire « c'est fait »** : je fusionne la branche dans `main`, l'action recopie le dépôt sur la Forge et la Forge publie le site.
7. **Sur la Forge, projet appli-tst2s** → Déployer → Pages : noter l'adresse du site (de la forme `https://<groupe>.forge.apps.education.fr/appli-tst2s/`). Dans les paramètres de Pages, décocher « Utiliser un domaine unique » si l'adresse proposée est illisible. Vérifier que la visibilité de Pages est « Tout le monde ».
8. **Tester sur téléphone** l'adresse Forge (ouverture, chapitres, mode hors ligne, installation).
9. **Plus tard, avec votre accord** : afficher sur le site GitHub un message « l'appli a déménagé » avec le lien Forge, puis désactiver GitHub Pages.

## Ce que la migration apporte vraiment

L'appli ne stocke rien sur un serveur (pas de compte, progression dans le téléphone) : le gain porte surtout sur l'hébergement institutionnel en France (RGPD, confiance des familles et de l'établissement) et sur la visibilité auprès des collègues, plus que sur une faille à corriger.
