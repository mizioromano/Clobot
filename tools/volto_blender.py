"""Costruisce il volto in Blender: testa ricavata dalle immagini (testa_misure.py), pelle, occhi, ciglia, denti, espressioni, capelli lunghi neri.
Uso: python tools/volto_blender.py testa.npz mpfb.glb frontale.png corpo.npz uscita.glb     (serve: pip install bpy)
Da mpfb.glb arrivano solo il disegno della pelle del corpo e i bulbi oculari. frontale.png: immagine 1408x1760 generata con IA."""
import bpy, sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
TESTA, SRC, FOTO, BODY, OUT = sys.argv[-5:]
rng = np.random.default_rng(7); random.seed(7)
gl = lambda a: np.column_stack([a[:, 0], a[:, 2], -a[:, 1]])      # Blender -> y in alto
bl = lambda a: np.column_stack([a[:, 0], -a[:, 2], a[:, 1]])
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
unit_ = lambda a: a/(np.linalg.norm(a, axis=1)[:, None]+1e-12)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
O = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
eyes = O['Human.high-poly']; ATL = next(n.image for n in O['Human'].data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and 'skinned' in n.image.name)
def co(o):
    a = np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co', a); return gl(a.reshape(-1, 3))

# ---- testa: centimetri -> metri del corpo, mento e nuca al loro posto ----
Z = np.load(TESTA); SC = .0103; OFF = np.array([0, 1.617, .036]); NM = [str(n) for n in Z['nomi']]; e0 = .7*Z['sorriso']*[not n.startswith(('jaw', 'mouthUpper', 'mouthLower', 'mouthClose')) for n in NM]; e0[NM.index('mouthShrugLower')] += .12; e0[[NM.index(n) for n in ('browOuterUp_L', 'browOuterUp_R', 'browInnerUp_L', 'browInnerUp_R')]] += [.18, .18, .34, .34]   # sorriso appena accennato, labbra chiuse, sguardo aperto
P = Z['P']+np.tensordot(e0, Z['E'], 1); P[:, 0] *= 1-.055*ss(-1.0, -6.0, P[:, 1])*ss(-10.5, -8, P[:, 1])*ss(.5, 3, np.abs(P[:, 0])); P[:, 1] += .09*ss(11.6, 13.0, P[:, 2])*ss(-1.6, -.6, P[:, 1])*ss(2, .6, P[:, 1]); P[:, 0] *= 1-.075*ss(-1.9, -.6, P[:, 1])*ss(3.2, 1.0, P[:, 1])*ss(8.6, 10.2, P[:, 2])*ss(3.4, 1.8, np.abs(P[:, 0])); P = P*SC+OFF   # mandibola appena più sottile
F, FT, T = Z['F'], Z['FT'], Z['T']; PX = Z['px'][0]; PM = PX[Z['specchio']]
DL = {str(n): Z['E'][i].astype(float)*SC for i, n in enumerate(Z['nomi'])}
K = np.load(BODY, allow_pickle=False); bp, bn = K['base_p'].astype(float), K['base_n'].astype(float)
LR = lambda n, w=1.: [(n+'_L', w), (n+'_R', w)]
MORF = {n+l: [(m+'_'+l[0], w) for m, w in ms] for l in ('Left', 'Right') for n, ms in {
    'mouthSmile': [('mouthSmile', 1)], 'mouthFrown': [('mouthFrown', 1)], 'mouthPress': [('mouthPress', 1)], 'mouthStretch': [('mouthStretch', 1)], 'mouthDimple': [('mouthDimple', 1)], 'mouthUpperUp': [('mouthUpperUp', 1)], 'mouthLowerDown': [('mouthLowerDown', 1)],
    'eyeBlink': [('eyeBlink', 1)], 'eyeSquint': [('eyeSquint', 1)], 'eyeWide': [('eyeWide', 1)], 'eyeLookUp': [('eyeLookUp', 1)], 'eyeLookDown': [('eyeLookDown', 1)], 'eyeLookIn': [('eyeLookIn', 1)], 'eyeLookOut': [('eyeLookOut', 1)],
    'browDown': [('browDown', 1)], 'browOuterUp': [('browOuterUp', 1)], 'cheekSquint': [('cheekSquint', .6), ('cheekRaiser', .5)], 'noseSneer': [('noseSneer', 1)], 'browInnerUp': [('browInnerUp', 1)], 'cheekPuff': [('cheekPuff', 1)]}.items()}
MORF |= {n: [(n, 1)] for n in ('jawOpen', 'jawForward', 'jawLeft', 'jawRight', 'mouthLeft', 'mouthRight', 'mouthFunnel', 'mouthPucker', 'mouthClose', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper')}
MORF |= {      # le forme della bocca per ogni suono
    'viseme_PP': LR('mouthPress', .45)+[('mouthRollLower', .3), ('mouthRollUpper', .3)], 'viseme_FF': LR('mouthUpperUp', .25)+[('mouthRollLower', .75), ('jawOpen', .05)],
    'viseme_TH': LR('mouthLowerDown', .25)+[('jawOpen', .13)], 'viseme_DD': LR('mouthLowerDown', .30)+LR('mouthUpperUp', .15)+[('jawOpen', .10)], 'viseme_kk': LR('mouthLowerDown', .2)+LR('mouthStretch', .1)+[('jawOpen', .14)],
    'viseme_CH': [('mouthFunnel', .6), ('jawOpen', .07)], 'viseme_SS': LR('mouthStretch', .25)+LR('mouthLowerDown', .35)+LR('mouthUpperUp', .2)+[('jawOpen', .03)], 'viseme_nn': LR('mouthLowerDown', .22)+[('jawOpen', .11)],
    'viseme_RR': [('mouthFunnel', .25), ('jawOpen', .11)], 'viseme_aa': LR('mouthLowerDown', .15)+LR('mouthUpperUp', .12)+[('jawOpen', .34)], 'viseme_E': LR('mouthStretch', .25)+LR('mouthLowerDown', .28)+LR('mouthUpperUp', .15)+[('jawOpen', .18)],
    'viseme_I': LR('mouthSmile', .25)+LR('mouthLowerDown', .35)+LR('mouthUpperUp', .15)+LR('mouthStretch', .15)+[('jawOpen', .08)], 'viseme_O': [('jawOpen', .27), ('mouthFunnel', .55), ('mouthPucker', .15)], 'viseme_U': [('jawOpen', .10), ('mouthPucker', .75), ('mouthFunnel', .2)]}
MORF = {k: sum(w*DL[n] for n, w in v) for k, v in MORF.items()}
for l_, sg in (('Left', 1), ('Right', -1)):          # narici che si allargano: il modello non le ha
    q = Z['P']; ala = np.exp(-(((q-[sg*1.75, -.95, 10.75])/[.62, .75, .85])**2).sum(1))*(np.arange(len(q)) < 14034); MORF['noseFlare'+l_] = ala[:, None]*np.array([sg*.36, .07, 0])*SC
def pezzo(f0, f1, v0=0):
    f, t = F[f0:f1], FT[f0:f1]; f = np.vstack([f[:, [0, 1, 2]], f[f[:, 2] != f[:, 3]][:, [0, 2, 3]]]); q = FT[f0:f1]; t = np.vstack([q[:, [0, 1, 2]], q[F[f0:f1][:, 2] != F[f0:f1][:, 3]][:, [0, 2, 3]]]); return f, t
def normali(P, t):
    n = np.cross(P[t[:, 1]]-P[t[:, 0]], P[t[:, 2]]-P[t[:, 0]]); N = np.zeros_like(P); [np.add.at(N, t[:, i], n) for i in range(3)]; return unit_(N)
def oggetto(nome, p, t, uv, n, morf, im):
    """uv per angolo di triangolo"""
    me = bpy.data.meshes.new(nome); me.from_pydata([tuple(q) for q in bl(p)], [], t.tolist()); ul = me.uv_layers.new(); ul.data.foreach_set('uv', uv.reshape(-1).astype('f4')); me.polygons.foreach_set('use_smooth', [True]*len(t))
    me.normals_split_custom_set_from_vertices([tuple(q) for q in bl(n)]); o = bpy.data.objects.new(nome, me); bpy.context.collection.objects.link(o); o.shape_key_add(name='Basis')
    for k, d in morf.items():
        if np.abs(d).max() > 1e-4: s = o.shape_key_add(name=k); s.value = 0; s.data.foreach_set('co', bl(p+d).ravel())
    mt = bpy.data.materials.new(nome); mt.use_nodes = True; nt = mt.node_tree; tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = im; bs = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    nt.links.new(tn.outputs['Color'], bs.inputs['Base Color']); me.materials.append(mt); return o
def immagine(nome, a, alfa=False):
    h, w = a.shape[:2]; im = bpy.data.images.new(nome, w, h, alpha=alfa); b = np.ones((h, w, 4), np.float32); b[..., :a.shape[2]] = a; im.pixels.foreach_set(np.clip(b, 0, 1).ravel()); im.pack(); return im

# ---- pelle: volto, testa, collo, interno di bocca e orbite. Nel collo i triangoli si dividono in quattro e si posano sulla superficie del corpo ----
f, t = pezzo(0, 14034); parte = np.r_[np.zeros(9230), np.ones(1914), np.full(2082, 2), np.full(808, 3)].astype(int); parte = np.r_[parte, parte[F[:14034, 2] != F[:14034, 3]]]
uv = T[t]-np.array([0, 1, 1, 1])[parte][:, None, None]*[1, 0]; uv = uv*np.array([(1, .75), (.5, .25), (.9, .5), (.9, .5)])[parte][:, None]+np.array([(0, .25), (0, 0), (.55, -.25), (.10, -.25)])[parte][:, None]   # faccia in alto, il resto sotto
def dividi(f, uv, parte, dati, k):
    """divide in quattro i triangoli scelti e in due o tre i vicini: nessuna fessura"""
    n = len(dati[0]); lati = {}
    for a in f[k]:
        for e in ((a[0], a[1]), (a[1], a[2]), (a[2], a[0])): lati.setdefault(tuple(sorted(e)), n+len(lati))
    E_ = np.array(list(lati)); dati = [np.vstack([d, (d[E_[:, 0]]+d[E_[:, 1]])/2]) for d in dati]; nf, nu, np_ = [], [], []
    for a, u, p in zip(f, uv, parte):
        m = [lati.get(tuple(sorted((a[i], a[(i+1) % 3])))) for i in range(3)]; mu = [(u[i]+u[(i+1) % 3])/2 for i in range(3)]; c = sum(x is not None for x in m)
        if c == 0: q = [((a[0], u[0]), (a[1], u[1]), (a[2], u[2]))]
        elif c == 3: A, B, C = zip(a, u); D, G, H = zip(m, mu); q = [(A, D, H), (D, B, G), (H, G, C), (D, G, H)]
        else:
            poli = [];
            for i in range(3):
                poli.append((a[i], u[i]))
                if m[i] is not None: poli.append((m[i], mu[i]))
            s = next(i for i, x in enumerate(poli) if x[0] >= n); poli = poli[s:]+poli[:s]; q = [(poli[0], poli[i], poli[i+1]) for i in range(1, len(poli)-1)]
        for g in q: nf.append([x[0] for x in g]); nu.append([x[1] for x in g]); np_.append(p)
    return np.array(nf), np.array(nu), np.array(np_), dati
nomi = list(MORF); dati = [P[:14062], PX[:14062], PM[:14062]]+[MORF[k][:14062] for k in nomi]
y = dati[0][:, 1]; f, uv, parte, dati = dividi(f, uv, parte, dati, (parte < 2) & (y[f].min(1) < 1.540) & (y[f].max(1) > 1.485))
FP, PX, PM = dati[:3]; FM = dict(zip(nomi, dati[3:])); y = FP[:, 1]
corpo_t = K['full_t'][(bp[K['full_t']][..., 1] > 1.36).all(1) & (bp[K['full_t']][..., 1] < 1.60).all(1) & (np.abs(bp[K['full_t']][..., 0]) < .2).all(1)]; CT = BVHTree.FromPolygons(bp.tolist(), corpo_t.tolist())
FN = normali(FP, f); usa = np.zeros(len(FP), bool); usa[f[parte < 2]] = True; w = ss(1.542, 1.518, y)*usa; tolto = KDTree(int(K['base_volto'].sum())); [tolto.insert(bp[i], int(i)) for i in np.where(K['base_volto'])[0]]; tolto.balance()
for i in np.where((w > 0) & (y > 1.47))[0]:
    p = FP[i]; asse = np.array([0, p[1], .020]); d = p-asse; r = np.linalg.norm(d); d /= r; h = CT.ray_cast(Vector(asse+d*.30), Vector(-d))
    if h[0] is None or (p[1] > 1.53 and np.linalg.norm(np.array(h[0])-p) > .035): continue
    a, b, c = corpo_t[h[2]]; q = np.array(h[0]); M_ = np.column_stack([bp[a], bp[b], bp[c]]); l = np.linalg.lstsq(np.vstack([M_, np.ones(3)]), np.r_[q, 1], rcond=None)[0]; n = l @ bn[[a, b, c]]; n /= np.linalg.norm(n)
    sotto = .0003+.0022*ss(.004, .016, tolto.find(q)[2]); FP[i] = p*(1-w[i])+(q-n*sotto)*w[i]; FN[i] = FN[i]*(1-w[i])+n*w[i]
FN2 = normali(FP, f); FN = unit_(np.where((w > .98)[:, None], FN, FN2*(1-w[:, None])+FN*w[:, None])); [d.__imul__((1-w)[:, None]) for d in FM.values()]
k = (y[f].min(1) > 1.485) & True; f, uv, parte = f[k], uv[k], parte[k]
u_, inv = np.unique(f, return_inverse=True); f = inv.reshape(-1, 3); FP, FN, PX, PM = FP[u_], FN[u_], PX[u_], PM[u_]; FM = {k: d[u_] for k, d in FM.items()}

# ---- colore: a ogni pixel della texture un punto 3D, e a questo un punto dell'immagine ----
def cuoci(S, T_, dati, larg=.12, scarta=None):
    """riempie una texture SxS con i dati per vertice; T_: coordinate in pixel per angolo"""
    out = np.zeros((S, S, dati.shape[2]), np.float32); has = np.zeros((S, S), np.int8)
    for q, v in zip(T_, dati):
        lo = np.floor(q.min(0)-2).astype(int).clip(0, S-1); hi = np.ceil(q.max(0)+2).astype(int).clip(0, S-1); M2 = np.column_stack([q[1]-q[0], q[2]-q[0]])
        if abs(np.linalg.det(M2)) < 1e-9 or (hi-lo).max() > 500: continue
        X, Y = np.meshgrid(np.arange(lo[0], hi[0]+1), np.arange(lo[1], hi[1]+1)); e = np.linalg.inv(M2) @ np.stack([X.ravel()+.5-q[0, 0], Y.ravel()+.5-q[0, 1]]); w = np.stack([1-e.sum(0), e[0], e[1]]).T
        inn = (w > -.001).all(1); k = (w > -larg).all(1); yy, xx = Y.ravel()[k], X.ravel()[k]; ok = np.where(inn[k], has[yy, xx] < 2, has[yy, xx] == 0); yy, xx = yy[ok], xx[ok]; out[yy, xx] = w[k][ok] @ v; has[yy, xx] = np.where(inn[k][ok], 2, 1)
    return out, has > 0
def blur(a, r):
    for axx in (0, 1):
        c = np.cumsum(np.pad(a, [(r+1, r) if i == axx else (0, 0) for i in range(a.ndim)], mode='edge'), axis=axx)
        a = (np.take(c, range(2*r+1, c.shape[axx]), axis=axx)-np.take(c, range(0, c.shape[axx]-2*r-1), axis=axx))/(2*r+1)
    return a

S = 2048; D, has = cuoci(S, uv*S, np.concatenate([FP[f], FN[f], PX[f], PM[f], np.repeat(parte[:, None, None], 3, 1)], -1))
iy, ix = np.where(has); D = D[iy, ix]; Q, N, g1, g2, prt = D[:, :3], unit_(D[:, 3:6]), D[:, 6:8], D[:, 8:10], np.round(D[:, 10])
nb = {}
def soft(v, r):
    a = np.zeros((S, S)); a[iy, ix] = v
    if r not in nb: nb[r] = np.maximum(blur(has.astype(float), r), 1e-3)
    return (blur(a, r)/nb[r])[iy, ix]
mix = lambda c, k, w: c+(np.array(k)-c)*np.asarray(w)[:, None]
fo = bpy.data.images.load(FOTO); fw, fh = fo.size; ph = np.empty(fw*fh*4, np.float32); fo.pixels.foreach_get(ph); ph = ph.reshape(fh, fw, 4)[::-1, :, :3].astype(float)
def poly(pts):                                       # distanza con segno dal bordo, positiva dentro
    pts = np.array(pts, float); YY, XX = np.mgrid[0:fh, 0:fw]; dd = np.full((fh, fw), 1e9); ins = np.zeros((fh, fw), bool)
    for a0, b0 in zip(pts, np.roll(pts, -1, 0)):
        e = b0-a0; t = np.clip(((XX-a0[0])*e[0]+(YY-a0[1])*e[1])/(e@e), 0, 1); dd = np.minimum(dd, np.hypot(XX-a0[0]-t*e[0], YY-a0[1]-t*e[1]))
        c = (a0[1] > YY) != (b0[1] > YY); ins ^= c & (XX < (b0[0]-a0[0])*(YY-a0[1])/((b0[1]-a0[1]) or 1e-9)+a0[0])
    return np.where(ins, dd, -dd)
clean = poly([(560, 305), (600, 268), (660, 246), (735, 232), (795, 250), (840, 292), (875, 345), (898, 420), (922, 520), (922, 630), (882, 725), (838, 785), (750, 818), (655, 790), (592, 735), (555, 660), (543, 560), (543, 440), (548, 360)])
apR = [(566, 484), (580, 470), (600, 463), (625, 465), (645, 477), (657, 486), (640, 495), (615, 498), (585, 494)]; apL = [(768, 473), (782, 455), (800, 444), (825, 442), (845, 450), (860, 455), (848, 468), (825, 476), (795, 478)]
aper = np.maximum(poly(apR), poly(apL)); features = np.maximum.reduce([np.exp(-(np.maximum(0, -poly(p))/12)**2) for p in (apR, apL, [(538, 432), (560, 416), (625, 412), (670, 432), (660, 446), (600, 436)], [(748, 428), (770, 402), (840, 380), (896, 414), (840, 404), (770, 428)], [(636, 682), (727, 670), (836, 658), (800, 712), (732, 732), (665, 715)])])
sk = (clean > 0)*(1-features); lp = lambda a, r: blur(blur(a, r), r)
Lum = ph @ np.array([.35, .5, .15]); wl = lp(sk, 45)+1e-4; tone = np.median(ph[(sk > .95)], axis=0)*1.03
light = np.stack([lp(ph[..., c]*sk, 45)/wl for c in range(3)], -1); flat = ph*(1+.92*(tone/np.maximum(light, .05)-1))
ws = lp(sk, 11)+1e-4; near_l = np.stack([lp(flat[..., c]*sk, 11)/ws for c in range(3)], -1); flat = np.clip(flat*(1+.85*np.clip(ws*3, 0, 1)[..., None]*(tone/np.maximum(near_l, .05)-1)), 0, 1)   # attenua ombre e pieghe della foto
YY, XX = np.mgrid[0:fh, 0:fw]; fold = np.zeros((fh, fw))   # pieghe ai lati della bocca: restano appena accennate
for a0, b0, rr in (((654, 584), (630, 614), 12), ((630, 614), (603, 660), 20), ((603, 660), (612, 705), 20), ((808, 592), (854, 642), 18), ((854, 642), (854, 705), 20)):
    a0, b0 = np.array(a0, float), np.array(b0, float); e = b0-a0; t = np.clip(((XX-a0[0])*e[0]+(YY-a0[1])*e[1])/(e@e), 0, 1); fold = np.maximum(fold, np.exp(-((XX-a0[0]-t*e[0])**2+(YY-a0[1]-t*e[1])**2)/(2*rr*rr/1.6)))
fold *= .92*(1-ss(.5, .9, features)); flat = flat*(1-fold[..., None])+tone*(1+(Lum/np.maximum(lp(Lum, 3), .05)-1)*.35)[..., None]*fold[..., None]
def sample(im, xy):
    X, Y = xy[:, 0].clip(0, fw-2), xy[:, 1].clip(0, fh-2); i, j = X.astype(int), Y.astype(int); u, v = X-i, Y-j
    if im.ndim == 3: u, v = u[:, None], v[:, None]
    return im[j, i]*(1-u)*(1-v)+im[j, i+1]*u*(1-v)+im[j+1, i]*(1-u)*v+im[j+1, i+1]*u*v
front = (prt < .5)*ss(1.51, 1.545, Q[:, 1])*ss(.12, .5, N[:, 2])*ss(.02, .045, Q[:, 2]); w1 = ss(2, 60, sample(clean, g1))*front; w2 = ss(2, 60, sample(clean, g2))*front*(1-w1)
grana = rng.normal(0, 1, (S, S)); grana = blur(grana, 1)*2.2-blur(grana, 5)*4; skin = tone*(1+np.clip(grana[iy, ix], -2, 2)[:, None]*.012)*(1-.10*ss(.06, -.02, Q[:, 2])*ss(1.50, 1.54, Q[:, 1]))[:, None]
for pt in ([(538, 432), (560, 416), (625, 412), (670, 432), (660, 446), (600, 436)], [(748, 428), (770, 402), (840, 380), (896, 414), (840, 404), (770, 428)]):   # sopracciglia più scure e piene
    b_ = np.exp(-(np.maximum(0, -poly(pt))/7)**2)[..., None]; r_ = np.clip((flat @ np.array([.35, .5, .15]))/(tone @ np.array([.35, .5, .15])), .04, 1)[..., None]; flat = flat*(1-b_)+b_*tone*r_**.95*np.array([1, .82, .72])**(1-r_)
c1, c2 = sample(flat, g1), sample(flat, g2)
skin = skin*(1-w1-w2)[:, None]+c1*w1[:, None]+c2*w2[:, None]
# palpebre: niente occhio stampato sulla pelle quando sbatte le ciglia
ap = np.maximum(sample(aper, g1), -99); skin = mix(skin, tone*np.array([.72, .62, .60]), soft(ss(-3.5, .5, ap)*(prt < .5), 1))
# riga scura alla radice delle ciglia, solo sopra
cf, ct = pezzo(25304, 26384); cv = np.unique(cf[P[cf].mean(1)[:, 1] > P[21451:24591, 1].mean()]); ck = KDTree(9409); [ck.insert(P[i], i) for i in range(9409)]; ck.balance(); cd = np.array([ck.find(P[i])[2] for i in cv]); rad = cv[cd < .0009]; print('radici delle ciglia', len(rad), 'di', len(cv)); rk = KDTree(max(1, len(rad))); [rk.insert(P[i], int(i)) for i in rad]; rk.balance()
k = np.where((prt < .5) & (np.abs(np.abs(Q[:, 0])-.0315) < .022) & (np.abs(Q[:, 1]-1.654) < .016))[0]; riga = np.zeros(len(Q)); riga[k] = [ss(.0024, .0006, rk.find(q)[2]) for q in Q[k]]; skin = mix(skin, [.075, .045, .04], .85*soft(riga, 1))
# bordo interno delle labbra, bocca, orbite, narici
lab = P[[5708, 5695, 2081, 0, 4275, 6200, 6213, 6346, 6461, 5518, 5957, 5841]].mean(0); dentro = (prt < .5)*(np.hypot(Q[:, 0]/.034, (Q[:, 1]-lab[1])/.013) < 1)*ss(.15, -.25, N[:, 2]); skin = mix(skin, [.46, .17, .18], soft(dentro, 1))
skin = mix(skin, [.20, .055, .06], prt == 2); skin = mix(skin, [.62, .33, .30], prt == 3)
nas = P[P[:, 2].argmax()]; nari = (prt < .5)*(np.abs(Q[:, 0]) < .014)*ss(nas[1]-.020, nas[1]-.014, Q[:, 1])*ss(nas[1]+.006, nas[1]-.002, Q[:, 1])*ss(.0, -.35, N[:, 2]); skin = mix(skin, [.20, .085, .07], soft(nari, 1))
# cuoio capelluto scuro sotto i capelli
HL = lambda x: 1.722-1.9*np.abs(x-.004)**1.55-1.6*np.maximum(0, np.abs(x)-.058)
hl = HL(Q[:, 0]); ORE = P[[1278, 1272]].mean(0); behind = ss(.058, .044, Q[:, 2])*ss(1.60, 1.625, Q[:, 1])*ss(.105, .03, Q[:, 2]); ear = np.abs(Q[:, 0]) > .079
scalp = np.maximum(ss(-.004, .004, Q[:, 1]-hl), behind*(~ear)*ss(.035, .01, Q[:, 2])); scalp *= Q[:, 1] > 1.5; scalp *= 1-ss(.076, .080, np.abs(Q[:, 0]))*ss(1.692, 1.686, Q[:, 1])*(Q[:, 2] > -.02); scalp *= prt < 1.5; skin = mix(skin, [.02, .016, .017], soft(scalp, 5))
tex = np.empty((S, S, 3)); tex[:] = tone; tex[iy, ix] = skin; pelle = immagine('volto_pelle', tex); face = oggetto('Human', FP, f, uv, FN, FM, pelle)

# ---- pelle del corpo, sul suo atlante: stesso tono, con le variazioni del disegno originale dal petto in giù ----
CORPO = (K['full_uv']*ATL.size[0]); SB = ATL.size[0]; px = np.empty(SB*SB*4, np.float32); ATL.pixels.foreach_get(px); px = px.reshape(SB, SB, 4); D, hb = cuoci(SB, CORPO, bp[K['full_t']], .15)
jy, jx = np.where(hb); QB = D[jy, jx]; lum = px[..., :3] @ np.array([.4, .45, .15]); mk = np.maximum(blur(hb.astype(float), 2), 1e-3); mk45 = np.maximum(blur(hb.astype(float), 45), 1e-3)
lb = np.clip((blur(lum*hb, 2)/mk)/np.maximum(blur(lum*hb, 45)/mk45, .05), .6, 1.25)[jy, jx]; sotto = ss(1.445, 1.39, QB[:, 1]); warm = np.array([1, .93, .90])
sb = tone*(1+(lb-1)[:, None]*.75*sotto[:, None])*np.where((lb < 1)[:, None], warm**((1-lb)[:, None]*3*sotto[:, None]), 1)*(1-.05*sotto)[:, None]
sotto_abito = (np.abs(QB[:, 0]) < .24)*ss(1.33, 1.30, QB[:, 1])*ss(.70, .76, QB[:, 1]); sb = mix(sb, tone*.95, sotto_abito)      # sotto l'abito tinta unita, senza dettagli anatomici
tb = np.empty((SB, SB, 3)); tb[:] = tone*.95; tb[jy, jx] = sb; im = immagine('corpo_pelle', tb); im.filepath_raw = OUT.replace('.glb', '_corpo.png'); im.file_format = 'PNG'; im.save()

# ---- occhi: i bulbi di prima, portati su centro e raggio della testa nuova ----
def sfera(p): A = np.c_[2*p, np.ones(len(p))]; s = np.linalg.lstsq(A, (p**2).sum(1), rcond=None)[0]; return s[:3], math.sqrt(s[3]+s[:3] @ s[:3])
pe = co(eyes); me = eyes.data; ks = [(k, gl((lambda a: (k.data.foreach_get('co', a), a)[1])(np.empty(len(pe)*3)).reshape(-1, 3))) for k in (me.shape_keys.key_blocks if me.shape_keys else [])]; pn = pe.copy(); kn = [q.copy() for _, q in ks]
for sg, a, b in ((1, 21451, 22221), (-1, 23021, 23791)):
    m = pe[:, 0]*sg > 0; q = P[a:b]; c1_, r1 = sfera(q[q[:, 2] < np.quantile(q[:, 2], .72)]); q = pe[m]; c0_, r0 = sfera(q[q[:, 2] < np.quantile(q[:, 2], .45)]); s = r1/r0; print('occhio', c0_.round(4), round(r0, 4), '->', c1_.round(4), round(r1, 4), 'davanti', q[:, 2].max().round(4), P[a+770 if sg > 0 else b:][:0].shape, (P[21451:23021, 2].max()).round(4))
    pn[m] = c1_+(pe[m]-c0_)*s
    for q in kn: q[m] = c1_+(q[m]-c0_)*s
me.vertices.foreach_set('co', bl(pn).ravel()); [k.data.foreach_set('co', bl(q).ravel()) for (k, _), q in zip(ks, kn)]; me.update()

# ---- ciglia, denti, gengive e lingua ----
def parti(nome, tratti, im, tieni=lambda q: True):
    fs, ts = zip(*[pezzo(*x) for x in tratti]); f_, t_ = np.vstack(fs), np.vstack(ts); k = np.broadcast_to(tieni(P[f_].mean(1)), len(f_)); f_, t_ = f_[k], t_[k]; u, inv = np.unique(f_, return_inverse=True); n = normali(P, f_); uv_ = T[t_]; uv_ = uv_-np.floor(uv_.mean((0, 1)))
    return oggetto(nome, P[u], inv.reshape(-1, 3), uv_, n[u], {k: d[u] for k, d in MORF.items()}, im)
cg = np.zeros((256, 1024, 4)); XX_, YY_ = np.meshgrid(np.arange(1024), np.arange(256)); cg[..., :3] = .012
for i in range(150):                                 # peli curvi, più fitti alla radice
    x0 = (i+rng.uniform(0, 1))*1024/150; L = rng.uniform(.62, .98); cv = rng.normal(0, 14); h = np.arange(256)/255/L; xc = x0+cv*h**2; sp = np.where(h < 1, 3.0*np.maximum(1-h, 0)**.7+.5, 0)
    cg[..., 3] = np.maximum(cg[..., 3], np.clip(sp[:, None]-np.abs(XX_-xc[:, None])+.5, 0, 1)*(sp[:, None] > 0))
lashes = parti('Human.mindfront_eyelashes_02', [(25304, 26384)], immagine('ciglia', cg, True), lambda q: q[:, 1] > pn[:, 1].mean()+.0005)      # sotto, solo quelle dell'immagine
dv = np.linspace(0, 1, 32)[:, None, None]; teeth = parti('Human.teeth_base', [(17006, 21496)], immagine('denti', np.tile(np.array([.93, .90, .84]), (32, 32, 1)))); tongue = parti('Human.tongue01', [(14034, 17006)], immagine('gengive', np.tile(np.array([.66, .38, .37]), (32, 32, 1))))
# la lingua del modello è un pezzo solo con le gengive e non può uscire: questa sta nascosta dentro di lei finché non serve
JW = Z['E'][NM.index('jawOpen')][16728]; us, an = np.linspace(0, 1, 26), np.arange(20)/20*2*math.pi; fuori, dentro_ = [], []
for u in us:
    c = np.array([0, np.interp(u, [0, .42, .60, .78, 1], [-3.9, -4.12, -4.28, -4.75, -5.75]), np.interp(u, [0, .42, .60, .78, 1], [7.6, 10.4, 11.6, 12.75, 13.35])]); tn_ = np.array([0, *np.array([np.interp(u, [0, .5, .7, 1], [-.05, -.12, -.40, -.86]), 1.0])]); tn_ /= np.linalg.norm(tn_); up = np.array([0, tn_[2], -tn_[1]])
    pt = math.sqrt(max(0, 1-max(0, (u-.72)/.28)**2.4)); hw, ht = (1.62-.22*u)*pt, (.46-.16*u)*(.25+.75*pt)*(pt > 0)
    for a in an: s_, k_ = math.cos(a), math.sin(a); fuori.append(c+np.array([hw*np.sign(s_)*abs(s_)**.8, 0, 0])+up*(ht*k_-(.16*math.exp(-(s_*hw/.28)**2)*(k_ > .2)*pt)))
    dentro_ += [np.array([.5*math.cos(a), -3.75+.12*math.sin(a), 5.8+1.4*u]) for a in an]
fuori, dentro_ = np.array(fuori)-.35*JW, np.array(dentro_); n_ = len(an); tl = np.array([t for i in range(len(us)-1) for j in range(n_) for a, b, c_, d in [(i*n_+j, i*n_+(j+1) % n_, (i+1)*n_+(j+1) % n_, (i+1)*n_+j)] for t in ((a, c_, b), (a, d, c_))]); uu = np.repeat(us, n_)
fuori, dentro_ = fuori*SC+OFF, dentro_*SC+OFF; pun = ss(.5, 1, uu)[:, None]; tuv = np.stack([np.tile(np.arange(n_)/n_, len(us)), uu], 1); grana = np.clip(rng.normal(0, 1, (128, 128)), -2, 2)[..., None]*.035
lingua = oggetto('Human.tongue02', dentro_, tl, tuv[tl], normali(fuori, tl), {'tongueOut': fuori-dentro_, 'tongueUp': pun*np.array([0, 1.7, .5])*SC, 'tongueLeft': pun*np.array([1.5, .25, -.2])*SC, 'tongueRight': pun*np.array([-1.5, .25, -.2])*SC, 'jawOpen': np.tile(JW*SC, (len(uu), 1)), **{k: np.tile(Z['E'][NM.index(k)][16728]*SC, (len(uu), 1)) for k in ('jawForward', 'jawLeft', 'jawRight')}}, immagine('lingua', np.clip(np.array([.70, .42, .41])*(1+grana), 0, 1)))
for o in list(bpy.data.objects):                     # del modello di partenza restano solo i bulbi
    if o.type == 'MESH' and o not in (face, eyes, lashes, teeth, tongue, lingua): bpy.data.objects.remove(o)
face.name = 'Human'; lashes.name = 'Human.mindfront_eyelashes_02'; teeth.name = 'Human.teeth_base'; tongue.name = 'Human.tongue01'; O = {}
P = FP; TF = f

# ---- capelli lunghi: guide che scendono dalla riga lungo il cranio e poi cadono, appoggiandosi alle spalle ----
face.data.calc_loop_triangles(); tree = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(t.vertices) for t in face.data.loop_triangles])
btree = BVHTree.FromPolygons([tuple(map(float, a)) for a in np.vstack([K['skin_p'], K['dress_p'], K['skirt_p']])], [tuple(map(int, t)) for t in np.vstack([K['skin_t'], K['dress_t']+len(K['skin_p']), K['skirt_t']+len(K['skin_p'])+len(K['dress_p'])])])
def rest(p, gap):                                    # spinge fuori dal busto
    for _ in range(2):
        h = btree.find_nearest(Vector(p), .12)
        if h[0] is None: return p
        n = np.array(h[1]); s0 = np.dot(p-np.array(h[0]), n)
        if s0 < gap: p = p+n*(gap-s0)
    return p
CEN = np.array([0, 1.655, .012])
def skull(dirv):
    h = tree.ray_cast(Vector(CEN+dirv*.3), Vector(-dirv)); return np.linalg.norm(np.array(h[0])-CEN) if h[0] else .1
unit = lambda v: v/np.linalg.norm(v)
vol = lambda u, attacco=False: .015*(ss(.0, .40, u) if attacco else 1)*(1-.45*u)          # i capelli si alzano dalla riga e dall'attaccatura
def dietro(side, a, u, y1, p):                       # ciocche dietro: coprono la nuca, dall'orecchio al centro, e scendono sulla schiena
    b = a if side > 0 else max(0, (a-.46)/.54); w = ss(1.53, 1.43, y1)
    return np.array([side*(.086*(1-b)**.8+.004)*(1+.10*w), y1, -.018-.060*b**.7-(.060-.045*b)*w+.040*b*ss(1.38, 1.22, y1)])
def guide(side, a, lift, tip, n=26, root=None):
    """side -1 destra di lei (davanti alla spalla), +1 sinistra (dietro l'orecchio). a: 0 davanti .. 1 dietro"""
    part = np.array([.010, 1.735+.010*math.sin(a*3), .098-.165*a]); d0 = unit((part if root is None else root)-CEN)
    az = side*math.radians((52+a*128) if side < 0 else (100+a*80)); d1 = unit(np.array([math.sin(az), -.10, math.cos(az)])); pts = []
    for u in np.linspace(0, 1, 11):
        fw_ = (.62 if side < 0 else .50)*(1-a)**1.5; q = unit(d0*(1-u)+d1*u+np.array([side*.45*u*(1-u), .20*u*(1-u), fw_*u*(1-u)*1.6]))
        r = skull(q); pts.append(CEN+q*(min(r, .088 if abs(q[0]) > .8 else .15)+vol(u, root is not None)+lift*(.25+.75*math.sin(min(1, u*1.5)*math.pi/2))))
    p = pts[-1].copy(); L = p[1]-tip; m_ = n-11
    front = side < 0 and a < .46
    for i in range(1, m_+1):
        u = i/m_; y1 = pts[10][1]-L*u; tgt = np.array([-.062-.052*(a/.46)-.012*u, y1, .075+.055*u-.11*a]) if front else dietro(side, a, u, y1, p)
        k = .16 if front else .20; p = np.array([p[0]+(tgt[0]-p[0])*k, y1, p[2]+(tgt[2]-p[2])*k]); p = rest(p, .011+lift*.8); p[1] = min(p[1], pts[-1][1]-.002) if u < .98 else p[1]; pts.append(p.copy())
    pts = np.array(pts)
    for _ in range(3): pts[1:-1] = (pts[:-2]+2*pts[1:-1]+pts[2:])/4
    for i in range(12):                              # la lisciatura accorcia: riporta i punti fuori dal cranio
        d = pts[i]-CEN; r = np.linalg.norm(d); q = d/r
        if d[1] > -.03: pts[i] = CEN+q*max(r, min(skull(q), .088 if abs(q[0]) > .8 else .15)+vol(min(1, i/10), root is not None)+max(.0022, lift*(.35+.65*min(1, i/4))))
    for i in range(14):                              # sagoma tonda in alto: niente spigoli ai lati della testa
        d = pts[i]-CEN; q = d/np.linalg.norm(d)
        if d[1] > 0: r = 1/math.sqrt((q[0]/.106)**2+(q[1]/.139)**2+(q[2]/.165)**2); pts[i] = CEN+q*max(min(np.linalg.norm(d), r+lift*.5), min(skull(q), .15)+.002)
    return pts
V, UV, FC, NR = [], [], [], []
def ribbon(path, w, u0, u1, twist=0):
    n = len(path); tan = np.gradient(path, axis=0); b0 = len(V)
    for i, p in enumerate(path):
        out = p-CEN; out[1] *= .35 if p[1] < CEN[1] else 1; out = unit(out); s = unit(np.cross(unit(tan[i]), out)); s = unit(s+out*twist)
        k = w*min(1, .35+i*.33)*(.75+.25*math.sin(math.pi*min(1, i/(n-1)*1.4)))*(1-.45*max(0, i/(n-1)-.8)/.2)
        for e, uu in ((-1, u0), (1, u1)): V.append(p+s*e*k/2); UV.append((uu, 1-i/(n-1))); NR.append(unit(out+s*e*.35))
        if i: j = b0+2*i; FC.append((j-2, j-1, j+1, j))
for side in (-1, 1):
    for layer, (cnt, lift, w) in enumerate(((54, .004, .026), (60, .008, .018), (54, .012, .011), (18, .016, .003))):
        for i in range(cnt):
            a = min(1, max(0, (i+rng.uniform(-.4, .4))/(cnt-1)))**(1.5 if side < 0 else 1); tip = 1.13+rng.uniform(-.02, .02)+(0 if layer < 3 else rng.uniform(-.01, .05))
            g = guide(side, a, lift*rng.uniform(.9, 1.1), tip); c = rng.integers(0, 8)
            ribbon(g, w*rng.uniform(.85, 1.15), c/8+.004, (c+1)/8-.004, rng.uniform(-.12, .12))
for side in (-1, 1):                                 # prima fila: nasce dall'attaccatura e va indietro
    for layer, (cnt, lift, w, up) in enumerate(((44, .003, .014, 0), (60, .006, .008, .002), (50, .009, .004, .004), (34, .004, .015, .009), (30, .005, .016, .017), (26, .006, .017, .025))):
        for i in range(cnt):
            t = min(1, max(0, (i+rng.uniform(-.4, .4))/(cnt-1))); hx = side*(.074*t)+.006*(1-t); hy = float(HL(hx))+rng.uniform(-.003, .004)+up
            h = tree.ray_cast(Vector((hx, hy, .3)), Vector((0, 0, -1)))
            if h[0] is None: continue
            c = rng.integers(0, 8); ribbon(guide(side, .02+.20*t+rng.uniform(0, .05), lift, 1.14+rng.uniform(-.03, .03), root=np.array(h[0])), w*(1-.65*float(ss(.65, 1, t)))*rng.uniform(.85, 1.15), c/8+.004, (c+1)/8-.004, rng.uniform(-.1, .1))
me = bpy.data.meshes.new('hair'); me.from_pydata([tuple(p) for p in bl(np.array(V))], [], FC); ul = me.uv_layers.new()
for l in me.loops: ul.data[l.index].uv = UV[l.vertex_index]
me.polygons.foreach_set('use_smooth', [True]*len(me.polygons)); me.normals_split_custom_set_from_vertices([tuple(p) for p in bl(np.array(NR))])
hair = bpy.data.objects.new('Human.hair', me); bpy.context.collection.objects.link(hair)
W, H = 1024, 512; tex = np.zeros((H, W, 4), np.float32); vv = np.linspace(0, 1, H)[:, None]
for c in range(8):
    n = W//8; shade = np.zeros(n); cut = np.zeros(n)
    for f, am in ((9, .10), (30, .14), (n, .16)): shade += am*np.interp(np.linspace(0, 1, n), np.linspace(0, 1, f), rng.uniform(-1, 1, f))
    cut = .004+.030*np.interp(np.linspace(0, 1, n), np.linspace(0, 1, 26), rng.uniform(0, 1, 26))**1.5
    ed = np.minimum(np.arange(n), n-1-np.arange(n))/n; edge = ss(0, .10, ed)*.9+np.interp(np.arange(n), np.linspace(0, n, 40), rng.uniform(0, .5, 40))
    rad = 1-.045*np.interp(np.linspace(0, 1, n), np.linspace(0, 1, 30), rng.uniform(0, 1, 30))**1.4; al = ss(0, .02, vv-cut)*((vv < rad) & (edge+.35*(vv > .85) > .42)); v = (.74+shade)*(.80+.20*ss(0, .5, vv))*(1-.25*ss(.9, 1, vv)); s = slice(c*n, (c+1)*n)
    v = v**2*.075; tex[:, s, 0] = v*1.0; tex[:, s, 1] = v*.86; tex[:, s, 2] = v*.84; tex[:, s, 3] = al
hi = bpy.data.images.new('capelli', W, H, alpha=True); hi.pixels.foreach_set(np.clip(tex, 0, 1).ravel()); hi.pack()
mt = bpy.data.materials.new('hair'); mt.use_nodes = True; nt = mt.node_tree; tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = hi; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
nt.links.new(tn.outputs['Color'], bs.inputs['Base Color']); nt.links.new(tn.outputs['Alpha'], bs.inputs['Alpha']); me.materials.append(mt)

# ---- ombre morbide ----
from ombre import salva
def dati_(o):
    m = o.data; m.calc_loop_triangles(); n = np.empty(len(m.vertices)*3); m.vertices.foreach_get('normal', n); return co(o), gl(n.reshape(-1, 3)), np.array([t.vertices for t in m.loop_triangles])
hp_, hn_, ht_ = dati_(hair); hn_ = np.array(NR); fp_, fn_, ft_ = FP, FN, TF
salva(OUT.replace('.glb', '_ombre.bin'), {k: (K[k+'_p'].astype(float), K[k+'_n'].astype(float), K[k+'_t'].astype(int)) for k in ('skin', 'dress', 'skirt', 'shoes')}, (fp_, fn_, ft_), (hp_, hn_, ht_))
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type == 'MESH':
        w = o.matrix_world.copy(); o.parent = None; o.matrix_world = w; [o.modifiers.remove(m) for m in list(o.modifiers)]; o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animations=False, export_skins=False, export_morph_normal=False, export_yup=True)
print('OK', len(FC)*2, 'triangoli di capelli')
