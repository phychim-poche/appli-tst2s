"""Construit apercu.html : un fichier unique (moteur + chapitres intégrés) qui s'ouvre
directement depuis le disque, sans serveur. Pratique pour tester ou faire une démo hors ligne.
Usage : python3 construire-apercu.py [id-du-parcours]   (par défaut : le premier de chapitres/parcours.json)"""
import json, pathlib, sys
racine = pathlib.Path(__file__).parent
liste = json.loads((racine / 'chapitres' / 'parcours.json').read_text(encoding='utf-8'))
pid = sys.argv[1] if len(sys.argv) > 1 else liste['parcours'][0]['id']
base = racine / 'chapitres' / pid
idx = json.loads((base / 'index.json').read_text(encoding='utf-8'))
chaps = [json.loads((base / (c.get('fichier') or c['id'] + '.json')).read_text(encoding='utf-8')) for c in idx['chapitres'] if not c.get('a_venir')]
html = (racine / 'index.html').read_text(encoding='utf-8')
css = (racine / 'styles.css').read_text(encoding='utf-8')
js = (racine / 'app.js').read_text(encoding='utf-8')
svg = (racine / 'icons' / 'icon.svg').read_text(encoding='utf-8')
import base64
icone = 'data:image/svg+xml;base64,' + base64.b64encode(svg.encode()).decode()
html = html.replace('<link rel="stylesheet" href="styles.css">', '<style>\n' + css + '\n</style>')
html = html.replace('<link rel="manifest" href="manifest.webmanifest">\n', '')
html = html.replace('href="icons/icon.svg"', 'href="' + icone + '"')
donnees = json.dumps(chaps, ensure_ascii=False).replace('</', '<\\/')
html = html.replace('<!--CHAPITRES_INLINE-->', '<script>window.PARCOURS_INLINE = ' + json.dumps(idx, ensure_ascii=False).replace('</', '<\\/') + ';\nwindow.CHAPITRES_INLINE = ' + donnees + ';</script>')
html = html.replace('<script src="app.js"></script>', '<script>\n' + js.replace('</script', '<\\/script') + '\n</script>')
(racine / 'apercu.html').write_text(html, encoding='utf-8')
print('apercu.html :', len(html) // 1024, 'Ko')
