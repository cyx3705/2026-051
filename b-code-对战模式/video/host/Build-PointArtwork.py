"""Offline linkage of a released point snapshot to its display records.

Run with the validated 050 build job name (the parent of topology).
The live settlement worker never opens compiler staging.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

import numpy as np

from Settlement import CORE_ROOT, FieldPath, cache
from settlement_points import PointFields


def bindings(fields, graph):
    sys.path.insert(0, str(CORE_ROOT/'b-算子库/src'))
    from offline import vector
    # Match the source directory to the deployed byte ranges before publishing.
    directory = (graph/'units.txt').read_text(encoding='ascii').splitlines()
    keys = {}
    for i,(key,line,record) in enumerate(zip(vector('jurisdictionLines',graph,unit_keys=True),
                                             directory,fields.offsets,strict=True)):
        level,owner,label = key
        l,o,start,size = map(int,line.split())
        tier,iso,offset,length = record.split()
        if ((l,o)!=(level,owner) or (l,start,size)!=(int(tier),int(offset),int(length))
                or fields.ids[owner]!=fields.codes[iso]):
            raise ValueError('编译目录与正式点场不一致 '+str(i))
        keys[key] = i
    nodes = np.fromfile(graph/'seeds.bin','<f8').reshape(-1,2)
    positions = {tuple(xy):i for i,xy in enumerate(nodes)}
    state = np.memmap(graph/'states.bin',mode='r',dtype='<u4').reshape(-1,len(nodes),3)[-1]
    result = {1:[],2:[]}
    for parent,source in fields.sources.items():
        for level,points in [(1,[parent]),(2,fields.children[parent])]:
            for xy in points:
                face,group,owner = map(int,state[positions[xy]])
                if fields.ids[owner]!=source or group!=fields.groups.get(xy,0):
                    raise ValueError('编译点归属与正式数据不一致')
                # Same key convention as jurisdictionLines. Invisible units
                # keep their point identity but have no display record.
                label = group if level==1 and group else face+len(nodes)
                index = keys.get((level,owner,label))
                if index is not None:
                    result[level].append([level,*xy,index])
    return result


def build(job):
    data = Path(os.environ.get('NOMOS_DATA_DIR') or CORE_ROOT/'b-Data')
    folder = cache.workspace(data)
    if not job or Path(job).name!=job or job in ('.','..'):
        raise ValueError('请指定已验证的编译任务名')
    graph = cache.require_workspace(folder/job)/'topology'
    fields = PointFields(FieldPath(data))
    rows = bindings(fields,graph)
    body = json.dumps(dict(revision=fields.revision,bindings=rows),separators=(',',':')).encode()
    script = """import {diskStore} from './b-缓存库/index.mjs';
        import fs from 'node:fs';
        const bytes=fs.readFileSync(0),store=diskStore('territory.atlas','051');
        await store.write(process.argv[1],bytes.subarray(0,32),bytes.subarray(32));
        if (!bytes.equals(await store.read(process.argv[1]))) throw Error('点场绘图索引写入失败');"""
    subprocess.run(['node','--input-type=module','-e',script,fields.render_key],cwd=CORE_ROOT,
                   input=hashlib.sha256(body).digest()+body,check=True)
    print(fields.revision,len(rows[1]),len(rows[2]))


if __name__=='__main__':
    with cache.tool_environment(), cache.job_lease('battle-point-render'):
        build(sys.argv[1])
