"""Private XLSX export -> offline compare.js input. Python 3.10+, standard library."""
import argparse
import datetime as dt
import json
import posixpath
import re
import sys
import xml.etree.ElementTree as ET
import zipfile


def workbook(path):
    with zipfile.ZipFile(path) as book:
        def xml(name):
            return ET.fromstring(book.read(name))

        strings = []
        if 'xl/sharedStrings.xml' in book.namelist():
            strings = [''.join(t.text or '' for t in s.iterfind('.//{*}t'))
                       for s in xml('xl/sharedStrings.xml')]
        rels = {r.attrib['Id']: posixpath.normpath(posixpath.join('xl', r.attrib['Target'])).lstrip('/')
                for r in xml('xl/_rels/workbook.xml.rels')}
        tabs = {}
        widths = dict(Control=1, State=1, Config=2, History=4, Snapshots=11, Forecasts=5)
        for desc in xml('xl/workbook.xml').findall('.//{*}sheet'):
            name = desc.attrib['name']
            if name not in widths:
                continue
            key = next(v for k, v in desc.attrib.items() if k.endswith('}id'))
            tabs[name] = rows = []
            with book.open(rels[key]) as file:
                for _, node in ET.iterparse(file):
                    if not node.tag.endswith('}row'):
                        continue
                    row = [''] * widths[name]
                    for cell in node.findall('{*}c'):
                        m = re.fullmatch(r'([A-K])[0-9]+', cell.attrib['r'])
                        if not m or (i := ord(m[1])-65) >= len(row):
                            continue
                        value = cell.findtext('{*}v') or ''
                        typ = cell.get('t', 'n')
                        if typ == 's':
                            value = strings[int(value)]
                        elif typ == 'inlineStr':
                            value = ''.join(v.text or '' for v in cell.iterfind('.//{*}t'))
                        elif typ == 'n' and value:
                            value = float(value)
                            if value.is_integer():
                                value = int(value)
                        row[i] = value
                    if row[0] != '':
                        rows.append(row)
                    node.clear()
                    if (name == 'Control' and len(rows) == 2) or name == 'State':
                        break
    return tabs


def prepare(tabs, area, cutoff):
    state = json.loads(tabs['State'][0][0])
    ctl = json.loads(tabs['Control'][1][0])
    gen = ctl['generation']
    if not state['revision'].startswith(str(gen)+'-'):
        raise ValueError('State and Control generations differ')
    timestamp = dt.datetime.fromisoformat(state['asof'].replace('Z', '+00:00'))
    last = int(round(timestamp.timestamp()*1000))
    cut = cutoff if cutoff is not None else last
    if cut > last:
        raise ValueError('Cut beyond current State')
    config = {k: v for k, v in tabs['Config'][1:] if k in
              {'fuel', 'tank_from', 'tank_to', 'task_times', 'wait_ct'}}
    aliases = {}

    def pseudonym(s):
        return aliases.setdefault(s, '00000000-0000-4000-8000-%012d' % (len(aliases)+1))

    keys = [pseudonym(k) for k in ctl['keys']]
    rows = []
    for r in tabs['Snapshots'][1:]:
        if r[10] != gen or r[1] > cut:
            continue
        if isinstance(r[2], (int, float)):
            r[2] = str(dt.date(1899, 12, 30) + dt.timedelta(days=r[2]))
        v = json.loads(r[9])
        if isinstance(v, dict):
            v = {pseudonym(k): p for k, p in v.items()}
        else:
            for j in range(0, len(v), 2):
                if isinstance(v[j], str):
                    v[j] = pseudonym(v[j])
        rows.append([*r[:9], json.dumps(v), gen])
    history = [[ms, generation, pseudonym(key), data]
               for ms, generation, key, data in tabs['History'][1:] if generation == gen and ms <= cut]
    logs = []
    for ms, generation, _, _, data in tabs['Forecasts'][1:]:
        if generation != gen or ms > cut:
            continue
        f = json.loads(data)
        f['meta'] = [[pseudonym(m[0]), m[1], i] for i, m in enumerate(f['meta'])]
        logs.append({k: f[k] for k in ('issue', 'day', 'due', 'received', 'available', 'revision',
                                        'version', 'base', 'wait_ct', 'grade', 'meta', 'eligible') if k in f})
    if not rows or not logs:
        raise ValueError('No matching snapshots or forecasts')
    return dict(cut=cut, keys=keys, config=config, area=area, rows=rows, history=history,
                logs=logs, ctl=dict(generation=gen))


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('xlsx')
    args.add_argument('--area', required=True, help='Bundesland, z. B. BE')
    args.add_argument('--cut', type=int, help='Unix-Millisekunden, Standard State.asof')
    options = args.parse_args()
    if not re.fullmatch('[A-Z]{2}', options.area):
        args.error('Invalid area')
    json.dump(prepare(workbook(options.xlsx), options.area, options.cut), sys.stdout)
