#!/usr/bin/env python3
"""Inline engine + examples (from sibling ../tok-lang) into template.html -> index.html."""
import json, pathlib
here = pathlib.Path(__file__).parent
tpl = (here/'template.html').read_text()
engine = (here/'tok-engine.js').read_text()
examples = {p.stem: p.read_text() for p in sorted((here/'../tok-lang/examples').glob('*.tok'))}
html = tpl.replace('/*__ENGINE__*/', engine).replace('/*__EXAMPLES__*/', json.dumps(examples))
out = here/'index.html'; out.write_text(html)
print(out, len(html), 'bytes; examples:', ', '.join(examples))
