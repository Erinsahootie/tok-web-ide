#!/usr/bin/env python3
"""Inline engine + AI client + examples (from sibling ../tok-lang) into template.html -> index.html."""
import json, pathlib
here = pathlib.Path(__file__).parent
tpl = (here/'template.html').read_text()
engine = (here/'tok-engine.js').read_text()
ai = (here/'tok-ai.js').read_text()
examples = {p.stem: p.read_text() for p in sorted((here/'../tok-lang/examples').glob('*.tok'))}
version = (here/'VERSION').read_text().strip()
html = (tpl.replace('/*__ENGINE__*/', engine)
           .replace('/*__AI__*/', ai)
           .replace('/*__EXAMPLES__*/', json.dumps(examples))
           .replace('/*__VERSION__*/', version))
assert '/*__' not in html, 'unreplaced placeholder left in index.html'
out = here/'index.html'; out.write_text(html)
print(out, len(html), 'bytes; examples:', ', '.join(examples))
