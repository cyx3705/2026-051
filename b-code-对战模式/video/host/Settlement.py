"""Shot-local border arbitration. Geometry in EPSG:3857."""
import hashlib
import json
import math
import os
import sys

# Limit BLAS thread pools before importing NumPy/SciPy to avoid virtual memory commit failure on Windows hosts.
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
os.environ.setdefault('OMP_NUM_THREADS', '1')
from itertools import chain
from pathlib import Path
from urllib.request import urlopen
from urllib.error import HTTPError

import numpy as np
import shapely as sh
from shapely.geometry import Polygon, Point, LineString
from shapely.ops import split, nearest_points

CORE_ROOT = Path(os.environ.get('NOMOS_CORE_DIR') or Path(__file__).resolve().parents[4] / '2026-052-NomosCore')
sys.path.insert(0, str(CORE_ROOT / 'b-code-图引擎' / 'scripts'))
sys.path.insert(0, str(CORE_ROOT / 'b-算子库' / '06-拓扑算子'))
from point_projection import project_point_units
from settlement_points import PointFields, PointLedger

from nomos_fields import FieldPath, cache
from river_segments import river_segments
R = 6378137.0


def polygons(g):
    if g.geom_type == 'Polygon':
        return [] if g.is_empty else [g]
    return [p for part in getattr(g, 'geoms', []) for p in polygons(part)]


def clean(g):
    return multipart(polygons(sh.make_valid(g)))


def multipart(parts):
    parts = list(parts)
    return parts[0] if len(parts)==1 else sh.multipolygons(parts) if parts else Polygon()


def artwork_geometry(coords):
    return multipart(Polygon(p[0],p[1:]) for p in coords if p)


def project_ledger(ledger, assignments, countries, fragments=None):
    def parts(key):
        if key in ledger.shapes:
            return ledger.shapes[key]
        return ledger.fields.parts(key, CORE_ROOT)
    return project_point_units(ledger.fields.children, ledger.owners, assignments,
                               parts, countries, fragments)


def display_rings(g):
    # Only the animated overlay is simplified. Pricing and the ratified borders use g.
    polys = polygons(g)
    if len(polys) > 150:
        major = [p for p in polys if p.area >= 1e8]
        if not major:
            major = sorted(polys, key=lambda p: p.area, reverse=True)[:120]
        elif len(major) > 120:
            major = sorted(major, key=lambda p: p.area, reverse=True)[:120]
        return [list(r.coords) for p in major for sp in polygons(p.simplify(250, preserve_topology=False))
                for r in [sp.exterior, *sp.interiors] if len(r.coords) >= 4]
    return [list(r.coords) for p in polygons(g.simplify(45, preserve_topology=True))
            for r in [p.exterior, *p.interiors]]


def display_lines(g):
    if g.geom_type == 'LineString':
        return [list(g.simplify(20).coords)] if g.length > 1 else []
    return [line for part in getattr(g, 'geoms', []) for line in display_lines(part)]


def project(x, y):
    return R*np.radians(x), R*np.arcsinh(np.tan(np.radians(np.clip(y, -85.05113, 85.05113))))


def bend_offsets(path, normals, arc, controls, clearance, rng, sample_cost):
    from scipy.special import logsumexp
    """Choose broad, smooth bends jointly. Each transition is priced along its entire arc."""
    spacing = np.mean(np.diff(arc[controls]))
    offsets = spacing*.30*np.linspace(-1,1,7)
    # Each control has a preferred direction and excursion. Strong evidence can override either.
    targets = rng.uniform(.25,1,len(controls))*rng.choice([-1,1],len(controls))
    transitions = []
    totals = np.full(len(offsets),np.inf)
    middle = len(offsets)//2
    totals[middle] = 0
    blends = []
    # T is relative to the typical cost of one broad bend, independent of projection units.
    segment_cost = np.sum(np.diff(arc)*sample_cost((path[1:]+path[:-1])*.5))/(len(controls)-1)
    temperature = max(1e-12,.025*segment_cost)
    for segment,(left,right) in enumerate(zip(controls[:-1],controls[1:])):
        idx = slice(left,right+1)
        phase = (arc[idx]-arc[left])/(arc[right]-arc[left])
        mix = .5-.5*np.cos(np.pi*phase)
        blends.append(mix)
        lateral = offsets[:,None,None]*(1-mix)+offsets[None,:,None]*mix
        lateral = np.clip(lateral,-clearance[idx],clearance[idx])
        curves = path[idx]+lateral[...,None]*normals[idx]
        lengths = np.linalg.norm(np.diff(curves,axis=-2),axis=-1)
        cost = np.sum(lengths*sample_cost((curves[:,:,1:]+curves[:,:,:-1])*.5),axis=-1)
        reference = cost[middle,middle]
        preference = .38*reference*(offsets/offsets[-1]-targets[segment+1])**2
        scores = totals[:,None]+cost+preference
        transitions.append(scores)
        totals = -temperature*logsumexp(-scores/temperature,axis=0)
    state = middle
    result = np.zeros(len(path))
    for i in reversed(range(len(transitions))):
        scores = transitions[i][:,state]
        weights = np.exp(-(scores-scores.min())/temperature)
        previous = rng.choice(len(offsets),p=weights/weights.sum())
        left,right = controls[i:i+2]
        result[left:right+1] = offsets[previous]*(1-blends[i])+offsets[state]*blends[i]
        state = previous
    return np.clip(result,-clearance,clearance)


def refined_cuts(poly, grid_line, field):
    from scipy.ndimage import gaussian_filter1d
    """Yield field-budgeted multi-scale cuts before falling back to the original grid path."""
    length = grid_line.length
    projection = math.cosh(grid_line.centroid.y/R)
    intervals = int(np.clip(math.ceil(length/(60*projection)),64,1536))
    arc = np.linspace(0,length,intervals+1)
    step = length/intervals
    original = sh.get_coordinates(sh.line_interpolate_point(grid_line,arc))
    original[[0,-1]] = [grid_line.coords[0],grid_line.coords[-1]]
    seed = hashlib.blake2b(original[[0,-1]].astype('<f8').tobytes(),digest_size=8).digest()
    rng = np.random.default_rng(int.from_bytes(seed,'little'))
    def sample_cost(points):
        return field(points[...,::-1])
    def energy(points):
        midpoints = (points[1:]+points[:-1])*.5
        return np.dot(np.linalg.norm(np.diff(points,axis=0),axis=1),sample_cost(midpoints))

    # Smooth grid corners before choosing broad bends. Fade the smoothing at both anchors.
    sigma = min(intervals/32,max(1.,400*projection/step))
    smooth = gaussian_filter1d(original,sigma,axis=0,mode='nearest')
    taper = np.minimum(1,np.minimum(arc,length-arc)/(3*sigma*step))
    path = original+(smooth-original)*taper[:,None]
    tangent = gaussian_filter1d(np.gradient(path,axis=0),sigma,axis=0,mode='nearest')
    normals = np.column_stack((-tangent[:,1],tangent[:,0]))
    normals /= np.maximum(np.linalg.norm(normals,axis=1),1e-12)[:,None]
    clearance = .8*sh.distance(sh.points(path),poly.boundary)
    clearance[[0,-1]] = 0
    n = int(np.clip(round(length/(5200*projection)),4,32))
    control_fraction = (np.arange(1,n)+rng.uniform(-.22,.22,n-1))/n
    controls = np.r_[0,np.rint(control_fraction*intervals).astype(int),intervals]
    broad = bend_offsets(path,normals,arc,controls,clearance,rng,sample_cost)

    # Coherent fine noise with a slowly varying amplitude leaves some stretches quiet.
    spacing = length/n
    strength = np.interp(arc,arc[controls],rng.beta(.7,.9,len(controls)))**2
    noise = np.zeros(len(path))
    for octave in range(5):
        wavelength = spacing*.32/2**octave
        if wavelength < 4*step:
            break
        knots = np.linspace(0,length,1+math.ceil(length/wavelength))
        phase = arc/length*(len(knots)-1)
        index = np.minimum(phase.astype(int),len(knots)-2)
        mix = .5-.5*np.cos(np.pi*(phase-index))
        values = rng.uniform(-1,1,len(knots))
        noise += .60**octave*((1-mix)*values[index]+mix*values[index+1])
    fine = spacing*.063*(.035+strength)*noise*taper
    budget = 1.12*energy(original)
    for broad_scale in (1.,.5,.2,0.):
        macro = path+(broad_scale*broad)[:,None]*normals
        macro_cost = energy(macro)
        for detail_scale in (1.,.4,0.):
            offset = np.clip(broad_scale*broad+detail_scale*fine,-clearance,clearance)
            candidate = path+offset[:,None]*normals
            if energy(candidate) <= min(budget,1.035*macro_cost):
                yield LineString(candidate)


def cut_county(geom, cut, evidence):
    from scipy.interpolate import RegularGridInterpolator
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    a, b, marker = (Point(cut[k]) for k in ('start','end','inside'))
    parts = [p for p in polygons(geom) if p.contains(marker)]
    if len(parts) != 1:
        raise ValueError('归属点须在目标县内部')
    poly = parts[0]
    edge = poly.exterior
    # A UI or grid-estimated click may be slightly off the exterior. Snap within 6% of the county span.
    x0,y0,x1,y1 = poly.bounds
    span = max(x1-x0,y1-y0)
    max_dist = max(edge.distance(a), edge.distance(b))
    if max_dist > span*.06:
        raise ValueError(f'两个端点须靠近同一县的外缘（当前偏差 {max_dist/span*100:.1f}% > 6%）')
    a,b = sorted((nearest_points(edge,p)[0] for p in (a,b)),key=lambda p:p.coords[0])
    if a.distance(b) < 1:
        raise ValueError('需要两个不同的端点')
    coverage = poly.buffer(1e-7)
    sh.prepare(coverage)
    size = 96
    fx,fy = np.linspace(x0,x1,2*size-1),np.linspace(y0,y1,2*size-1)
    evidence_grid = evidence(poly.bounds,*np.meshgrid(fx,fy))
    field = RegularGridInterpolator((fy,fx),evidence_grid,bounds_error=False,fill_value=np.inf)
    xs,ys = fx[::2],fy[::2]
    x,y = np.meshgrid(xs,ys)
    cost = evidence_grid[::2,::2]
    mask = sh.contains_xy(poly,x,y)
    ids = np.arange(size*size).reshape(x.shape)
    src,dst,weights = [],[],[]
    xf, yf = x.flat, y.flat
    for dy,dx in ((0,1),(1,0),(1,1),(1,-1)):
        u = ids[:size-dy, max(0,-dx):min(size,size-dx)]
        v = u+size*dy+dx
        valid = mask.flat[u] & mask.flat[v]
        u,v = u[valid],v[valid]
        if not len(u):
            continue
        segs = sh.linestrings(np.stack((
            np.column_stack((xf[u],yf[u])),
            np.column_stack((xf[v],yf[v]))
        ),axis=1))
        in_poly = sh.covers(coverage, segs)
        u,v = u[in_poly],v[in_poly]
        if not len(u):
            continue
        step = math.hypot(dx*(xs[1]-xs[0]),dy*(ys[1]-ys[0]))
        src.extend(u); dst.extend(v); weights.extend(step*(cost.flat[u]+cost.flat[v])/2)
    def near(p):
        d2 = np.where(mask,(x-p.x)**2+(y-p.y)**2,np.inf).ravel()
        order = np.argsort(d2, kind='stable')
        px, py = p.coords[0]
        for idx in order[:64]:
            if not np.isfinite(d2[idx]):
                break
            if coverage.covers(LineString([(px, py), (float(xf[idx]), float(yf[idx]))])):
                return int(idx)
        return int(order[0])
    start,end = near(a),near(b)
    graph = coo_matrix((weights,(src,dst)),shape=(size**2,size**2)).tocsr()
    dist,parents = dijkstra(graph,directed=False,indices=start,return_predecessors=True)
    if not np.isfinite(dist[end]):
        raise ValueError('可能场无法连接县内两个端点')
    path = [end]
    while path[-1] != start:
        path.append(int(parents[path[-1]]))
    pts = [a.coords[0], *[(x.flat[i],y.flat[i]) for i in reversed(path)], b.coords[0]]
    grid_line = LineString(pts)
    ext_scales = (.01, max(1., span * 1e-3))

    def _extend_and_split(line, ext_len):
        points = sh.get_coordinates(line)
        outward = points[[0,-1]]-points[[1,-2]]
        extensions = points[[0,-1]]+ext_len*outward/np.maximum(np.linalg.norm(outward,axis=1),1e-12)[:,None]
        return polygons(split(poly,LineString(np.vstack((extensions[0],points,extensions[1])))))

    candidates = list(refined_cuts(poly,grid_line,field))
    candidates.append(grid_line)
    last_pieces = 0
    for line in candidates:
        # Permit only endpoint rounding at the exterior, including on polygons with holes.
        if not line.is_simple or not coverage.covers(line):
            continue
        for ext_len in ext_scales:
            pieces = _extend_and_split(line, ext_len)
            last_pieces = max(last_pieces, len(pieces))
            if len(pieces)==2 and all(p.is_valid and p.area>0 for p in pieces):
                if line.distance(marker)<.01:
                    raise ValueError('归属点落在拟定分界线上')
                return next(p for p in pieces if p.contains(marker))

    # Fallback for concave/serrated county borders where chord rounding or grazing touches clip off tiny perimeter slivers.
    sliver_cap = poly.area * .02
    fallback_ext = max(1., span * 2e-3)
    for line in chain((grid_line,), candidates[:-1]):
        if not line.is_simple:
            continue
        pieces = [clean(p) for p in _extend_and_split(line, fallback_ext)]
        pieces = [p for p in pieces if p.is_valid and not p.is_empty and p.area > 0]
        last_pieces = max(last_pieces, len(pieces))
        if len(pieces) < 2:
            continue
        if not any(p.contains(marker) for p in pieces):
            continue
        pieces.sort(key=lambda p: p.area, reverse=True)
        major0, major1 = pieces[0], pieces[1]
        rest = pieces[2:]
        if any(r.area >= sliver_cap for r in rest):
            continue
        side0, side1 = [major0], [major1]
        for r in rest:
            s0 = r.boundary.intersection(major0.boundary).length
            s1 = r.boundary.intersection(major1.boundary).length
            if s0 >= s1:
                side0.append(r)
            else:
                side1.append(r)
        g0, g1 = multipart(side0), multipart(side1)
        if g0.is_valid and g1.is_valid and g0.area > 0 and g1.area > 0 and (g0.area + g1.area) >= poly.area * .98:
            if line.distance(marker) < .01:
                raise ValueError('归属点落在拟定分界线上')
            if g0.contains(marker) and not g1.contains(marker):
                return g0
            if g1.contains(marker) and not g0.contains(marker):
                return g1
    raise ValueError(f'拟定分界未形成两个闭合区域（分割结果 {last_pieces} 块，请将起止点移离狭长凹角）')


def local_boundary_cost(bounds, x, y):
    """Reconstruct river distance evidence from the current global water field."""
    lines = []
    for ends in river_segments(bounds):
        lines.extend(sh.linestrings(ends))
    if not lines: raise ValueError('该县缺少可用的边界可能场证据')
    points = sh.points(x.ravel(),y.ravel())
    tree=sh.STRtree(lines)
    distances=sh.distance(points,tree.geometries.take(tree.nearest(points))).reshape(x.shape)
    return 1+np.minimum(distances/1000,20)


def poly_to_coords(geom):
    return [list(sh.geometry.mapping(p)['coordinates']) for p in polygons(geom)]


class Arbitration:
    def __init__(self, initial, origin):
        self.origin = origin
        self.mode = initial.get('mode') or 'terminal'
        raw_factions = initial.get('factions')
        if raw_factions and raw_factions.get('red') and raw_factions.get('blue'):
            self.factions = {'red': list(raw_factions['red']), 'blue': list(raw_factions['blue'])}
        else:
            pair = initial['pair']
            self.factions = {'red': [pair[0]], 'blue': [pair[1]]}
        self.pair = [self.factions['red'][0], self.factions['blue'][0]]
        self.time = initial['time']
        self.subject = initial.get('subject')
        self.targeted = bool(initial.get('exitReason')) or self.mode == 'switch'
        self.from_side = initial.get('fromSide')
        self.to_side = initial.get('toSide')
        self.local_draft = 'frontline' in initial
        if self.mode == 'switch':
            if self.from_side not in ('red', 'blue') or not self.subject or self.subject not in self.factions[self.from_side]:
                raise ValueError('阵营转换必须指定有效的参战国及其所属阵营')
            if len(self.factions[self.from_side]) < 2:
                raise ValueError('该阵营仅剩 1 个国家，不允许转换阵营，只能使用停战仲裁/投降')

        raw_codes = initial.get('codes')
        if isinstance(raw_codes, dict):
            self.codes = {str(k): str(v) for k, v in raw_codes.items() if v}
        else:
            self.codes = {}
            for idx, cid in enumerate(self.pair):
                if isinstance(raw_codes, list) and idx < len(raw_codes) and raw_codes[idx]:
                    self.codes[cid] = str(raw_codes[idx])

        self.country_side = {}
        for cid in self.factions['red']:
            self.country_side[cid] = 0
        for cid in self.factions['blue']:
            self.country_side[cid] = 1
        self.all_countries = list(self.factions['red']) + list(self.factions['blue'])

        self.base_borders = initial.get('baseBorders') or {}
        self.rendered_claims = {}
        self.rendered_countries = {}
        self.point_exit = bool(self.targeted and initial.get('exitReason') and self.mode == 'switch')
        self.recipients = (list(self.factions['blue' if self.from_side == 'red' else 'red'])
                           if self.mode == 'switch' else [])
        self.catalog = []
        self.ledger = None
        if initial.get('statusQuoOnly'):
            return
        fields = PointFields(FieldPath(os.environ.get('NOMOS_DATA_DIR') or CORE_ROOT/'b-Data'))
        overlay = fields.import_draft(initial, CORE_ROOT)
        overlay['history'] = initial.get('pointHistory',[])
        self.ledger = PointLedger(fields,self.factions,self.codes,overlay,self.subject if self.targeted else None)
        self.projection = self.ledger if not self.targeted else None
        self.overlay = overlay
        self.catalog = self.province_review({'claims':self.ledger.imported})

    def _footprint_parts(self, cid):
        iso = self.codes.get(cid)
        if not iso:
            raise ValueError(f'缺少国家 {cid} 的行政区代码')
        fp = self.get('/_engine/regions/footprint/' + iso)
        return [Polygon(fp['rings'][c['first']], fp['rings'][c['first']+1:c['first']+c['count']])
                for c in fp['components']]

    def _home(self, cid):
        if cid not in self.base_borders:
            self.base_borders[cid] = poly_to_coords(multipart(self._footprint_parts(cid)))
        return self.base_borders[cid]

    def province_review(self, preview):
        ledger = self.ledger
        if ledger is None:
            return []
        awards = ledger.awarded(preview.get('claims',[]))
        if preview.get('annex'):
            annex = preview['annex']
            awards = {p:annex['to'] for (level,p),owner in ledger.owners.items()
                      if level==2 and owner==annex['from']}
        return [ledger.review(key,awards) for key in ledger.owners if key[0]==1]

    def hit_region(self, cmd):
        ledger = self.ledger
        key = ledger.select(cmd, suggest=True)
        claims = cmd.get('currentClaims',[])
        row = ledger.review(key,ledger.awarded(claims))
        for c in claims:
            if c.get('cut') and ledger.select(c)==key:
                row['cut'] = c['cut']
        return row

    def load_counties(self, selection, claims=()):
        ledger = self.ledger
        key = ledger.select(selection)
        if key[0]!=1:
            raise ValueError('请选择上级省份点')
        awards = ledger.awarded(claims)
        return {'province':ledger.review(key,awards),
                'counties':[ledger.review((2,p),awards) for p in ledger.members(key)]}

    def _artwork(self,key):
        ledger = self.ledger
        if key in ledger.shapes:
            return artwork_geometry(ledger.shapes[key])
        level,p = key
        if level==1:
            parent = ledger.fields.parent(p)
            if set(ledger.members(key))!=set(ledger.fields.children[parent]):
                return multipart(p for q in ledger.members(key) for p in polygons(self._artwork((2,q))))
        return ledger.fields.render(key, CORE_ROOT)

    @staticmethod
    def _art_key(claim):
        return (claim['level'],tuple(claim['point']),bool(claim.get('legacyAttachment')),
                tuple(map(tuple,claim.get('excludedPoints',[]))),json.dumps(claim.get('cut'),sort_keys=True))

    def _render_claims(self, rows):
        for claim in rows:
            if claim.get('geometry'):
                # Geometry is immutable per worker for a given set of formal
                # keys. Keep only the previous preview's decoded artwork.
                k = self._art_key(claim)
                geom = self.rendered_claims.get(k)
                yield claim,geom if geom is not None else artwork_geometry(claim['geometry'])
                continue
            cached = self.rendered_claims.get(self._art_key(claim))
            if cached is not None:
                yield {**claim,'geometry':poly_to_coords(cached)},cached
                continue
            key = self.ledger.select(claim)
            excluded = set(map(tuple,claim.get('excludedPoints',[])))
            if excluded:
                geom = multipart(p for q in self.ledger.members(key) if q not in excluded
                                 for p in polygons(self._artwork((2,q))))
            else:
                geom = self._artwork(key)
            if claim.get('cut'):
                geom = cut_county(geom,claim['cut'],self.evidence)
            if geom.is_empty:
                raise ValueError('该点缺少可绘制的地块')
            yield {**claim,'geometry':poly_to_coords(geom)},geom

    def get(self,path):
        return fetch_json(self.origin,path)

    def evidence(self,bounds,x,y):
        return local_boundary_cost(bounds,x,y)

    def preview(self,cmd):
        rows = []
        if cmd['action']=='fill_enclaves':
            if not cmd.get('edits'):
                raise ValueError('请在 edits 中指定要移交的飞地省县点')
            cmd = dict(cmd, action='preview',editMode='add',
                       edits=[dict(e,to=e.get('to') or cmd.get('to')) for e in cmd['edits']])
        if cmd['action']=='preview' and self.ledger is not None:
            if cmd.get('edits') is not None or cmd.get('editParcel'):
                rows = self.ledger.edit(cmd)
            elif 'currentClaims' not in cmd:
                rows = self.ledger.imported
        fragments = {}
        claims = []
        shapes, county_marks, award_marks, cut_marks = {}, [], [], []
        annex = None
        if cmd['action']=='annex':
            a, b = cmd.get('from'), cmd.get('to')
            if a not in self.country_side or b not in self.country_side or self.country_side[a] == self.country_side[b]:
                raise ValueError('吞并须指定不同阵营的参战国')
            if self.targeted and a != self.subject:
                raise ValueError('阵营转换模式仅可对当前转换国执行整国吞并')
            annex = {'from': a, 'to': b}
            shapes[a] = display_rings(artwork_geometry(self._home(a)))
        else:
            requested = self._render_claims(rows)
            award_geoms = []
            cut_lines, cut_outlines = [], []
            for claim, geom in requested:
                owner, recipient = claim['from'], claim['to']
                claims.append(claim)
                award_geoms.append(geom)
                if claim.get('cut'):
                    whole = self._artwork(self.ledger.select(claim))
                    retained = whole.difference(geom)
                    fragments[tuple(claim['point'])] = [(owner,poly_to_coords(retained)),(recipient,claim['geometry'])]
                    seam = geom.boundary.intersection(retained.boundary)
                    cut_lines.extend(display_lines(sh.line_merge(seam)))
                    cut_outlines.extend(display_rings(whole))
            self.rendered_claims = {self._art_key(c):g for c,g in zip(claims,award_geoms)}
            if award_geoms:
                shapes['awards'] = [ring for geom in award_geoms for ring in display_rings(geom)]
                award_marks.append(dict(shape='awards', kind='award'))
            if cut_outlines:
                shapes['cutOutlines'] = cut_outlines
                county_marks.append(dict(shape='cutOutlines', kind='county'))
            if cut_lines:
                shapes['cutlines'] = cut_lines
                cut_marks.append(dict(shape='cutlines', kind='line'))

        # Resolve ownership exclusively on witnesses. Draw only affected
        # groups, retaining references for unchanged preview responses.
        country_borders = {}
        assignments = {}
        if claims:
            assignments = self.ledger.awarded(claims)
            if self.projection is None:
                self.projection = PointLedger(self.ledger.fields,self.factions,self.codes,self.overlay)
            signatures = {cid:tuple((c['from'],c['to'],self._art_key(c)) for c in claims
                                     if cid in (c['from'],c['to'])) for cid in self.all_countries}
            changed = []
            for cid,signature in signatures.items():
                if not signature:
                    continue
                prior = self.rendered_countries.get(cid)
                if prior and prior[0]==signature:
                    country_borders[cid] = prior[1]
                else:
                    changed.append(cid)
            if changed:
                country_borders.update(project_ledger(self.projection,assignments,changed,fragments))
            self.rendered_countries = {cid:(signatures[cid],v) for cid,v in country_borders.items()}
        elif annex:
            country_borders = {a:[], b:[*self._home(b),*self._home(a)]}
        elif not (self.point_exit or self.local_draft):
            country_borders = {cid:self._home(cid) for cid in self.all_countries}
        side_polys = [[part for cid in self.factions[side] for part in country_borders.get(cid,[])]
                      for side in ('red','blue')]

        result = dict(
            time=self.time,
            pair=self.pair,
            factions=self.factions,
            **({'subject': self.subject} if self.subject else {}),
            claims=claims,
            borders=side_polys,
            countryBorders=country_borders,
            **({'annex': annex} if annex else {})
        )
        if self.ledger and claims:
            if self.ledger.migrated:
                assignments = {**{p:who for (level,p),who in self.ledger.owners.items() if level==2},**assignments}
            result['pointOwners'] = [[list(q),who] for q,who in assignments.items()]
        post_hold = 0.0 if self.mode == 'switch' else 1.8
        if claims and cut_marks:
            result['sequence'] = dict(duration=8 + post_hold, ratify=6, shapes=shapes, steps=[
                dict(at=0,title='停火褪白',text='停火线冻结，让地国色褪白，镜头切向争议分界。',marks=[]),
                dict(at=1.0,title='争议核定',text='标示拟移交省县与分县切割范围。',marks=county_marks+award_marks),
                dict(at=2.8,title='沿场画界',text='依边界可能场渐进重绘争议县内新分界。',marks=county_marks+award_marks+cut_marks),
                dict(at=6.0,title='新界生效',text='新国界定型，转换方与接收方复色衔接。',marks=cut_marks)])
        elif claims:
            result['sequence'] = dict(duration=6 + post_hold, ratify=4.2, shapes=shapes, steps=[
                dict(at=0,title='停火褪白',text='停火线冻结，让地国色褪白，镜头切向拟割让区。',marks=[]),
                dict(at=1.0,title='割地核定',text='标示拟移交省县并闪烁转为接收方控制区。',marks=county_marks+award_marks),
                dict(at=4.2,title='新界生效',text='新国界定型生效，阵营与控制区平滑复色。',marks=award_marks)])
        elif annex:
            a, b = annex['from'], annex['to']
            dur_base = 2.0 if self.mode == 'switch' else 5.0
            ratify = 1.4 if self.mode == 'switch' else 3.2
            annex_marks = [dict(shape=a, kind='award')] if a in shapes else []
            result['sequence'] = dict(duration=dur_base + post_hold, ratify=ratify, shapes=shapes, steps=[
                dict(at=0,title='停火褪白',text=f'{a} 全境停火，准备并入 {b} 版图。',marks=[]),
                dict(at=0.9,title='全境并入',text=f'{a} 全境并入 {b}，原国界转为省界。',marks=annex_marks),
                dict(at=ratify,title='版图统一',text=f'{b} 完成对 {a} 全境整合。',marks=annex_marks)])
        else:
            flash_id = self.subject if self.targeted and self.subject else self.pair[0]
            if flash_id not in shapes and flash_id in self.country_side:
                shapes[flash_id] = display_rings(artwork_geometry(self._home(flash_id)))
            flash_marks = [dict(shape=flash_id, kind='proposal')] if flash_id in shapes else []
            result['sequence'] = dict(duration=2 + post_hold, ratify=1.4, shapes=shapes, steps=[
                dict(at=0,title='闪烁定型',text='目标国家闪烁褪白准备阵营变更。',marks=flash_marks),
                dict(at=1.4,title='换边复色',text='平滑染为新阵营或常态政区颜色。',marks=flash_marks)])
        return result


def fetch_json(origin, path):
    try:
        with urlopen(origin + path, timeout=120) as res:
            return json.load(res)
    except HTTPError as exc:
        message = exc.read(2048).decode('utf8','replace')
        try:
            detail = json.loads(message)
            if isinstance(detail,dict):
                message = detail.get('message') or detail.get('error') or message
        except ValueError:
            pass
        raise ValueError(f'行政底图读取失败 {path} (HTTP {exc.code}) {str(message)[:300]}') from exc


def political_ledger(cmd, cid, code):
    fields = PointFields(FieldPath(os.environ.get('NOMOS_DATA_DIR') or CORE_ROOT/'b-Data'))
    return PointLedger(fields,{'red':[cid],'blue':[]},{cid:code},{'history':cmd.get('pointHistory',[])})


def whole_transfer(cmd, origin):
    """Legacy vector response. Keep each immutable component separate."""
    sources, target = cmd['sources'], cmd['to']
    merge = cmd.get('merge', False)
    if (not isinstance(sources, list) or not sources or not all(isinstance(c,str) and c for c in sources)
            or not isinstance(target,str) or not target or target in sources or len(set(sources))!=len(sources)
            or (merge and len(sources)<2)):
        raise ValueError('整国移交需要不重复的来源国与独立的接收国')
    frozen = cmd.get('baseBorders', {})
    codes = cmd.get('codes', {})
    countries = sources if merge else [*sources,target]
    parts = []
    highlights = {}
    for cid in countries:
        if cid in frozen:
            coords = frozen[cid]
        else:
            ledger = political_ledger(cmd,cid,codes.get(cid))
            coords = project_ledger(ledger,{},[cid])[cid]
        if not coords:
            raise ValueError('参与整国移交的版图为空 '+cid)
        if cid != target:
            highlights[cid] = display_rings(artwork_geometry(coords))
        parts.extend(coords)
    return {'merged':parts,'highlights':highlights}


def handle_political_event(cmd, origin):
    action = cmd.get('action')
    codes = cmd.get('codes') or {}

    if action == 'list_provinces':
        cid = cmd.get('country')
        code = cmd.get('code') or codes.get(cid)
        if not cid:
            raise ValueError('缺少目标国家 country')
        ledger = political_ledger(cmd,cid,code)
        return {'country':cid,'provinces':[ledger.row(k) for k in ledger.owners if k[0]==1]}

    if action == 'direct_annex' and 'sources' in cmd:
        return whole_transfer(cmd,origin)

    if action == 'direct_annex':
        src = cmd.get('from')
        dst = cmd.get('to')
        if not src or not dst or src == dst:
            raise ValueError('直接吞并需要指定不同的被吞并国 from 与吞并方 to')
        art = whole_transfer(dict(cmd,sources=[src],codes={src:cmd.get('fromCode') or codes.get(src),
                                                           dst:cmd.get('toCode') or codes.get(dst)}),origin)
        merged_coords,shapes = art['merged'],art['highlights']
        return {
            'countryBorders': {src: [], dst: merged_coords},
            'borders': [[], merged_coords],
            'annex': {'from': src, 'to': dst},
            'sequence': {
                'duration': 2.0,
                'ratify': 1.4,
                'shapes': shapes,
                'steps': [
                    {'at': 0, 'title': '吞并宣告', 'text': f'{src} 全境并入 {dst} 版图。', 'marks': [{'shape': src, 'kind': 'award'}]},
                    {'at': 1.4, 'title': '版图合并', 'text': '原国界转省界并复色统一。', 'marks': [{'shape': src, 'kind': 'award'}]}
                ]
            }
        }

    if action == 'split_country':
        cid = cmd.get('country')
        new_id = cmd.get('newId')
        new_name = cmd.get('newName') or new_id
        direction = (cmd.get('direction') or 'east').lower()
        regions = cmd.get('regions')
        if regions is not None and not isinstance(regions, list):
            raise ValueError('分裂选区须为世界坐标和行政层级')
        if direction not in ('east', 'west', 'north', 'south'):
            raise ValueError('无效的国家分裂方向')
        if not cid or not new_id:
            raise ValueError('国家分裂必须指定原国家 country 与新政权 newId')
        code = cmd.get('code') or codes.get(cid)
        ledger = political_ledger(cmd,cid,code)
        if regions:
            chosen = []
            for item in regions:
                if isinstance(item,str):
                    if not item.startswith('country:') or item[8:] not in ledger.fields.codes:
                        raise ValueError('请使用正式省县点或 country:ISO3')
                    source = ledger.fields.codes[item[8:]]
                    chosen.extend(k for k in ledger.owners if k[0]==1 and
                                  ledger.fields.sources[ledger.fields.parent(k[1])]==source)
                else:
                    chosen.append(ledger.select(item))
        else:
            axis = 0 if direction in ('west','east') else 1
            keys = sorted((k for k in ledger.owners if k[0]==1),
                          key=lambda k:(k[1][axis],k[1][1-axis]),reverse=direction in ('east','north'))
            chosen = keys[:len(keys)//2]
        points = {q for key in chosen for q in ledger.members(key)}
        if not points or len(points)==len(ledger.parents):
            raise ValueError('分裂须给双方保留归属点')
        projected = project_ledger(ledger,dict.fromkeys(points,new_id),[cid,new_id])
        remain_coords,break_coords = projected[cid],projected[new_id]
        if not remain_coords or not break_coords:
            raise ValueError('分裂结果缺少可绘制的归属点')
        shapes = {new_id:display_rings(artwork_geometry(break_coords))}
        return {
            'pointOwners': [[list(q),new_id] for q in sorted(points)],
            'countryBorders': {cid: remain_coords, new_id: break_coords},
            # The live client consumes countryBorders. Keep the legacy
            # two-sided view only for callers that explicitly need both.
            'borders': [[],[]] if cmd.get('compactProjection') else [remain_coords, break_coords],
            'sequence': {
                'duration': 2.6,
                'ratify': 1.8,
                'shapes': shapes,
                'steps': [
                    {'at': 0, 'title': '政权裂解', 'text': f'{new_name} 自 {cid} 分裂独立。', 'marks': [{'shape': new_id, 'kind': 'award'}]},
                    {'at': 1.8, 'title': '新界确立', 'text': '新政权国界与控制区生效。', 'marks': [{'shape': new_id, 'kind': 'award'}]}
                ]
            }
        }
    raise ValueError('未知政治事件操作: ' + str(action))


def serve():
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8')
    session = None
    previous = {}
    for line in sys.stdin:
        try:
            cmd=json.loads(line)
            if cmd['action'] == 'build_territory_atlas':
                from settlement_topology import build_atlas
                reply = build_atlas(cmd['spec'], sys.argv[1])
            elif cmd['action'] == 'refine_territory_cuts':
                from settlement_topology import refine_cuts
                reply = refine_cuts(cmd['atlas'], cmd['cuts'], sys.argv[1])
            elif cmd['action'] in ('list_provinces', 'direct_annex', 'split_country'):
                reply = handle_political_event(cmd, sys.argv[1])
            elif cmd['action']=='begin':
                session=Arbitration(cmd,sys.argv[1])
                reply={
                    'mode':session.mode,
                    'factions':session.factions,
                    'candidates':session.catalog,
                    'recipients':session.recipients,
                    **({'subject':session.subject} if session.subject else {}),
                    **({'fromSide':session.from_side} if session.from_side else {}),
                    **({'toSide':session.to_side} if session.to_side else {}),
                    'preview':session.preview({'action':'preview'})
                }
            elif cmd['action']=='hit':
                reply=session.hit_region(cmd)
            elif cmd['action']=='counties':
                if session is None:
                    raise ValueError('请先发起停战仲裁')
                claims = cmd.get('currentClaims',[])
                if 'photoEdits' in cmd:
                    reply = {'counties':[], 'selectionPlan':session.ledger.photo_plan(cmd['photoEdits'],CORE_ROOT)}
                elif cmd.get('allCounties') or cmd.get('resolvePoints'):
                    ledger = session.ledger
                    awards = ledger.awarded(claims)
                    reply = {'counties':[ledger.review(key,awards) for key,owner in ledger.owners.items()
                                         if key[0]==2 and (not cmd.get('from') or owner==cmd['from'])]
                             if cmd.get('allCounties') else []}
                    if cmd.get('resolvePoints'):
                        reply['suggestions'] = ledger.suggestions(cmd['resolvePoints'])
                else:
                    reply=session.load_counties(cmd['province'], claims)
            else:
                preview=session.preview(cmd)
                reply={'preview':preview, 'candidates':session.province_review(preview)}
            preview = reply.get('preview')
            if cmd.get('deltaPreview') and preview is not None and 'countryBorders' in preview:
                current = preview['countryBorders']
                unchanged = [cid for cid,g in current.items() if previous.get(cid) is g]
                preview['countryBorders'] = {cid:g for cid,g in current.items() if cid not in unchanged}
                del preview['borders']
                reply['unchangedCountries'] = unchanged
                payload = json.dumps(reply,separators=(',',':'),allow_nan=False)
                previous = current
                print(payload,flush=True)
            else:
                print(json.dumps(reply,separators=(',',':'),allow_nan=False),flush=True)
        except Exception as exc:
            import traceback
            traceback.print_exc(file=sys.stderr)
            print(json.dumps({'error':str(exc)}),flush=True)


if __name__=='__main__':
    with cache.tool_environment():
        serve()
