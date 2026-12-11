#!/usr/bin/env python3
"""Turns the OpenStreetMap export of Rădăuți (data/radauti.osm) into data/radauti.json,
a compact file the game loads: roads, buildings, areas, water, trees and named places.

Coordinates are in metres, with the origin at the Orthodox Cathedral in Piața Unirii,
x pointing east and z pointing south (north is -z, like the game's map).

Map data © OpenStreetMap contributors, ODbL 1.0.
Run: python3 tools/osm_to_json.py
"""
import json
import math
import os
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'data', 'radauti.osm')
OUT = os.path.join(HERE, '..', 'data', 'radauti.json')

LAT0, LON0 = 47.84480, 25.91673  # Catedrala "Pogorârea Sfântului Duh", Piața Unirii
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110574.0

ROAD = {  # type: (code, width in metres)
    'motorway': ('major', 12), 'trunk': ('major', 11), 'primary': ('major', 10), 'secondary': ('major', 9),
    'tertiary': ('minor', 7.5), 'unclassified': ('minor', 6), 'residential': ('minor', 6),
    'living_street': ('minor', 5), 'service': ('service', 4), 'track': ('track', 3.5),
    'footway': ('foot', 2.2), 'path': ('foot', 1.8), 'pedestrian': ('foot', 5), 'cycleway': ('foot', 2),
    'steps': ('foot', 2), 'bridleway': ('track', 3),
}
AREA = {
    ('leisure', 'park'): 'park', ('leisure', 'garden'): 'park', ('leisure', 'pitch'): 'pitch',
    ('leisure', 'playground'): 'park', ('leisure', 'stadium'): 'pitch', ('leisure', 'sports_centre'): 'pitch',
    ('landuse', 'grass'): 'grass', ('landuse', 'meadow'): 'grass', ('landuse', 'recreation_ground'): 'park',
    ('landuse', 'farmland'): 'farm', ('landuse', 'orchard'): 'farm', ('landuse', 'allotments'): 'farm',
    ('landuse', 'forest'): 'forest', ('natural', 'wood'): 'forest', ('landuse', 'cemetery'): 'cemetery',
    ('amenity', 'grave_yard'): 'cemetery', ('natural', 'water'): 'water', ('landuse', 'reservoir'): 'water',
    ('landuse', 'basin'): 'water', ('amenity', 'parking'): 'parking', ('natural', 'scrub'): 'grass',
    ('landuse', 'industrial'): 'industrial', ('landuse', 'railway'): 'industrial', ('amenity', 'marketplace'): 'plaza',
    ('place', 'square'): 'plaza', ('landuse', 'religious'): 'grass',
}
POI_KEYS = ('amenity', 'shop', 'tourism', 'leisure', 'historic', 'office', 'craft')


def r1(v):
    return round(v, 1)


def main():
    root = ET.parse(SRC).getroot()
    bd = root.find('bounds')
    minx = (float(bd.get('minlon')) - LON0) * KX
    maxx = (float(bd.get('maxlon')) - LON0) * KX
    minz = -(float(bd.get('maxlat')) - LAT0) * KZ
    maxz = -(float(bd.get('minlat')) - LAT0) * KZ
    pad = 150

    def inside(p):
        return minx - pad <= p[0] <= maxx + pad and minz - pad <= p[1] <= maxz + pad

    nodes = {}
    node_tags = {}
    for n in root.findall('node'):
        lat = float(n.get('lat'))
        lon = float(n.get('lon'))
        nodes[n.get('id')] = (r1((lon - LON0) * KX), r1(-(lat - LAT0) * KZ))
        t = {x.get('k'): x.get('v') for x in n.findall('tag')}
        if t:
            node_tags[n.get('id')] = t

    roads, buildings, areas, water, rails, pois, trees = [], [], [], [], [], [], []
    graph_ids = {}   # OSM node id -> graph vertex index (walkable network)
    verts = []

    def vid(nid):
        if nid not in graph_ids:
            graph_ids[nid] = len(verts)
            verts.append(nodes[nid])
        return graph_ids[nid]

    for w in root.findall('way'):
        t = {x.get('k'): x.get('v') for x in w.findall('tag')}
        refs = [nd.get('ref') for nd in w.findall('nd') if nd.get('ref') in nodes]
        # keep only the part of the map that was exported (ways can run far outside it)
        if t.get('highway') or t.get('railway') or t.get('waterway'):
            refs = [r for r in refs if inside(nodes[r])]
        elif refs and not all(inside(nodes[r]) for r in refs):
            continue
        if len(refs) < 2:
            continue
        pts = [list(nodes[r]) for r in refs]
        name = t.get('name', '')
        hw = t.get('highway')
        if hw in ROAD and t.get('area') != 'yes':
            code, width = ROAD[hw]
            if t.get('width'):
                try:
                    width = float(t['width'].split()[0])
                except ValueError:
                    pass
            ids = [vid(r) for r in refs]
            roads.append({'t': code, 'w': width, 'n': name, 'p': pts, 'g': ids})
            continue
        if t.get('railway') in ('rail', 'disused'):
            rails.append(pts)
            continue
        if t.get('waterway') in ('stream', 'ditch', 'canal', 'river', 'drain'):
            water.append({'w': 3 if t['waterway'] in ('stream', 'canal', 'river') else 1.5, 'p': pts})
            continue
        closed = refs[0] == refs[-1] and len(refs) >= 4
        if not closed:
            continue
        ring = pts[:-1]
        if 'building' in t or 'building:part' in t:
            kind = t.get('building', 'yes')
            h = None
            if t.get('height'):
                try:
                    h = float(t['height'].replace('m', '').strip())
                except ValueError:
                    h = None
            lv = None
            if t.get('building:levels'):
                try:
                    lv = float(t['building:levels'])
                except ValueError:
                    lv = None
            b = {'k': kind, 'p': ring}
            if h:
                b['h'] = h
            if lv:
                b['l'] = lv
            if name:
                b['n'] = name
            for k in ('amenity', 'shop', 'religion'):
                if k in t:
                    b[k[0]] = t[k]
            buildings.append(b)
            if name and (any(k in t for k in POI_KEYS) or t.get('railway') == 'station' or kind == 'train_station'):
                cx = sum(p[0] for p in ring) / len(ring)
                cz = sum(p[1] for p in ring) / len(ring)
                pois.append(poi(t if kind != 'train_station' else {**t, 'railway': 'station'}, name, cx, cz))
            continue
        kind = None
        for (k, v), a in AREA.items():
            if t.get(k) == v:
                kind = a
                break
        if not kind and name and (any(k in t for k in POI_KEYS) or t.get('railway') == 'station'):
            cx = sum(p[0] for p in ring) / len(ring)
            cz = sum(p[1] for p in ring) / len(ring)
            pois.append(poi(t, name, cx, cz))
            continue
        if kind:
            areas.append({'t': kind, 'p': ring, 'n': name})
            if name and any(k in t for k in POI_KEYS):
                cx = sum(p[0] for p in ring) / len(ring)
                cz = sum(p[1] for p in ring) / len(ring)
                pois.append(poi(t, name, cx, cz))

    for nid, t in node_tags.items():
        x, z = nodes[nid]
        if not inside((x, z)):
            continue
        if t.get('natural') == 'tree':
            trees.append([x, z])
        name = t.get('name')
        if name and (any(k in t for k in POI_KEYS) or t.get('historic') or t.get('memorial') or 'statue' in t.get('artwork_type', '')):
            pois.append(poi(t, name, x, z))

    data = {
        'attribution': 'Map data © OpenStreetMap contributors (ODbL 1.0)',
        'origin': [LAT0, LON0],
        'bounds': [r1(minx), r1(minz), r1(maxx), r1(maxz)],
        'roads': roads, 'verts': verts, 'buildings': buildings, 'areas': areas,
        'water': water, 'rails': rails, 'pois': pois, 'trees': trees,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(f'roads {len(roads)}, buildings {len(buildings)}, areas {len(areas)}, pois {len(pois)}, '
          f'trees {len(trees)}, verts {len(verts)}, {os.path.getsize(OUT) // 1024} KB')


def poi(t, name, x, z):
    kind = t.get('amenity') or t.get('shop') or t.get('tourism') or t.get('leisure') or t.get('historic') or t.get('office') or t.get('craft') or ('station' if t.get('railway') == 'station' else 'place')
    return {'n': name, 'k': kind, 'x': r1(x), 'z': r1(z), 's': 1 if 'shop' in t else 0}


if __name__ == '__main__':
    main()
