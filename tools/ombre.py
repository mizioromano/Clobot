"""Occlusione ambientale: quanto cielo vede ogni punto di pelle, abito, volto e capelli. Dà profondità sotto il mento, fra i capelli e nelle pieghe.
Uso interno di volto_blender.py: scrive ombre.bin accanto al volto, letto da build-assets.mjs."""
import json
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def direzioni(n=40):
    i = np.arange(n)+.5; y = 1-2*i/n; a = np.pi*(1+5**.5)*i; r = np.sqrt(1-y*y); return np.column_stack([np.cos(a)*r, y, np.sin(a)*r])

def occlusione(p, n, trees, raggio, D):
    """trees: (BVH, opacità). La luce dall'alto conta di più"""
    out = np.empty(len(p)); W = .55+.45*D[:, 1]
    for i in range(len(p)):
        c = D @ n[i]; k = np.where(c > .08)[0]; o = Vector(p[i]+n[i]*.0025); s = t = 0.
        for j in k:
            w = c[j]*W[j]; t += w; v = 1.
            for tr, op in trees:
                h = tr.ray_cast(o, Vector(D[j]), raggio)
                if h[0] is not None: v *= 1-op*(1-.5*h[3]/raggio)
            s += w*v
        out[i] = s/t if t else 1
    return out

def salva(path, parti, volto, capelli):
    """parti: {nome: (p, n, t)} del corpo, volto e capelli: (p, n, t)"""
    bvh = lambda ps: BVHTree.FromPolygons(np.vstack([p for p, _, _ in ps]).tolist(), np.vstack([t+o for (_, _, t), o in zip(ps, np.cumsum([0]+[len(p) for p, _, _ in ps]))]).tolist())
    corpo = bvh([*parti.values(), volto]); chioma = bvh([capelli]); D = direzioni(); T = [(corpo, 1), (chioma, .55)]
    nuda = bvh([parti['skin'], parti['shoes'], volto]); ris = {}      # l'ombra dell'abito sulla pelle la fa la luce vera
    for k, (p, n, t) in dict(parti, face=volto, hair=capelli).items():
        ris[k] = occlusione(p, n, [(nuda, 1), (chioma, .55)] if k in ('skin', 'face') else T if k != 'hair' else [(corpo, .8), (chioma, .30)], .22 if k != 'hair' else .10, D).astype('f4')
    e = np.vstack([volto[2][:, [0, 1]], volto[2][:, [1, 2]], volto[2][:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]]); g = np.maximum(np.bincount(e[:, 0], minlength=len(volto[0])), 1)
    for _ in range(10): ris['face'] = (.5*ris['face']+.5*np.bincount(e[:, 0], ris['face'][e[:, 1]], len(volto[0]))/g).astype('f4')      # sul viso l'ombra dei capelli sfuma, senza dentelli
    for k in ('dress', 'skirt'): y = parti[k][0][:, 1]; ris[k] = np.where((y > .98) & (y < 1.1), np.maximum(ris[k], .82), ris[k]).astype('f4')   # doppio strato in vita
    ris['face_p'], ris['hair_p'] = volto[0].astype('f4'), capelli[0].astype('f4'); head, blob = {}, b''
    for k, v in ris.items(): head[k] = [v.dtype.str[1:], list(v.shape), len(blob)]; blob += np.ascontiguousarray(v).tobytes()
    j = json.dumps(dict(arrays=head)).encode(); j += b' '*(-(len(j)+4) % 4); open(path, 'wb').write(len(j).to_bytes(4, 'little')+j+blob)
    print('ombre', {k: v.mean().round(2) for k, v in ris.items() if v.ndim == 1})
