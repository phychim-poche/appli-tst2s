# Physique-chimie de poche — Terminale ST2S (dépôt `appli-tst2s`)

Ce dépôt contient **les chapitres de Terminale ST2S** et une copie du moteur. Il est publié sur GitHub Pages : c'est le lien donné aux élèves.

## Ce qu'on modifie ici

- `chapitres/tst2s/<id>.json` : un fichier par chapitre, produit dans la discussion du chapitre avec la compétence « preparer-chapitre-appli ». Les **réglages propres au chapitre** (nombre de questions, nombre de réponses proposées, tolérance, messages d'erreur…) sont dans ses champs `reglages` et `messages_erreurs` : on les modifie depuis la discussion du chapitre.
- `chapitres/tst2s/index.json` : liste des chapitres (`id`, `titre`, `ordre`, `version`) et réglages communs à toute la classe.
- `chapitres/parcours.json` : liste des parcours du dépôt (un seul ici).

Les identifiants de chapitres, notions, cartes et exercices ne changent jamais une fois publiés : la progression des élèves y est attachée.

## Ce qu'on ne modifie pas ici

`index.html`, `styles.css`, `app.js`, `sw.js`, `manifest.webmanifest`, `icons/`, `construire-apercu.py` viennent du dépôt `appli-moteur` et sont écrasés à chaque mise à jour du moteur.

## Vérifier avant de publier

`python3 construire-apercu.py` puis ouvrir `apercu.html` : un fichier unique qui marche sans serveur.

**Attention** : les deux chapitres actuels sont des échantillons de test, à remplacer par les vrais chapitres.
