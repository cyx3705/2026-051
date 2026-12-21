"""Point-field identity for modern settlement drafts. No polygon queries."""
from collections import defaultdict
import hashlib
import json
import math
import os
from pathlib import Path
import struct
import subprocess

import shapely as sh
import numpy as np
from scipy.spatial import cKDTree


def read_points(root, name):
    folder = root/name
    meta = json.loads((folder/'points.json').read_bytes())
    if (meta['encoding'], meta['crs'], meta['interval']) != ('f64x2-u32-i32x2-le', 'EPSG:3857', '[start,end)'):
        raise ValueError(name+' 格式不支持')
    raw = (folder/'points.bin').read_bytes()
    if hashlib.sha256(raw).hexdigest() != meta['sha256']:
        raise ValueError(name+' 摘要不符')
    data = np.frombuffer(raw, [('xy','<f8',2), ('id','<u4'), ('start','<i4'), ('end','<i4')])
    if len(data) != meta['count']:
        raise ValueError(name+' 数量不符')
    day = meta['coverage'][1]-1
    return meta, data[(data['start'] <= day) & (day < data['end'])]


def snapshot(initial):
    state = [initial['time'], initial.get('factions'), initial.get('baseBorders', {})]
    return hashlib.sha256(json.dumps(state,sort_keys=True,separators=(',',':')).encode()).hexdigest()


def director_folder(core):
    runtime = Path(os.environ.get('NOMOS_RUNTIME_DIR') or core/'b-code-图引擎/runtime')
    return Path(os.environ.get('NOMOS_BATTLE_RUNTIME_DIR') or runtime/'modules/battle')/'director'


def display_parts(raw):
    count = struct.unpack_from('<I',raw,32)[0]
    r = 36+24*count
    nr,nt = struct.unpack_from('<II',raw,r)
    edges = np.frombuffer(raw,'<u4',nr,r+8)
    coords = np.frombuffer(raw,'<f4',nt*2,r+8+4*nr).reshape(-1,2)
    offsets = np.r_[0,edges.cumsum()].astype(int)
    for i in range(count):
        a,k = struct.unpack_from('<II',raw,36+24*i+16)
        rings = []
        for t in range(a,a+k):
            ring = coords[offsets[t]:offsets[t+1]].tolist()
            if ring and ring[0]!=ring[-1]:
                ring.append(ring[0])
            rings.append(ring)
        yield rings


class PointFields:
    """A polity witness names a group of county witnesses, or one standalone unit."""
    def __init__(self, root):
        pm, provinces = read_points(root, '省份归属场')
        meta, polities = read_points(root, '政权归属场')
        if pm['coverage'] != meta['coverage'] or pm['boundary'] != meta['boundary']:
            raise ValueError('省份与政权点场快照不一致')
        self.bindings = None
        self.artwork = {}
        self.directory = root/'省份归属场/cache'
        index = (self.directory/'units.idx').read_bytes()
        self.revision = hashlib.sha256((pm['sha256']+meta['sha256']).encode()+index).hexdigest()
        self.offsets = index.decode('ascii').splitlines()
        self.render_key = 'point-render-v2-'+self.revision+'.bin'
        self.codes = meta['codes']
        ids = {r['pointId']:r['id'] for r in meta['polities']}
        self.ids = ids
        self.groups = {tuple(xy):int(g) for xy,g,*_ in provinces}
        self.parents = {}
        self.children = defaultdict(list)
        self.sources = {}
        for xy,h,*_ in polities:
            p = tuple(xy)
            group = self.groups.get(p,p)
            if group in self.parents:
                raise ValueError('省份政权点存在冲突')
            self.parents[group] = p
            self.sources[p] = ids[int(h)]
            if p not in self.groups:
                self.children[p].append(p)
        for p,g in self.groups.items():
            parent = self.parents.get(g)
            if parent is not None:
                self.children[parent].append(p)

    def load_bindings(self, core):
        """Resolve display artwork only after the award has been decided."""
        if self.bindings is None:
            script = """import {diskStore} from './b-缓存库/index.mjs';
                const bytes = await diskStore('territory.atlas','051').read(process.argv[1]);
                if (bytes) process.stdout.write(bytes);"""
            blob = subprocess.run(['node','--input-type=module','-e',script,
                                   self.render_key], cwd=core,
                                  stdout=subprocess.PIPE,check=True,
                                  creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout
            if not blob or hashlib.sha256(blob[32:]).digest()!=blob[:32]:
                raise ValueError('点场绘图索引缺失或损坏，请离线生成')
            data = json.loads(blob[32:])
            if data['revision']!=self.revision:
                raise ValueError('点场绘图索引已过期')
            self.bindings = {(l,(x,y)):idx for records in data['bindings'].values() for l,x,y,idx in records}
    def parts(self, key, core):
        if key in self.artwork:
            return self.artwork[key]
        self.load_bindings(core)
        if key not in self.bindings:
            return []
        lev,iso,pos,size = self.offsets[self.bindings[key]].split()
        if int(lev)!=key[0]:
            raise ValueError('绘图记录层级不一致')
        with (self.directory/'units.bin').open('rb') as f:
            f.seek(int(pos))
            parts = list(display_parts(f.read(int(size))))
        self.artwork[key] = parts
        return parts

    def render(self, key, core):
        parts = self.parts(key,core)
        if not parts:
            raise ValueError('该归属点缺少唯一绘图记录 '+str(key))
        polys = [sh.Polygon(p[0],p[1:]) for p in parts]
        return polys[0] if len(polys)==1 else sh.multipolygons(polys)

    def parent(self, point):
        return self.parents.get(self.groups.get(point,point))

    def import_draft(self, initial, core):
        path = director_folder(core)/'current.nomos.point-import.json'
        if not path.is_file():
            path = director_folder(core)/'current.nomos.point-owners.json'
        if not path.is_file():
            return {}
        data = json.loads(path.read_bytes())
        if initial.get('exitReason') or initial.get('mode')=='switch' or data.get('snapshot') != snapshot(initial):
            return {}
        if data.get('version') != 1 or data.get('revision') != self.revision:
            raise ValueError('旧草案与正式归属点版本不符')
        return data


class PointLedger:
    def __init__(self, fields, factions, codes, overlay, subject=None):
        self.fields = fields
        self.factions = factions
        self.owners = {}
        self.parents = {}
        by_parent = defaultdict(list)
        self.tables = {}
        self.imported = overlay.get('claims',[])
        self.migrated = bool(overlay.get('owners'))
        self.shapes = {(l,tuple(p)):g for l,p,g in overlay.get('shapes',[])}

        history = [(dict((tuple(p),owner) for p,owner in step.get('owners',[])),step['rename'])
                   for step in overlay.get('history',[])]
        participants = factions['red'] + factions['blue']
        sources = {fields.codes.get(code,owner):owner for owner,code in codes.items()
                   if owner in participants and fields.codes.get(code,owner) not in participants}
        # A breakaway may share the original ISO code. Replay its assignments
        # against the original polity, never grant it all of the parent's points.
        if history:
            for assigned,rename in history:
                for owner in (*assigned.values(), *rename.values()):
                    if owner in codes and fields.codes.get(codes[owner])!=owner:
                        sources.pop(fields.codes.get(codes[owner]),None)
        overrides = {(level,tuple(xy)):owner for level,xy,owner in overlay.get('owners',[])}
        for p,source in fields.sources.items():
            owner = overrides.get((1,p), sources.get(source,source))
            for q in fields.children[p]:
                who = overrides.get((2,q),owner)
                for assigned,rename in history:
                    who = assigned.get(q,who)
                    who = rename.get(who,who)
                if who not in participants or subject and who != subject:
                    continue
                self.owners[2,q] = who
                self.parents[q] = p
                by_parent[p,who].append(q)
        for (p,owner),children in by_parent.items():
            # A split province has a separate anchor for each owner. Use an
            # actual field point in that share, never a centroid or a snapped edge.
            anchor = p if p in children else min(children)
            self.owners[1,anchor] = owner
            for child in children:
                self.parents[child] = anchor
        self.children = defaultdict(list)
        for q,p in self.parents.items():
            self.children[p].append(q)
        for level in (1,2):
            keys = [p for l,p in self.owners if l == level]
            if keys:
                self.tables[level] = keys,cKDTree(keys)
        for row in self.imported:
            if row.get('legacyAttachment'):
                continue
            k = row['level'],tuple(row['point'])
            if self.owners.get(k) != row['from'] or row['to'] not in participants or row['to']==row['from']:
                raise ValueError('迁移记录与冻结点归属不一致 '+str(k))
            self.shapes[k] = row['geometry']

    def select(self, selection, suggest=False):
        level = selection.get('level')
        point = selection.get('point')
        if level not in (1,2) or not isinstance(point,list) or len(point)!=2 or not all(
                isinstance(x,(int,float)) and math.isfinite(x) for x in point):
            raise ValueError('选区需要正式归属点和层级 1 或 2')
        p = tuple(point)
        if (level,p) not in self.owners:
            if level not in self.tables:
                raise ValueError('当前范围没有归属点')
            keys,tree = self.tables[level]
            distance,i = tree.query(p)
            # Accept integer-metre serialization of a returned point. A click
            # elsewhere must be resolved visibly before a destructive edit.
            if not suggest and (distance > .71 or not all(round(v)==x for v,x in zip(keys[i],p))):
                raise ValueError('请使用省县列表的正式点，最近候选为 '+str(list(map(float,keys[i]))))
            p = keys[i]
        return level,p

    def photo_plan(self, edits, core):
        """Recover legacy artwork IDs from exact source vertices. Never use containment or an interior guess."""
        fields = self.fields
        fields.load_bindings(core)
        rows, probes = [], defaultdict(set)
        for i, edit in enumerate(edits):
            level = edit['level']
            to = fields.codes.get(edit['destination'],edit['destination'])
            row = dict(index=i,level=level,to=to)
            rows.append(row)
            if not level:
                row.update(source=fields.codes.get(edit['source'],edit['source']),status='whole_country')
                continue
            # A photo may simplify rings. A vertex shared by two units is
            # insufficient evidence. Require a unique match across the samples.
            pts = np.ascontiguousarray(edit['samples'],dtype='<f4').view('<u8').ravel()
            for vertex in set(pts):
                probes[int(vertex)].add(i)
        votes = [defaultdict(int) for _ in rows]
        sizes = {}
        keys = np.array(sorted(probes),dtype='<u8')
        if len(keys):
            with (fields.directory/'units.bin').open('rb') as stream:
                for key, idx in fields.bindings.items():
                    if key not in self.owners:
                        continue
                    lev,iso,pos,size = fields.offsets[idx].split()
                    stream.seek(int(pos))
                    raw = stream.read(int(size))
                    r = 36+24*struct.unpack_from('<I',raw,32)[0]
                    nr,nt = struct.unpack_from('<II',raw,r)
                    sizes[key] = nt
                    vertices = np.frombuffer(raw,'<u8',nt,r+8+4*nr)
                    positions = np.searchsorted(keys,vertices)
                    hits = vertices[keys[np.minimum(positions,len(keys)-1)]==vertices]
                    for v in set(hits):
                        for i in probes[int(v)]:
                            votes[i][key] += 1
        participants = self.factions['red']+self.factions['blue']
        for i,row in enumerate(rows):
            if row.get('status'):
                continue
            # Partial and ambiguous records stay visible and cannot be submitted.
            count = len(set(map(tuple,edits[i]['samples'])))
            matches = [k for k,n in votes[i].items() if n==count and count>=3]
            exact = [k for k in matches if sizes[k]==edits[i].get('vertexCount')]
            matches = exact or matches
            same = [k for k in matches if k[0]==row['level']]
            if len(same or matches)!=1:
                row.update(status='unresolved')
                continue
            key, = same or matches
            owner = self.owners[key]
            row.update(point=list(key[1]), level=key[0], originalLevel=row['level'], **{'from':owner})
            if key[0]==2:
                row.update(provincePoint=list(self.parent(key)))
            row['status'] = ('unavailable' if row['to'] not in participants else
                             'return' if row['to']==owner else 'award')
        return rows

    def suggestions(self, selections):
        result = []
        for i, selection in enumerate(selections):
            key = self.select(selection, suggest=True)
            row = self.row(key)
            row.update(index=i, requested=selection['point'], exact=tuple(selection['point'])==key[1],
                       distance3857=math.dist(selection['point'],key[1]))
            result.append(row)
        return result

    def parent(self,key):
        level,p = key
        return self.parents[p] if level==2 else p

    def members(self,key):
        level,p = key
        return self.children[p] if level==1 else [p]

    def row(self,key):
        level,p = key
        owner = self.owners[key]
        recipients = self.factions["blue" if owner in self.factions["red"] else "red"]
        members = self.members(key)
        xs,ys = zip(*members)
        row = dict(point=list(p),fromPoint=True,level=level,name='省' if level==1 else '县',
                   bounds=[min(xs),min(ys),max(xs),max(ys)],bordersRecipients=recipients,**{'from':owner})
        if level == 2:
            row['provincePoint'] = list(self.parent(key))
        else:
            row['countyCount'] = len(members)
        if key in self.shapes:
            row['area'] = sum(sh.Polygon(r[0],r[1:]).area for r in self.shapes[key])
        return row

    def awarded(self,claims):
        awards = {}
        for claim in claims:
            if claim.get('legacyAttachment'):
                continue
            key = self.select(claim)
            excluded = set(map(tuple,claim.get('excludedPoints',[])))
            for member in self.members(key):
                if member not in excluded:
                    awards[member] = claim['to']
        return awards

    def review(self,key,awards):
        row = self.row(key)
        members = self.members(key)
        totals = defaultdict(int)
        for p in members:
            if p in awards:
                totals[awards[p]] += 1
        if totals:
            row['awards'] = [dict(to=to,points=count) for to,count in totals.items()]
            if len(totals)==1 and sum(totals.values())==len(members):
                row['to'] = next(iter(totals))
                if 'area' in row:
                    row['awards'][0]['area'] = row['area']
        return row

    def edit(self,cmd):
        # Set arithmetic over immutable witness keys. Geometry is materialized
        # by the renderer only after the complete edit has been validated.
        rows = [dict(c) for c in cmd.get('currentClaims',[])]
        edits = list(cmd.get('edits',[]))
        single = cmd.get('editParcel')
        if single:
            edits.append(single)
        mode = cmd.get('editMode','add')
        if mode not in ('add','remove','replace','replace_province'):
            raise ValueError('无效的草案编辑模式')
        selections = ([cmd['province']] if cmd.get('province') else []) + edits
        invalid = []
        for index, selection in enumerate(selections):
            try:
                self.select(selection)
            except ValueError:
                suggestion = self.suggestions([selection])[0]
                invalid.append(dict(index=index,level=selection['level'],requested=selection['point'],
                                    point=suggestion['point'],owner=suggestion['from'],
                                    provincePoint=suggestion.get('provincePoint')))
        if invalid:
            raise ValueError('请使用省县列表的正式点，最近候选为 '+json.dumps(invalid,separators=(',',':')))
        scope = self.select(cmd['province']) if cmd.get('province') else None
        if scope and scope[0]!=1 or mode=='replace_province' and not scope:
            raise ValueError('请选择上级省份点')
        if mode=='replace':
            rows = [c for c in rows if c['level']==2 and not c.get('legacyAttachment')]
        if mode=='replace_province':
            rows = [c for c in rows if c.get('legacyAttachment') or self.parent(self.select(c))!=scope[1]]
        for edit in edits:
            key = self.select(edit)
            level,p = key
            owner = self.owners[key]
            parent = self.parent(key)
            if scope and (level!=2 or parent!=scope[1]):
                raise ValueError('县点的省份归属与指定省点不一致')
            remove = mode=='remove' or edit.get('remove')
            if remove and not edit.get('removeCut') and self.awarded(rows).keys().isdisjoint(self.members(key)):
                raise ValueError('该选区未被认领或已撤回 '+str(list(p)))
            recipient = edit.get('to')
            opponents = self.factions['blue' if owner in self.factions['red'] else 'red']
            if (edit.get('cut') or edit.get('removeCut')) and level!=2:
                raise ValueError('只能分割县')
            if not recipient:
                recipient = opponents[0]
            if not remove and (recipient==owner or recipient not in self.factions['red']+self.factions['blue']):
                raise ValueError('接收国必须是其他参战国')
            keep = []
            excluded = []
            for claim in rows:
                if claim.get('legacyAttachment'):
                    keep.append(claim)
                    continue
                other = self.select(claim)
                if self.parent(other)!=parent:
                    keep.append(claim)
                elif level==1:
                    if mode=='replace' and other[0]==2:
                        keep.append(claim)
                        excluded.append(list(other[1]))
                elif other[0]==1:
                    if edit.get('removeCut'):
                        keep.append(claim)
                        continue
                    skip = set(map(tuple,claim.get('excludedPoints',[])))
                    skip.add(p)
                    if len(skip)<len(self.members(other)):
                        keep.append({**claim,'excludedPoints':list(map(list,sorted(skip))),'geometry':None})
                elif other!=key or edit.get('removeCut') and not claim.get('cut'):
                    keep.append(claim)
            rows = keep
            if not remove:
                if len(excluded)==len(self.members(key)):
                    continue
                row = dict(level=level,point=list(p),name='省' if level==1 else '县',to=recipient,**{'from':owner})
                if excluded:
                    row['excludedPoints'] = excluded
                if edit.get('cut'):
                    row['cut'] = edit['cut']
                rows.append(row)
        return rows
