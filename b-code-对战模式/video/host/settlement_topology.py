"""Build a shared-arc atlas from the same projected footprints used for arbitration."""
from collections import defaultdict
from functools import lru_cache
from urllib.error import HTTPError

import shapely as sh
from shapely.geometry import shape

# Compatibility reader for archived ADM-v1 scripts only. The point editor
# never fits polygons to a national outline or rebuilds these overlays.
import math
from shapely.geometry import Polygon
from Settlement import (Arbitration, R, clean, cut_county, display_lines, display_rings,
                        fetch_json, polygons, project)


def _build_country_index(country):
    parts = polygons(country)
    if not parts:
        return None
    return parts, sh.STRtree(parts)


def _country_from_polys(polys, *, local=False):
    valid = []
    for p in polys:
        if p.is_empty:
            continue
        if p.is_valid:
            valid.append(p)
        elif local:
            # Footprint rings already distinguish exterior and interior cycles.
            valid.extend(polygons(sh.make_valid(p, method='structure', keep_collapsed=False)))
        else:
            valid.extend(polygons(sh.make_valid(p)))
    if not valid:
        return Polygon()
    if len(valid) == 1:
        return valid[0]
    if len(valid) > 400:
        return sh.multipolygons(valid)
    mp = sh.multipolygons(valid)
    return mp


def survey_tolerance(south, north):
    half_step = R*math.radians(.000005)
    return math.hypot(.5+half_step, .5+half_step*math.cosh(max(abs(south),abs(north))/R))+.02


def _align_survey_vertices(geom, boundary, tolerance):
    """Match reprojected point-unit vertices to the frozen boundary before clipping."""
    from scipy.spatial import cKDTree
    vertices = sh.get_coordinates(geom)
    reference = sh.get_coordinates(boundary)
    # GEOS snap scans the reference for each vertex. Long coastlines can
    # contain hundreds of thousands of vertices on both sides.
    _, indices = cKDTree(reference).query(vertices, distance_upper_bound=tolerance)
    matched = indices < len(reference)
    if not matched.any():
        return geom
    vertices[matched] = reference[indices[matched]]
    aligned = sh.set_coordinates(geom, vertices)
    return aligned if aligned.is_valid else sh.make_valid(aligned, method='structure', keep_collapsed=False)


def fit_to_country(geom, country, outline, index=None, local=False):
    """Reconcile metre-quantized, five-decimal GeoJSON with the projected country footprint."""
    if geom.is_empty:
        return geom
    west, south, east, north = geom.bounds
    tolerance = survey_tolerance(south, north)
    rx0, ry0, rx1, ry1 = west-2*tolerance, south-2*tolerance, east+2*tolerance, north+2*tolerance
    if index is not None:
        parts, tree = index
        window = sh.box(rx0, ry0, rx1, ry1)
        hits = tree.query(window)
        if not len(hits):
            return Polygon()
        hit_parts = [parts[int(idx)] for idx in hits]
        if len(hit_parts) == 1:
            sh.prepare(hit_parts[0])
            if sh.covers(hit_parts[0], window):
                return geom
        if local:
            clipped = [sh.clip_by_rect(part, rx0, ry0, rx1, ry1) for part in hit_parts]
            local_country = sh.union_all([g if g.is_valid else clean(g) for g in clipped])
            if local_country.is_empty:
                return Polygon()
        else:
            local_country = hit_parts[0] if len(hit_parts) == 1 else sh.union_all(hit_parts)
        nearby = sh.clip_by_rect(local_country.boundary, rx0, ry0, rx1, ry1)
        if not nearby.is_empty:
            if local and int(sh.get_num_coordinates(geom))*int(sh.get_num_coordinates(nearby)) > 1_000_000:
                geom = _align_survey_vertices(geom, nearby, tolerance)
            else:
                geom = clean(sh.snap(geom, nearby, tolerance))
        if local:
            if local_country.covers(geom):
                return geom
            clipped = geom.intersection(local_country)
            return clipped if clipped.geom_type in ('Polygon', 'MultiPolygon') else sh.union_all(polygons(clipped))
        return geom if local_country.covers(geom) else clean(geom.intersection(local_country))
    nearby = sh.clip_by_rect(outline, rx0, ry0, rx1, ry1)
    if not nearby.is_empty:
        geom = clean(sh.snap(geom,nearby,tolerance))
    return geom if country.covers(geom) else clean(geom.intersection(country))


def coords_to_geom(polys_coords):
    built = []
    for coords in polys_coords or []:
        if not coords:
            continue
        built.append(clean(Polygon(coords[0], coords[1:])))
    return clean(sh.union_all(built)) if built else Polygon()


def punch_nested_enclaves(geoms):
    """Subtract strictly smaller contained enclave polygons from outer polygons so sibling regions never overlap."""
    geoms = list(geoms)
    if len(geoms) < 2:
        return geoms
    tree = sh.STRtree(geoms)
    areas = [float(g.area) for g in geoms]
    result = []
    for i, gi in enumerate(geoms):
        ai = areas[i]
        if gi.is_empty or ai <= 0:
            result.append(gi)
            continue
        inners = []
        for ji in tree.query(gi):
            j = int(ji)
            if j == i:
                continue
            aj = areas[j]
            if aj <= 0 or aj >= ai * 0.98:
                continue
            gj = geoms[j]
            inter = gi.intersection(gj).area
            if inter >= aj * 0.90:
                inners.append(gj)
        if inners:
            punched = clean(gi.difference(sh.union_all(inners)))
            result.append(punched)
        else:
            result.append(gi)
    return result


def load_country_geom(origin, cid, code):
    # Legacy atlas reader, never used for point edits.
    fp = fetch_json(origin, '/_engine/regions/footprint/' + code)
    return _country_from_polys([Polygon(fp['rings'][c['first']], fp['rings'][c['first']+1:c['first']+c['count']])
                                for c in fp['components']])


def encode_faces(masks, fixed_nodes=frozenset()):
    # Node intersections once, including coastlines, holes and overlapping source masks.
    parts, labels = [], []
    for label, geom in masks.items():
        for part in polygons(geom):
            parts.append(part)
            labels.append(label)
    tree = sh.STRtree(parts)
    lines = [ring for part in parts for ring in (part.exterior, *part.interiors)]
    try:
        network = sh.node(sh.multilinestrings(lines))
    except sh.errors.GEOSException:
        # Coincident county, province and country edges can defeat the iterative
        # noder. GEOS's robust overlay also nodes and dissolves the original lines.
        network = sh.union_all(lines)
    faces = sh.get_parts(sh.polygonize(sh.get_parts(network)))
    rings, members, samples = [], defaultdict(list), []
    neighbors = defaultdict(set)
    for face in faces:
        point = face.representative_point()
        hits = tree.query(point, predicate='intersects')
        if not len(hits):
            continue
        for label in {labels[i] for i in hits}:
            members[label].append(len(rings))
        face = sh.orient_polygons(face)
        samples.append([point.x, point.y, face.area])
        paths = [list(r.coords) for r in (face.exterior, *face.interiors)]
        rings.append(paths)
        for path in paths:
            for a, b in zip(path, path[1:]):
                neighbors[a].add(b)
                neighbors[b].add(a)

    arcs, arc_ids, face_arcs = [], {}, []
    for paths in rings:
        boundary = []
        for path in paths:
            pts = path[:-1]
            junctions = [i for i, p in enumerate(pts) if len(neighbors[p]) != 2 or p in fixed_nodes]
            if not junctions:
                junctions = [min(range(len(pts)), key=pts.__getitem__)]
            for i, start in enumerate(junctions):
                end = junctions[(i + 1) % len(junctions)]
                chain = tuple(pts[start:end+1] if end > start else pts[start:] + pts[:end+1])
                reverse = chain[::-1]
                key = min(chain, reverse)
                if key not in arc_ids:
                    arcs.append(key)
                    arc_ids[key] = len(arcs)
                boundary.append(arc_ids[key] if chain == key else -arc_ids[key])
        face_arcs.append(boundary)
    return dict(arcs=arcs, faces=face_arcs, members=members, samples=samples)


def close_layer_seams(atlas, layers):
    """Resolve unassigned strips on the final shared-arc graph, at survey precision."""
    members = atlas['members']
    incidents = defaultdict(list)
    for face, edges in enumerate(atlas['faces']):
        for edge in edges:
            incidents[abs(edge)].append(face)
    lengths = {}
    changed = set()
    for layer in layers:
        owners = defaultdict(list)
        for key in atlas['regions']:
            if key.startswith(layer+'-'):
                for face in members[key]:
                    owners[face].append(key)
        if not owners:
            continue
        land = set(members['country:'+layer.split('-')[0]])
        missing = land.difference(owners)
        while missing:
            group = [missing.pop()]
            contact = defaultdict(float)
            for face in group:
                for signed in atlas['faces'][face]:
                    arc = abs(signed)
                    for neighbor in incidents[arc]:
                        if neighbor in missing:
                            missing.remove(neighbor)
                            group.append(neighbor)
                        elif neighbor in owners and neighbor in land:
                            if arc not in lengths:
                                lengths[arc] = sh.LineString(atlas['arcs'][arc-1]).length
                            for key in owners[neighbor]:
                                contact[key] += lengths[arc]
            if not contact:
                continue
            gap = sh.union_all([face_polygon(atlas, f) for f in group])
            _, south, _, north = gap.bounds
            if gap.buffer(-survey_tolerance(south,north)).is_empty:
                recipient = max(sorted(contact), key=contact.get)
                members[recipient].extend(sorted(group))
                changed.update(group)
    return changed


@lru_cache(maxsize=64)
def country_mask(origin, code):
    geom = load_country_geom(origin, code, code)
    return geom, display_rings(geom)


@lru_cache(maxsize=32)
def administrative_masks(origin, layer):
    """Project and fit the fixed administrative source once per worker."""
    code, level = layer.split('-')
    try:
        features = fetch_json(origin, f'/_engine/regions/polygons/{code}/{level}')['features']
    except HTTPError as err:
        if err.code != 404:
            raise
        return {}, {}, {}
    raw = [clean(sh.transform(shape(f['geometry']), project, interleaved=False))
           if f.get('geometry') else sh.Polygon() for f in features]
    country, _ = country_mask(origin, code)
    outline, index = country.boundary, _build_country_index(country)
    masks, regions, highlights = {}, {}, {}
    for i, geom in enumerate(punch_nested_enclaves(raw)):
        key = f'{layer}-{i+1}'
        part = fit_to_country(geom, country, outline, index)
        if not part.is_empty and part.area > 1:
            masks[key] = part
            regions[key] = dict(point=list(part.representative_point().coords[0]), area=part.area,
                                name=features[i]['properties'].get('name') or key)
            highlights[key] = display_rings(part)
    return masks, regions, highlights


def build_atlas(spec, origin):
    masks, regions, highlights = {}, {}, {}
    for code in spec['codes']:
        key = 'country:' + code
        masks[key], highlights[key] = country_mask(origin, code)
    for name, coords in spec.get('overrides', {}).items():
        masks['owner:' + name] = coords_to_geom(coords)
    for layer in spec['layers']:
        fitted, metadata, display = administrative_masks(origin, layer)
        masks.update(fitted)
        regions.update(metadata)
        highlights.update(display)
    for county, parent in spec.get('scopes', []):
        province = masks[parent]
        masks[county + '/' + parent] = fit_to_country(masks[county], province, province.boundary,
                                                      _build_country_index(province))
    for key, source, excluded in spec.get('differences', []):
        masks[key] = clean(masks[source].difference(sh.union_all([masks[k] for k in excluded])))
    # A direction-only microstate split is recorded with its projected bisector.
    for key, axis, value in spec.get('dividers', []):
        bounds = [-21_000_000., -21_000_000., 21_000_000., 21_000_000.]
        bounds[{'east': 0, 'north': 1, 'west': 2, 'south': 3}[axis]] = value
        masks[key] = sh.box(*bounds)
    atlas = encode_faces(masks)
    # Some ADM0 sources deliberately retain overlapping island components.
    # Keep their original rings for unchanged owners; reference atlas vertices
    # so this does not introduce a second copy of any coastline coordinates.
    vertices = {}
    index = 0
    for arc in atlas['arcs']:
        for point in arc:
            vertices[point] = index
            index += 1
    atlas['original'] = {
        key: [[[vertices[tuple(p)] for p in ring.coords] for ring in (poly.exterior, *poly.interiors)]
              for poly in polygons(geom)]
        for key, geom in masks.items() if key.startswith(('country:', 'owner:'))
    }
    atlas['regions'] = regions
    changed = close_layer_seams(atlas, spec['layers'])
    if changed:
        members = atlas['members']
        for county, parent in spec.get('scopes', []):
            key = county+'/'+parent
            corrected = changed.intersection(members[county], members[parent])
            members[key] = sorted(set(members.get(key, [])).difference(changed) | corrected)
        for key, source, excluded in spec.get('differences', []):
            corrected = changed.intersection(members[source]).difference(*(members[k] for k in excluded))
            members[key] = sorted(set(members.get(key, [])).difference(changed) | corrected)
    atlas['seams'] = {}
    atlas['highlights'] = {k: highlights[k] if k in highlights else display_rings(v)
                           for k, v in masks.items() if not v.is_empty and not k.startswith('divider:')}
    return atlas


def face_polygon(atlas, face):
    rings, path = [], []
    for ref in atlas['faces'][face]:
        arc = atlas['arcs'][abs(ref)-1]
        directed = arc if ref > 0 else arc[::-1]
        path.extend(directed[1:] if path else directed)
        if tuple(path[0]) == tuple(path[-1]):
            rings.append(path)
            path = []
    if path or not rings:
        raise ValueError('县级拓扑面未闭合')
    return sh.Polygon(rings[0], rings[1:])


def patch_faces(atlas, selected, piece, award_key):
    old_refs = {abs(r) for face in selected for r in atlas['faces'][face]}
    chains = {r: tuple(map(tuple, atlas['arcs'][r-1])) for r in old_refs}
    local = encode_faces({**selected, award_key: piece}, {p for c in chains.values() for p in (c[0], c[-1])})
    # Preserve existing vertex indices. Only the arcs meeting this county can
    # be subdivided; neighbours follow the replacement references below.
    exact = {c: r for r, c in chains.items()}
    refs = list(chains)
    lines = [sh.LineString(chains[r]) for r in refs]
    tree = sh.STRtree(lines)
    global_refs, pieces = {}, defaultdict(list)
    for i, chain in enumerate(local['arcs'], 1):
        if chain in exact:
            global_refs[i] = exact[chain]
            continue
        atlas['arcs'].append(chain)
        new = global_refs[i] = len(atlas['arcs'])
        line = sh.LineString(chain)
        mid = line.interpolate(.5, normalized=True)
        for idx in tree.query(mid, predicate='dwithin', distance=1e-7):
            old = lines[idx]
            if not old.buffer(1e-7).covers(line):
                continue
            # Interior points give an unambiguous orientation even on a loop.
            p, q = (old.project(line.interpolate(t, normalized=True)) for t in (.25, .75))
            pieces[refs[idx]].append((old.project(mid), new if p < q else -new))
            break
    replacements = {r: [v for _, v in sorted(vals)] for r, vals in pieces.items()}
    for face, boundary in enumerate(atlas['faces']):
        if face in selected or not any(abs(r) in replacements for r in boundary):
            continue
        expanded = []
        for r in boundary:
            parts = replacements.get(abs(r), [abs(r)])
            expanded.extend(parts if r > 0 else [-p for p in reversed(parts)])
        atlas['faces'][face] = expanded
    children, face_ids = {}, {}
    for face in selected:
        children[face] = []
        for j, child in enumerate(local['members'][face]):
            dest = face if j == 0 else len(atlas['faces'])
            boundary = [(1 if r > 0 else -1)*global_refs[abs(r)] for r in local['faces'][child]]
            if j == 0:
                atlas['faces'][dest], atlas['samples'][dest] = boundary, local['samples'][child]
            else:
                atlas['faces'].append(boundary)
                atlas['samples'].append(local['samples'][child])
            face_ids[child] = dest
            children[face].append(dest)
    for members in atlas['members'].values():
        members.extend([c for f in members if f in children for c in children[f][1:]])
    atlas['members'][award_key] = [face_ids[c] for c in local['members'][award_key]]


def refine_cuts(atlas, cuts, origin, evidence=None):
    if evidence is None:
        worker = Arbitration.__new__(Arbitration)
        worker.origin = origin
        evidence = worker.evidence
    for cut in cuts:
        members = atlas['members']
        county = set(members[cut['region']])
        owners = {name: county.intersection(members.get(label, ())) for name, label in cut['owners'].items()}
        for sender, recipient, keys in cut['before']:
            owned = owners.setdefault(sender, set())
            moved = owned.copy() if keys is None else owned.intersection(f for k in keys for f in members[k])
            owned.difference_update(moved)
            owners.setdefault(recipient, set()).update(moved)
        selected = {f: face_polygon(atlas, f) for f in sorted(owners[cut['from']])}
        county_part = sh.union_all(list(selected.values()))
        piece = cut_county(county_part, cut['cut'], evidence)
        key = cut['key']
        patch_faces(atlas, selected, piece, key)
        atlas['highlights'][key] = display_rings(piece)
        seam = piece.boundary.intersection(county_part.difference(piece).boundary)
        atlas['seams'][key] = display_lines(sh.line_merge(seam))
    return atlas
