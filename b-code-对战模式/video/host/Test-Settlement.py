"""Arbitration and cut geometry regressions using in-memory geometry."""
from pathlib import Path
import json
import struct
from subprocess import run
import unittest
from unittest.mock import patch
import numpy as np
import shapely as sh

import Settlement as s
from administrative_footprints import FrozenFootprintRaster
from nomos_fields import cache
import settlement_topology as topo
from test_coast_fixture import coast_fixture


def geographic(x, y):
    return np.degrees(x / s.R), np.degrees(np.arctan(np.sinh(y / s.R)))


def photo_areas_at(point, linework, level=None, *, boundary_root=None):
    core = s.CORE_ROOT
    executable = core / 'b-code-内核' / 'build' / 'NomosCompute.exe'
    view = linework['coverage']
    groups = [linework.get(key, []) for key in ('reference', 'province', 'county', 'datedCounty')]
    flags = (level or 0) | (0x100 if boundary_root else 0)
    payload = struct.pack('<II5d4I', 0x41424d4e, flags, *point, view['lon'], view['lat'], view['radius'],
                          *(len(group)//4 for group in groups))
    payload += b''.join(struct.pack(f'<{len(group)}d', *group) for group in groups)
    header = json.dumps(dict(version=1, id=1, operation='region.closedBoundary', params={},
                             payloadBytes=len(payload))).encode()
    result = run([str(executable), str(boundary_root or core / 'b-Data')], input=struct.pack('<I',len(header))+header+payload,
                 capture_output=True, check=True, timeout=30).stdout
    size, = struct.unpack_from('<I',result)
    response, body = json.loads(result[4:4+size]), result[4+size:]
    if response['outcome'] != 0:
        raise AssertionError(body.decode())
    decoded = json.loads(body)
    return decoded if boundary_root else decoded['areas']


class SettlementTest(unittest.TestCase):
    def test_river_evidence_uses_configured_core_data_root(self):
        with cache.temporary_directory() as directory, patch.dict('os.environ', NOMOS_DATA_DIR=directory):
            water = Path(directory) / '内水场'
            water.mkdir()
            tile = dict(mercatorBounds=[0, 0, 2000, 2000], origin=[100, 100], offset=0, count=1)
            (water/'water-lines.json').write_text(json.dumps({'tiles': [tile]}), encoding='utf8')
            (water/'water-lines.bin').write_bytes(struct.pack('<6f', 0, 0, 1000, 0, 1, 1))
            cost = s.local_boundary_cost((0, 0, 2000, 2000), np.array([500, 500]), np.array([100, 1100]))
            np.testing.assert_allclose(cost, [1, 2])

    def test_photo_closes_open_admin_line_against_original_coast_and_rejects_water(self):
        land = list(sh.box(-10_000, -10_000, 10_000, 10_000).exterior.coords)
        shore = struct.pack('<2I', 1, len(land)) + b''.join(struct.pack('<2d', *p) for p in land)
        source = {'coverage': {'lon': 0, 'lat': 0, 'radius': .03},
                  'reference': [], 'province': [], 'county': [0, -9000, 0, 9000]}
        with coast_fixture(shore) as root:
            inland = photo_areas_at((-1000, 0), source, 2, boundary_root=root)
            offshore = photo_areas_at((12_000, 0), source, 2, boundary_root=root)
        area, = inland['areas']
        self.assertTrue(topo.coords_to_geom(area['geometry']).equals(sh.box(-10_000, -10_000, 0, 10_000)))
        self.assertEqual(offshore, {'areas': [], 'water': True})

    def test_frozen_footprint_index_preserves_paint_order_and_pixel_centres(self):
        frozen = FrozenFootprintRaster({
            'bounds': [0, 0, 8, 4], 'width': 8, 'height': 4,
            'runs': [0, 2, 0, 2, 6, 8, 3, 2, 1, 2, 0, 0, 6, 8, 3, 1],
        })
        self.assertFalse(frozen.intersects_bounds((6, 3, 8, 4)))
        self.assertTrue(frozen.marks(sh.box(0, 3, 2, 4), 0))
        self.assertFalse(frozen.marks(sh.box(0, 3, 2, 4), 0, whole=True))
        self.assertTrue(frozen.marks(sh.box(0, 3, 1, 4), 0, whole=True))
        self.assertTrue(frozen.marks(sh.box(6.1, .1, 6.2, .2), 1, whole=True))
        self.assertFalse(frozen.marks(sh.box(6, 0, 8, 1), 0))

    @staticmethod
    def photo_lines(ring):
        return [value for a, b in zip(ring, ring[1:]) for value in (*a, *b)]

    def test_photo_traces_rendered_province_and_county_without_source_queries(self):
        outline = list(sh.box(0, 0, 100000, 100000).exterior.coords)
        linework = {'coverage': {'lon': 0, 'lat': 0, 'radius': .05},
                    'reference': self.photo_lines(outline),
                    'province': [50000, 0, 50000, 100000],
                    'county': [0, 35000, 50000, 35000]}
        with patch.object(s, 'fetch_json', side_effect=AssertionError('unexpected source read')):
            at = photo_areas_at([10000, 20000], linework)
        self.assertEqual([row['level'] for row in at], [1, 2])
        self.assertTrue(topo.coords_to_geom(at[0]['geometry']).equals(sh.box(0, 0, 50000, 100000)))
        self.assertTrue(topo.coords_to_geom(at[1]['geometry']).equals(sh.box(0, 0, 50000, 35000)))
        linework['county'] = [20000, 35000, 30000, 35000]
        self.assertEqual([row['level'] for row in photo_areas_at([10000, 20000], linework)], [1])

    def test_photo_keeps_fractional_vertices_and_standalone_county_perimeter(self):
        ring = [(0.125, 0.25), (10.5, 0.125), (11.25, 9.5), (0.125, 0.25)]
        linework = {'coverage': {'lon': 0, 'lat': 0, 'radius': .05},
                    'reference': [], 'province': [], 'county': self.photo_lines(ring)}
        area, = photo_areas_at([6, 2], linework)
        self.assertEqual(area['level'], 2)
        self.assertEqual(set(map(tuple, area['geometry'][0][0])), set(ring))

        # NOMOS-STUDIO-PHOTO-015 keeps country borders in county selections.
        # A crossing reference splits the closed ring at the exact intersections.
        linework['reference'] = [5, -10, 5, 20]
        clipped, = photo_areas_at([6, 2], linework)
        self.assertEqual(clipped['level'], 2)
        expected = sh.Polygon(ring).intersection(sh.box(5, -10, 20, 20))
        self.assertEqual(set(map(tuple, clipped['geometry'][0][0])), set(expected.exterior.coords))

    def test_dated_edge_splits_an_existing_county(self):
        outline = list(sh.box(0, 0, 10000, 10000).exterior.coords)
        source = {'coverage': {'lon': 0, 'lat': 0, 'radius': .05}, 'reference': [],
                  'province': [], 'county': self.photo_lines(outline),
                  'datedCounty': [4300, 0, 5100, 6000, 5100, 6000, 4200, 10000]}
        west, = photo_areas_at([1000, 5000], source, 2)
        east, = photo_areas_at([9000, 5000], source, 2)
        first, second = (topo.coords_to_geom(area['geometry']) for area in (west, east))
        self.assertEqual(first.intersection(second).area, 0)
        self.assertTrue(first.union(second).equals(sh.box(0, 0, 10000, 10000)))
        self.assertIn((5100, 6000), first.exterior.coords)

    def test_photo_repairs_only_small_endpoint_gaps_for_the_requested_level(self):
        source = {'coverage': {'lon': 0, 'lat': 0, 'radius': .2}, 'reference': [],
                  'province': [0, 0, 10000, 0, 10000, 0, 10000, 10000,
                               10000, 10000, 0, 10000, 0, 10000, 0, .2],
                  'county': [0, 5000, 10000, 5000]}
        province, = photo_areas_at([2000, 2000], source, 1)
        self.assertEqual(province['level'], 1)
        self.assertTrue(topo.coords_to_geom(province['geometry']).equals(sh.box(0, 0, 10000, 10000)))
        source['province'][-1] = 300
        self.assertEqual(photo_areas_at([2000, 2000], source, 1), [])

    def test_photo_expands_past_crop_edges_for_a_large_province(self):
        outline = list(sh.box(-600000, -600000, 600000, 600000).exterior.coords)
        county = sh.box(175000, -25000, 225000, 25000)
        ring = list(county.exterior.coords)
        linework = {'coverage': {'lon': 0, 'lat': 0, 'radius': .2},
                    'reference': self.photo_lines(outline),
                    'province': [10000, -600000, 10000, 600000],
                    'county': self.photo_lines(ring)}
        chosen = {area['level']: topo.coords_to_geom(area['geometry'])
                  for area in photo_areas_at([200000, 0], linework)}
        self.assertEqual(chosen.keys(), {1, 2})
        self.assertTrue(chosen[1].equals(sh.box(10000, -600000, 600000, 600000)))
        self.assertTrue(chosen[2].equals(county))

    def test_point_catalog_uses_snapshot_membership_without_fitting_or_finding_borders(self):
        with cache.temporary_directory() as tmp:
            root = Path(tmp)
            points = root/'政权归属场'
            points.mkdir()
            meta = dict(encoding='f64x2-u32-i32x2-le', crs='EPSG:3857', interval='[start,end)',
                        codes={'AAA':'Alpha','BBB':'Beta'},
                        polities=[dict(id='Alpha',pointId=1),dict(id='Beta',pointId=2)], coverage=[0,20], count=4)
            import hashlib
            records = [(2,2,2,0,19), (2,2,1,19,20), (5,1,1,0,20), (12,2,2,0,20)]
            (points/'points.bin').write_bytes(b''.join(struct.pack('<ddIii',*p) for p in records))
            meta.update(boundary={},sha256=hashlib.sha256((points/'points.bin').read_bytes()).hexdigest())
            (points/'points.json').write_text(json.dumps(meta))
            counties = root/'省份归属场'
            counties.mkdir()
            # The membership test has no display records. Keep its empty index in memory.
            read_bytes = s.FieldPath.read_bytes
            def fixture_bytes(path):
                return b'' if path.name == 'units.idx' else read_bytes(path)
            raw = b''.join(struct.pack('<ddIii',*p) for p in [(2,2,9,0,20),(1,1,9,0,20)])
            (counties/'points.bin').write_bytes(raw)
            (counties/'points.json').write_text(json.dumps(dict(meta,count=2,sha256=hashlib.sha256(raw).hexdigest())))
            def get(_, path):
                self.assertIn('/footprint/', path)
                x = 0 if path.endswith('AAA') else 10
                return {'rings': [list(sh.box(x,0,x+10,10).exterior.coords)],
                        'components':[{'first':0,'count':1}]}
            with patch.object(s.FieldPath, 'read_bytes', fixture_bytes), \
                    patch.dict(s.os.environ, NOMOS_DATA_DIR=tmp), patch.object(s.Arbitration, 'get', get), \
                    patch.object(topo, 'fit_to_country', side_effect=AssertionError('unexpected border fit')):
                draft = s.Arbitration(dict(pair=['A','B'], codes={'A':'AAA','B':'BBB'}, time=5), None)
            self.assertEqual([(c['from'],c['point']) for c in draft.catalog],
                             [('A',[2,2]),('A',[5,1]),('B',[12,2])])
            self.assertEqual(draft.hit_region(dict(point=[2,2],level=1))['from'],'A')
            self.assertEqual(len(draft.load_counties(dict(point=[2,2],level=1))['counties']),2)
            with patch.object(s.Arbitration,'get',get):
                self.assertEqual(draft.preview({'action':'preview'})['claims'], [])

    def test_separate_peace_keeps_unrelated_edits_and_uses_only_subject_points(self):
        terms = dict(time=49, mode='switch', subject='Russia', exitReason='peace',
                     fromSide='blue', toSide='neutral',
                     factions={'red':['Germany'], 'blue':['Russia', 'XKG']},
                     codes={'Germany':'DEU', 'Russia':'RUS', 'XKG':'XKG'},
                     baseBorders={'Germany':s.poly_to_coords(sh.box(-100, 0, 0, 100))})
        def get(_, path):
            self.assertEqual(path, '/_engine/regions/footprint/RUS')
            return {'rings':[list(sh.box(0,0,100,100).exterior.coords)],
                    'components':[{'first':0,'count':1}]}
        fields = self.fields()
        fields.sources = {(50,50):'Russia'}
        fields.children = {(50,50):[(50,50)]}
        with patch.object(s,'PointFields',return_value=fields), patch.object(s.Arbitration,'get',get), \
                patch.object(topo,'_country_from_polys',side_effect=AssertionError('unexpected repair')):
            draft = s.Arbitration(terms,None)
            peace = draft.preview({'action':'preview'})
            self.assertEqual([(r['from'],r['point']) for r in draft.catalog],[('Russia',[50,50])])
            self.assertEqual(peace['countryBorders'],{})
            self.assertEqual(peace['borders'],[[],[]])
            self.assertTrue(peace['sequence']['shapes']['Russia'])
            self.assertEqual(peace['sequence']['duration'],2)
            self.assertEqual(peace['factions']['blue'],['Russia','XKG'])
            terms['baseBorders']['Russia'] = s.poly_to_coords(sh.box(0,0,50,100))
            terms['pointHistory'] = [dict(owners=[[[50,50],'XKG']],rename={})]
            moved = s.Arbitration(terms,None)
            self.assertEqual(moved.catalog,[])
            self.assertTrue(moved.preview({'action':'preview'})['sequence']['shapes']['Russia'])

    def test_direct_status_quo_signature_needs_no_province_catalog(self):
        frozen = {'Russia': s.poly_to_coords(sh.box(0, 0, 100, 100)),
                  'EuropeanUnion': s.poly_to_coords(sh.box(100, 0, 200, 100))}
        terms = dict(time=529.5, factions={'red': ['Russia'], 'blue': ['EuropeanUnion']},
                     statusQuoOnly=True, baseBorders=frozen)
        with patch.object(s.Arbitration, 'get', side_effect=AssertionError('unexpected source read')):
            session = s.Arbitration(terms, None)
        peace = session.preview({'action': 'preview'})
        self.assertEqual(peace['claims'], [])
        self.assertNotIn('annex', peace)
        self.assertTrue(topo.coords_to_geom(peace['countryBorders']['Russia']).equals(sh.box(0, 0, 100, 100)))
        self.assertEqual(peace['sequence']['steps'][-1]['marks'], [{'shape': 'Russia', 'kind': 'proposal'}])
        self.assertEqual(peace['sequence']['duration'], 3.8)

    def test_distant_province_visible_by_field_without_fetching_boundaries(self):
        draft = self.arbitration(12,self.west,self.east,frontline=[[0,0]],candidateCodes=[])
        with patch.object(s.Arbitration,'get',side_effect=AssertionError('boundary query')):
            self.assertEqual(len(draft.catalog),2)
            self.assertEqual(draft.hit_region(dict(level=1,point=[14000,1200]))['from'],'B')

    def test_terminal_draft_routes_split_and_annexed_provinces_to_point_owners(self):
        changes = [dict(owners=[[[7500,5000],'Split']],rename={}),dict(rename={'B':'A'})]
        draft = self.arbitration(12,self.west,self.east,pointHistory=changes,
                                 factions=dict(red=['A'],blue=['Split']))
        self.assertEqual(draft.hit_region(dict(level=2,point=[14000,1200]))['from'],'A')
        self.assertEqual(draft.hit_region(dict(level=2,point=[7500,5000]))['from'],'Split')
        self.assertEqual(len(draft.load_counties(dict(level=1,point=[2500,5000]))['counties']),1)
        self.assertEqual(len(draft.load_counties(dict(level=1,point=[7500,5000]))['counties']),1)

    def test_dense_survey_alignment_preserves_holes_and_clips_to_frozen_borders(self):
        country = sh.segmentize(sh.box(0,0,10000,10000).difference(sh.box(4000,4000,6000,6000)),20)
        unit = sh.segmentize(sh.box(-.25,-.25,9000,10000.25),20)
        with patch.object(sh,'snap',side_effect=AssertionError('dense all-pairs snap')):
            clipped = topo.fit_to_country(unit,country,None,topo._build_country_index(country),local=True)
        self.assertTrue(clipped.is_valid)
        self.assertTrue(country.covers(clipped))
        self.assertFalse(clipped.covers(sh.Point(5000,5000)))
        self.assertAlmostEqual(clipped.area,86000000.,places=3)

    def test_frontline_country_clip_skips_candidate_inside_a_hole(self):
        country = sh.box(0, 0, 10000, 10000).difference(sh.box(2000, 2000, 8000, 8000))
        lake = sh.box(3000, 3000, 5000, 5000)
        self.assertTrue(topo.fit_to_country(lake,country,country.boundary,topo._build_country_index(country),local=True).is_empty)

    def test_shared_arc_seams_preserve_enclaves_sea_and_wide_gaps(self):
        sea = sh.box(10,30,20,40)
        land = sh.box(0,0,100,100).difference(sea)
        enclave = sh.box(10,10,10.4,20)
        masks = {'country:AAA':land, 'AAA-1-1':land.intersection(sh.box(0,0,40,100)).difference(enclave),
                 'AAA-1-2':sh.box(40.4,0,70,100),'AAA-1-3':sh.box(80,0,100,100),'AAA-1-4':enclave}
        atlas = topo.encode_faces(masks)
        atlas['regions'] = {k:{} for k in masks if k.startswith('AAA-')}
        before = set(atlas['members']['AAA-1-4'])
        changed = topo.close_layer_seams(atlas,['AAA-1'])
        healed = sh.union_all([topo.face_polygon(atlas,f) for f in changed])
        self.assertTrue(healed.equals(sh.box(40,0,40.4,100)))
        self.assertEqual(set(atlas['members']['AAA-1-4']),before)
        self.assertTrue(healed.disjoint(sea))

    def setUp(self):
        self.west = sh.box(0,0,10000,10000)
        self.east = sh.box(10000,0,20000,10000)

    def test_cut(self):
        cut=dict(start=[0,5000],end=[10000,5000],inside=[4000,1200])
        field=lambda bounds,x,y: 1+abs(y-2700)/500
        half=s.cut_county(self.west,cut,field)
        self.assertLess(half.area,self.west.area*.45)
        rest=self.west.difference(half)
        self.assertAlmostEqual(half.area+rest.area,self.west.area,places=4)
        with self.assertRaisesRegex(ValueError,'内部'):
            s.cut_county(self.west,dict(cut,inside=[11000,4000]),field)

    def test_multiscale_cut_replays_and_follows_a_curved_corridor(self):
        county = sh.box(0,0,50000,15000)
        cut = dict(start=[0,7500],end=[50000,7500],inside=[20000,1000])
        flat = lambda bounds,x,y: np.ones_like(x)
        def seam(part):
            return sh.line_merge(part.boundary.intersection(county.difference(part).boundary))
        free = s.cut_county(county,cut,flat)
        reverse = dict(cut,start=cut['end'],end=cut['start'])
        self.assertTrue(free.equals_exact(s.cut_county(county,reverse,flat),0))
        opposite = s.cut_county(county,dict(reverse,inside=[20000,14000]),flat)
        self.assertTrue(opposite.equals(county.difference(free)))
        def sample(line):
            return sh.get_coordinates(sh.line_interpolate_point(line,np.linspace(0,line.length,1001)))
        points = sample(seam(free))
        self.assertGreater(np.ptp(points[:,1]),900)  # Broad turns on a flat field.
        # Remove variation at kilometre scales and compare fine detail between 2 km reaches.
        from scipy.ndimage import gaussian_filter1d
        detail = points[:,1]-gaussian_filter1d(points[:,1],8)
        reaches = np.std(detail[20:980].reshape(-1,40),axis=1)
        quiet,rough = np.quantile(reaches,[.2,.8])
        self.assertGreater(rough,2*quiet)
        self.assertGreater(np.max(reaches),8)

        def distance_to_corridor(x,y):
            return np.abs(y-(7500+2700*np.sin(2*np.pi*x/25000)))
        field = lambda bounds,x,y: 1+distance_to_corridor(x,y)/350
        guided = sample(seam(s.cut_county(county,cut,field)))
        self.assertLess(np.mean(distance_to_corridor(*guided.T)),
                        .25*np.mean(distance_to_corridor(*points.T)))

    def test_cut_avoids_holes_and_preserves_other_components(self):
        hole = sh.box(7500,4000,12500,6000)
        mainland = sh.box(0,0,20000,10000).difference(hole)
        island = sh.box(21000,3000,21700,3300)
        county = mainland.union(island)
        cut = dict(start=[0,5000],end=[20000,5000],inside=[1000,500])
        claim = s.cut_county(county,cut,lambda bounds,x,y: np.ones_like(x))
        rest = county.difference(claim)
        self.assertTrue(claim.is_valid and rest.is_valid)
        self.assertTrue(rest.covers(island))
        self.assertTrue(claim.disjoint(hole.centroid))
        self.assertTrue(claim.union(rest).equals(county))

    def test_broad_bends_use_evidence_even_with_the_same_grid_path(self):
        # Both solves start on exactly the same straight path and use the same random proposals.
        arc = np.linspace(0,30000,601)
        path = np.column_stack((arc,np.zeros_like(arc)))
        normals = np.tile([0.,1.],(len(arc),1))
        control = np.arange(0,len(arc),100)
        def bends(sign):
            def field(points):
                trough = sign*1200*np.sin(np.pi*points[...,0]/10000)
                return 1+abs(points[...,1]-trough)/100
            return s.bend_offsets(path,normals,arc,control,np.full_like(arc,5000),
                                  np.random.default_rng(47),field)
        north,south = bends(1),bends(-1)
        ideal = 1200*np.sin(np.pi*arc/10000)
        self.assertLess(np.mean(abs(north-ideal)),250)
        self.assertLess(np.mean(abs(south+ideal)),250)
        np.testing.assert_array_equal(north[[0,-1]],[0,0])

    def fields(self):
        from types import SimpleNamespace
        a,b,c = (2500,5000),(7500,5000),(14000,1200)
        art = {(1,a):self.west,(2,a):sh.box(0,0,5000,10000),(2,b):sh.box(5000,0,10000,10000),
               (1,c):self.east,(2,c):self.east}
        return SimpleNamespace(codes={'AAA':'A','BBB':'B'},sources={a:'A',c:'B'},
                               children={a:[a,b],c:[c]},parent=lambda p:a if p==b else p,
                               render=lambda k,_:art[k],parts=lambda k,_:s.poly_to_coords(art[k]),import_draft=lambda *_:{})

    def arbitration(self,time,west,east,**kwargs):
        borders={'A':s.poly_to_coords(west),'B':s.poly_to_coords(east)}
        terms=dict(time=time,pair=['A','B'],baseBorders=borders,codes={'A':'AAA','B':'BBB'},**kwargs)
        with patch.object(s,'PointFields',return_value=self.fields()):
            return s.Arbitration(terms,'')

    def test_edits_never_overlay_country_artwork(self):
        with patch.object(sh,'union_all',side_effect=AssertionError('polygon dissolve')), \
             patch.object(sh,'union',side_effect=AssertionError('polygon merge')), \
             patch.object(sh,'difference',side_effect=AssertionError('polygon subtraction')):
            a=self.arbitration(12,self.west,self.east)
            scope=dict(level=1,point=[2500,5000])
            start=a.preview(dict(action='preview',edits=[scope]))
            changed=a.preview(dict(action='preview',province=scope,edits=[dict(level=2,point=[7500,5000])],
                                   currentClaims=start['claims'],editMode='remove'))
            self.assertEqual(changed['pointOwners'],[[[2500,5000],'B']])
            self.assertEqual(len(changed['countryBorders']['B']),2)
            self.assertEqual(len(a.preview({'action':'annex','from':'B','to':'A'})['countryBorders']['A']),2)
            with patch.object(s,'PointFields',return_value=self.fields()):
                split=s.handle_political_event(dict(action='split_country',country='A',code='AAA',
                    newId='D',regions=[dict(level=2,point=[7500,5000])]),None)
                self.assertEqual(split['pointOwners'],[[[7500,5000],'D']])

    def test_draft(self):
        a=self.arbitration(12,self.west,self.east)
        for level in (1, 2):
            result=a.preview(dict(action='preview',edits=[dict(point=[2500,5000],level=level)]))
            self.assertEqual([(c['level'],c['from'],c['to']) for c in result['claims']],[(level,'A','B')])
            self.assertNotIn('region',result['claims'][0])
            self.assertNotIn('budget',result)
            self.assertNotIn('spent',result)
        annex=a.preview({'action':'annex','from':'B','to':'A'})
        self.assertFalse(annex['borders'][1])

    def test_county_removal_stays_with_the_selected_province_source(self):
        a=self.arbitration(156.5,self.west,self.east)
        scope=dict(level=1,point=[2500,5000])
        county=dict(level=2,point=[7500,5000])
        start=a.preview(dict(action='preview',edits=[scope]))
        with patch.object(s.Arbitration,'get',side_effect=AssertionError('national layer requested')):
            result=a.preview(dict(action='preview',province=scope,edits=[county],
                                  editMode='remove',currentClaims=start['claims']))
        self.assertEqual(result['claims'][0]['excludedPoints'],[county['point']])
        self.assertNotIn('excludedPoints',start['claims'][0])
        self.assertNotIn('to',a.hit_region(dict(county,currentClaims=result['claims'])))
        self.assertEqual(a.hit_region(dict(county,currentClaims=start['claims']))['to'],'B')
        self.assertEqual(result['pointOwners'],[[[2500,5000],'B']])
        with self.assertRaisesRegex(ValueError,'已撤回'):
            a.preview(dict(action='preview',province=scope,edits=[county],
                           editMode='remove',currentClaims=result['claims']))

    def test_scoped_county_add_keeps_existing_islets_without_attaching_more(self):
        a=self.arbitration(12,self.west,self.east)
        island={'from':'A','to':'B','point':[22,45],'name':'沿岸岛屿','level':2,
                'legacyAttachment':True,'geometry':s.poly_to_coords(sh.box(10,10,30,55))}
        result=a.preview(dict(action='preview',currentClaims=[island],province=dict(point=[2500,5000],level=1),
                              edits=[dict(point=[7500,5000],level=2)]))
        self.assertEqual(len(result['claims']),2)
        self.assertEqual(result['claims'][0],island)
        self.assertEqual(result['pointOwners'],[[[7500,5000],'B']])

    def test_batched_edit_rejects_non_field_and_wrong_group_without_partial_commit(self):
        a=self.arbitration(12,self.west,self.east)
        rows=[]
        for p in [[7400,5000],[14000,1200]]:
            with self.assertRaises(ValueError):
                a.preview(dict(action='preview',currentClaims=rows,province=dict(point=[2500,5000],level=1),
                               edits=[dict(point=[7500,5000],level=2),dict(point=p,level=2)]))
            self.assertEqual(rows,[])
        self.assertEqual(a.hit_region(dict(point=[7400,5000],level=2))['point'],[7500,5000])

    def test_all_invalid_points_reported_before_mutating_a_draft(self):
        a=self.arbitration(12,self.west,self.east)
        edits=[dict(point=[2400,5100],level=1),dict(point=[7400,5000],level=2)]
        with self.assertRaisesRegex(ValueError,'最近候选') as error:
            a.preview(dict(action='preview',edits=edits))
        suggestions=json.loads(str(error.exception).split('为 ',1)[1])
        self.assertEqual([p['index'] for p in suggestions],[0,1])
        self.assertEqual(suggestions[1]['provincePoint'],[2500,5000])
        self.assertEqual(a.ledger.suggestions(edits)[1]['point'],[7500,5000])

    def test_award_animation_uses_the_county_field_cut(self):
        a=self.arbitration(49,self.west,self.east)
        a.evidence=lambda bounds,x,y: 1+abs(y-2700)/500
        cut=dict(start=[10000,5000],end=[20000,5000],inside=[14000,1200])
        item=dict(point=[14000,1200],level=2)
        full=a.preview(dict(action='preview',edits=[item]))
        result=a.preview(dict(action='preview',currentClaims=full['claims'],editParcel=dict(item,cut=cut)))
        sequence=result['sequence']
        self.assertEqual((sequence['ratify'],sequence['duration']),(6,9.8))
        self.assertTrue(sequence['shapes']['cutlines'])
        self.assertLess(min(y for path in sequence['shapes']['cutlines'] for x,y in path),3500)
        award=topo.coords_to_geom(result['claims'][0]['geometry'])
        self.assertEqual(len(result['claims']),1)
        self.assertTrue(award.covers(sh.Point(14000,1200)))
        self.assertTrue(topo.coords_to_geom(result['countryBorders']['B']).covers(sh.Point(14000,8800)))
        self.assertLess(award.symmetric_difference(topo.coords_to_geom(result['borders'][0]).difference(self.west)).area,.01)
        cleared=a.preview(dict(action='preview',currentClaims=result['claims'],
                               editParcel=dict(point=[14000,1200],level=2,remove=True,removeCut=True)))
        self.assertEqual(cleared['claims'],[])
        self.assertTrue(topo.coords_to_geom(cleared['countryBorders']['B']).equals(self.east))

    def test_pick_county_by_point_even_when_display_is_outside(self):
        a=self.arbitration(12,self.west,self.east)
        a.ledger.shapes[2,(2500,5000)]=s.poly_to_coords(sh.box(1,1,10,10))
        with patch.object(topo,'fit_to_country',side_effect=AssertionError('boundary fit')):
            item = dict(level=2,point=[2500,5000])
            p=a.preview(dict(action='preview',edits=[item]))
            self.assertEqual(a.hit_region(dict(item,currentClaims=p['claims']))['to'],'B')
            self.assertNotIn('to',a.hit_region(dict(point=[7500,5000],level=2,currentClaims=p['claims'])))

    def test_consecutive_edits_do_not_move_siblings_with_overlapping_artwork(self):
        a=self.arbitration(12,self.west,self.east)
        a.ledger.shapes[2,(2500,5000)]=s.poly_to_coords(sh.box(0,0,5001,10000))
        left,right = [dict(level=2,point=[x,5000]) for x in (2500,7500)]
        one=a.preview(dict(action='preview',edits=[left]))
        both=a.preview(dict(action='preview',currentClaims=one['claims'],edits=[right]))
        result=a.preview(dict(action='preview',currentClaims=both['claims'],edits=[right],editMode='remove'))
        self.assertEqual(result['claims'],one['claims'])
        self.assertEqual(len(both['claims']),2)

    def test_province_supersedes_county_then_only_clicked_county_is_returned(self):
        a=self.arbitration(12,self.west,self.east)
        province,county=[dict(point=[2500,5000],level=level) for level in (1,2)]
        c=a.preview(dict(action='preview',editParcel=county))
        p=a.preview(dict(action='preview',editParcel=province,currentClaims=c['claims']))
        self.assertEqual([r['level'] for r in p['claims']],[1])
        result=a.preview(dict(action='preview',editParcel=dict(county,remove=True),currentClaims=p['claims']))
        row=a.load_counties(province,result['claims'])['province']
        self.assertEqual(row['awards'],[{'to':'B','points':1}])
        self.assertNotIn('to',row)
        self.assertTrue(topo.coords_to_geom(result['countryBorders']['A']).equals(sh.box(0,0,5000,10000)))

    def test_replace_province_does_not_touch_another_group(self):
        a=self.arbitration(12,self.west,self.east)
        p,c=dict(level=1,point=[2500,5000]),dict(level=2,point=[14000,1200])
        draft=a.preview(dict(action='preview',edits=[p,c]))
        changed=a.preview(dict(action='preview',edits=[],editMode='replace_province',province=p,currentClaims=draft['claims']))
        self.assertEqual(changed['claims'],draft['claims'][1:])
        self.assertEqual(len(draft['claims']),2)

    def test_split_country_replays_the_selected_official_points(self):
        cmd=dict(action='split_country',country='A',code='AAA',newId='B',
                 baseBorders={'A':s.poly_to_coords(self.west)},regions=[dict(level=2,point=[7500,5000])])
        with patch.object(s,'PointFields',return_value=self.fields()):
            result=s.handle_political_event(cmd,None)
            self.assertEqual(result['pointOwners'],[[[7500,5000],'B']])
            self.assertTrue(topo.coords_to_geom(result['countryBorders']['B']).equals(sh.box(5000,0,10000,10000)))
            with self.assertRaises(ValueError):
                s.handle_political_event(dict(cmd,regions=[dict(level=2,point=[6000,5000])]),None)

    def test_whole_transfer_preserves_hole_islet_and_overlap_without_admin_lookup(self):
        country = self.west.difference(sh.box(1000,1000,2000,2000))
        island = sh.box(21000,500,22000,1500)
        other = sh.box(9000,0,20000,10000)
        base = dict(A=s.poly_to_coords(country),B=s.poly_to_coords(other),C=s.poly_to_coords(island))
        with patch.object(s,'fetch_json',side_effect=AssertionError('unexpected source lookup')):
            annex = s.whole_transfer(dict(sources=['B'],to='A',baseBorders=base),None)
            self.assertEqual(set(annex['highlights']),{'B'})
            self.assertTrue(topo.coords_to_geom(annex['merged']).equals(country.union(other)))
            merged = s.whole_transfer(dict(sources=['A','B','C'],to='D',merge=True,baseBorders=base),None)
            self.assertEqual(set(merged['highlights']),set(base))
            self.assertTrue(topo.coords_to_geom(merged['merged']).equals(country.union(other).union(island)))
            for sources in [['B','B'],['B','D'],['B','C']]:
                with self.assertRaises(ValueError):
                    s.whole_transfer(dict(sources=sources,to='D',merge=True,baseBorders=dict(base,C=[])),None)

    def test_two_counties_join_the_recipient(self):
        a=self.arbitration(12,self.west,self.east)
        result=a.preview(dict(action='preview',edits=[dict(point=[x,5000],level=2) for x in [2500,7500]]))
        self.assertEqual(len(result['claims']),2)
        self.assertEqual(result['countryBorders']['A'],[])
        self.assertTrue(topo.coords_to_geom(result['countryBorders']['B']).equals(self.west.union(self.east)))

    def test_two_local_atlas_cuts_share_edges_with_the_untouched_neighbour(self):
        far = sh.box(30000,0,40000,10000)
        atlas = topo.encode_faces({'A':self.west,'B':self.east,'county':self.west,'island':far})
        atlas.update(seams={}, highlights={})
        far_face = atlas['members']['island'][0]
        unchanged = atlas['faces'][far_face]
        cuts = [dict(key=f'cut:{i}', region='county', owners={'A':'A','B':'B'},
                     before=[] if i==0 else [('A','B',['cut:0'])],
                     cut=dict(start=[0,y],end=[10000,y],inside=[1200,inside]), **{'from':'A'})
                for i,(y,inside) in enumerate([(4000,1000),(7100,9000)])]
        topo.refine_cuts(atlas, cuts, '', lambda bounds,x,y: np.ones_like(x))
        self.assertIs(atlas['faces'][far_face], unchanged)
        one,two = (set(atlas['members'][key]) for key in ('cut:0','cut:1'))
        self.assertTrue(one and two and one.isdisjoint(two))
        self.assertTrue(all(atlas['seams'][key] for key in ('cut:0','cut:1')))
        east = atlas['members']['B'][0]
        self.assertTrue(topo.face_polygon(atlas,east).equals(self.east))
        for faces in (one,two):
            refs = {r for f in faces for r in atlas['faces'][f]}
            self.assertTrue(any(-r in refs for r in atlas['faces'][east]))
        county = sh.union_all([topo.face_polygon(atlas,f) for f in atlas['members']['county']])
        self.assertTrue(county.equals(self.west))

    def test_concave_serrated_cut_absorbs_perimeter_slivers(self):
        # Serrated polygon with deep inward coves along east/north edges so a chord across vertices grazes boundary points.
        pts = [
            (0, 0), (4500, 0), (4800, 2200), (5300, 300), (10000, 0),
            (10000, 3500), (8800, 4200), (10000, 5000), (10000, 10000),
            (5400, 10000), (5000, 8200), (4600, 10000), (0, 10000)
        ]
        county = sh.Polygon(pts)
        flat = lambda bounds, x, y: np.ones_like(x)
        cut = dict(start=[4780, 9950], end=[4920, 150], inside=[2000, 5000])
        west_part = s.cut_county(county, cut, flat)
        self.assertTrue(west_part.is_valid and west_part.area > county.area * 0.25)
        self.assertTrue(west_part.contains(sh.Point(cut['inside'])))
        reverse_part = s.cut_county(county, dict(cut, start=cut['end'], end=cut['start']), flat)
        self.assertTrue(west_part.equals_exact(reverse_part, 1e-6))


    def test_punch_nested_enclaves_disjoint_and_preserves_area(self):
        outer = sh.box(0, 0, 1000, 1000)
        inner1 = sh.box(100, 100, 300, 300)
        inner2 = sh.box(600, 600, 850, 850)
        punched = topo.punch_nested_enclaves([outer, inner1, inner2])
        self.assertEqual(len(punched), 3)
        self.assertEqual(len(punched[0].interiors), 2)
        for i in range(3):
            for j in range(i + 1, 3):
                self.assertLessEqual(punched[i].intersection(punched[j]).area, 1e-6)
        self.assertAlmostEqual(sum(g.area for g in punched), outer.area, places=3)


if __name__=='__main__':
    with cache.tool_environment():
        unittest.main()
