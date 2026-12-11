"""Rebuild named scenes; run the verifier again after export.
The full builder is the single source of geometry and outline rules.
"""
import bpy, pathlib, sys, runpy
root=pathlib.Path(__file__).resolve().parents[1]
names=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
assert names and set(names)<= {'sofa','box','lamp','books','truck','mover','packbox','room'}
# Eight tiny assets share a source .blend: regenerate together to avoid partial manifest state.
runpy.run_path(str(root/'scripts'/'build_assets.py'),run_name='__main__')
