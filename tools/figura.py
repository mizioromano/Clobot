"""Figura slanciata: restringe spalle, busto, collo e arti e allunga le gambe. Vale per corpo, abito, volto e ossa insieme,
così tutto resta combaciante. Coordinate con y in alto e z in avanti, in metri."""
import numpy as np
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((np.asarray(x, float)-a)/(b-a), 0, 1))
LEG = 1.075                                             # allungamento delle gambe, verso il basso
LX = .015                                               # le gambe si avvicinano
SPAL = .029, -.006                                      # le spalle rientrano e restano alte, quasi orizzontali come una clavicola
TRAP = [.05, .07, .09, .11, .13, .155], [0, .011, .021, .018, .008, 0]     # trapezio più basso fra collo e spalla: niente linea a tetto
RAD = dict(Arm=.80, ForeArm=.85, UpLeg=.85, Leg=.87)    # spessore degli arti
MANO = .93
ylow = lambda y: np.where(y > .95, y, np.where(y < .10, y-(.95-.10)*(LEG-1), .95-(.95-y)*LEG))

def busto(p):
    """collo, busto e bacino"""
    x, y, z = p.T; q = p.copy()
    s = np.interp(y, [.70, .95, 1.075, 1.20, 1.30, 1.40, 1.46, 1.50, 1.535], [.87, .87, .85, .86, .86, .84, .88, .90, 1])
    d = np.interp(y, [.70, .95, 1.075, 1.20, 1.28, 1.44, 1.50, 1.535], [.90, .90, .89, .95, 1, 1, .93, 1])
    d = np.where(z < 0, d*(1-.13*ss(1.09, 1.0, y)*ss(.72, .86, y)), d)          # profilo dietro più morbido
    q[:, 0] = x*s; q[:, 2] = .01+(z-.01)*d; q[:, 1] = ylow(y)-SPAL[1]*ss(.09, .17, np.abs(x))*ss(1.25, 1.38, y)-np.interp(np.abs(x), *TRAP)*ss(1.36, 1.44, y)
    return q

def slancia(p, w, bones, J):
    """p: punti, w: pesi sulle ossa, J: posizioni delle ossa prima della modifica"""
    bi = {n: i for i, n in enumerate(bones)}; out = busto(p); base = out.copy()
    for s, sg in (('Left', 1), ('Right', -1)):
        jo = {k: np.array(J[s+k]) for k in ('Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot')}
        def radiale(a, b, k, gruppo):
            d = (b-a)/np.linalg.norm(b-a); v = p-a; r = v-np.outer(v @ d, d); return r*(k-1)
        ma = np.array([-SPAL[0]*sg, -SPAL[1], 0])
        polso = lambda q: (q-jo['Hand'])*(MANO-1)
        arti = [(s+'Arm', p+ma+radiale(jo['Arm'], jo['ForeArm'], RAD['Arm'], 0)), (s+'ForeArm', p+ma+radiale(jo['ForeArm'], jo['Hand'], RAD['ForeArm'], 0))]
        arti += [(n, p+ma+polso(p)) for n in bones if n.startswith(s+'Hand')]
        gx = -LX*np.clip(p[:, 0]*sg/.03, -1, 1)*sg
        def gamba(q): q = q.copy(); q[:, 0] += gx; q[:, 1] = ylow(p[:, 1]); return q
        sottile = ss(.10, .20, p[:, 1])[:, None]        # alla caviglia ritrova la misura della scarpa
        arti += [(s+'UpLeg', gamba(p+radiale(jo['UpLeg'], jo['Leg'], RAD['UpLeg'], 0)*[1, 0, 1])), (s+'Leg', gamba(p+radiale(jo['Leg'], jo['Foot'], RAD['Leg'], 0)*[1, 0, 1]*sottile)), (s+'Foot', gamba(p)), (s+'ToeBase', gamba(p))]
        for n, q in arti:
            if n in bi: out += (q-base)*w[:, bi[n]][:, None]
    return out

def ossa(J, bones):
    """stesse ossa, nelle nuove posizioni"""
    N = {}
    for n, a in J.items():
        w = np.zeros((1, len(bones)))
        if n in bones and any(k in n for k in ('Arm', 'Hand', 'Leg', 'Foot', 'Toe')): w[0, list(bones).index(n)] = 1
        N[n] = slancia(np.array([a], float), w, bones, J)[0].tolist()
    return N
