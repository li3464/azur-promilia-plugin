"""Refresh public panel metadata from Blue Promilia BWIKI (Python standard library)."""
import concurrent.futures as futures
import hashlib
import html
import json
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
API = 'https://wiki.biligame.com/ap/api.php'
CACHE = ROOT / 'wiki/.site/bwiki-cache'
CACHE.mkdir(parents=True, exist_ok=True)
OUT = ROOT / 'data/panel-catalog.json'
SUPPLEMENT = ROOT / 'data/panel-catalog-supplement.json'
old = json.loads(OUT.read_text(encoding='utf8')) if OUT.exists() else {}


def query(**params):
    args = dict(format='json', formatversion=2, **params)
    url = API + '?' + urllib.parse.urlencode(args)
    cache = CACHE / (hashlib.sha256(url.encode()).hexdigest() + '.json')
    if cache.exists() and '--refresh' not in sys.argv:
        return json.loads(cache.read_text(encoding='utf8'))
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'AzurPromiliaPlugin/1.0 (public catalog refresh)'})
            with urllib.request.urlopen(request, timeout=15) as response:
                result = json.load(response)
            if 'error' in result:
                raise ValueError(result['error'].get('code', 'API error'))
            cache.write_text(json.dumps(result, ensure_ascii=False), encoding='utf8')
            return result
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def category(name):
    titles = []
    params = dict(action='query', list='categorymembers', cmtitle='Category:' + name, cmlimit=50)
    while True:
        data = query(**params)
        titles += [row['title'] for row in data['query']['categorymembers'] if row['ns'] == 0]
        if not data.get('continue'):
            return titles
        params.update(data['continue'])


def safe_category(name):
    try:
        return category(name)
    except (OSError, ValueError) as exc:
        print('分类读取失败', name, exc, file=sys.stderr)
        try:
            result = query(action='ask', query='[[分类:' + name + ']]|limit=500')
            return list(result['query']['results'])
        except (OSError, ValueError) as fallback:
            print('分类索引读取失败', name, fallback, file=sys.stderr)
            return []


def chunks(values, size):
    return [values[i:i + size] for i in range(0, len(values), size)]


def pages(batch, file=False):
    try:
        opts = dict(action='query', titles='|'.join(batch), redirects=1)
        if file:
            opts.update(prop='imageinfo', iiprop='url')
        else:
            opts.update(prop='revisions', rvprop='content', rvslots='main')
        return query(**opts).get('query', {}).get('pages', [])
    except (OSError, ValueError) as exc:
        if len(batch) > (1 if file else 4):
            return [page for part in chunks(batch, max(1 if file else 3, len(batch)//2)) for page in pages(part, file)]
        print('条目读取失败', batch, exc, file=sys.stderr)
        return []


def text(value):
    value = re.sub(r'<br\s*/?>', ' ', value, flags=re.I)
    value = re.sub(r'<[^>]+>', '', value)
    value = re.sub(r'\[\[(?:[^\]]+\|)?([^\]|]+)\]\]', r'\1', value)
    value = html.unescape(value).strip()
    return value if '{{' not in value and '}}' not in value else ''


def fields(page):
    content = page.get('revisions', [{}])[0].get('slots', {}).get('main', {}).get('content', '')
    return {key.strip(): value.strip() for key, value in re.findall(r'(?m)^\s*\|([^=\n|]+)=(.*)$', content)}


def page_url(name):
    return 'https://wiki.biligame.com/ap/' + urllib.parse.quote(name.replace(' ', '_'), safe='')


def file_name(value):
    value = re.sub(r'^\[\[(?:File|文件):', '', value, flags=re.I).split('|')[0].removesuffix(']]').strip()
    return value if re.fullmatch(r'[\w .()-]+\.(?:png|jpe?g|webp)', value, re.I) else ''


def file_key(value):
    return value.replace('_', ' ').strip().lower()


def add_image(row, value):
    name = file_name(value)
    if name:
        row['file'] = name


def get_value(props, *keys):
    return next((text(props[key]) for key in keys if key in props and text(props[key])), '')


def numbers(props, prefix, keys):
    return {key: int(props[prefix + label]) for key, label in keys.items()
            if re.fullmatch(r'\d+', props.get(prefix + label, ''))}


def build_indexes():
    supplement = json.loads(SUPPLEMENT.read_text(encoding='utf8'))
    names = [row['name'] for row in json.loads((ROOT / 'data/characters.json').read_text(encoding='utf8'))]
    with futures.ThreadPoolExecutor(5) as pool:
        lists = list(pool.map(safe_category, ['灵子', '装备', '奇波']))
        groups = [names] + lists
        # Recent pages may be published before appearing in the category index.
        supplemental = [
            [], ['折纸寄情', '此身为枪', '桃芳春笺'],
            ['无瑕重刃', '锐利之心', '英勇守望', '凌空'],
            ['笑般若', '嗔怨坊', '狱鬼面', '乌尔·狼神降临', '玉鳞玄龙', '蒜绒', '蒜鸟', '耶罗达', '黄羽阿尔比']
        ]
        groups = [list(dict.fromkeys(titles + extra)) for titles, extra in zip(groups, supplemental)]
        catalog = {key: dict(old.get(key, {})) for key in ['skills', 'soul', 'gear', 'pet', 'sets', 'attributes']}
        for key, titles in zip(['skills', 'soul', 'gear', 'pet'], groups):
            all_pages = [page for batch in pool.map(pages, chunks(titles, 22)) for page in batch]
            if key == 'soul' and not any(page['title'] == '折纸寄情' and page.get('revisions') for page in all_pages):
                all_pages.extend(pages(['折纸寄情']))
            for page in all_pages:
                props = fields(page)
                code = get_value(props, 'id', 'ID', '配置ID')
                if not code.isdigit():
                    continue
                row = {'name': get_value(props, '名称') or page['title'], 'source': page_url(page['title'])}
                if key == 'skills':
                    row['slots'] = []
                    for slot in range(1, 6):
                        name = get_value(props, f'技能{slot}名')
                        if name:
                            skill = {'slot': slot, 'name': name}
                            add_image(skill, props.get(f'技能{slot}图', ''))
                            previous = next((item for item in catalog[key].get(code, {}).get('slots', [])
                                             if item.get('slot') == slot and item.get('file') == skill.get('file')), {})
                            if previous.get('image'):
                                skill['image'] = previous['image']
                            row['slots'].append(skill)
                    if not row['slots']:
                        continue
                elif key == 'soul':
                    row['rarity'] = get_value(props, '稀有度')
                    row['version'] = get_value(props, '实装版本')
                    row['passive'] = get_value(props, '技能描述')[:160]
                    row['passiveMax'] = get_value(props, '满星技能描述')[:160]
                    stats = {'hp': '基础生命', 'attack': '基础攻击', 'defense': '基础防御'}
                    row['base'] = {'1': numbers(props, '', stats), '100': numbers(props, '100', stats)}
                    add_image(row, props.get('图片', '') or props.get('图片2', ''))
                elif key == 'gear':
                    row['slot'] = get_value(props, '部位', '装备部位', '装备类型', '类型')
                    row['set'] = get_value(props, '套装', '套装名', '套装名称')
                    row['rarity'] = get_value(props, '稀有度', '星级')
                    row['version'] = get_value(props, '实装版本')
                    row['main'] = []
                    for index in range(1, 5):
                        prefix = f'主属性{index}'
                        if props.get(prefix):
                            metric = {'name': props[prefix], 'unit': '%' if props.get(prefix + '百分比') == '1' else ''}
                            metric.update(numbers(props, prefix, {'initial': '初始', 'max': '满级'}))
                            row['main'].append(metric)
                    row.update(numbers(props, '', {'maxLevel': '最高强化'}))
                    add_image(row, props.get('图片', '') or props.get('图标', ''))
                    if row['set']:
                        effects = {number: get_value(props, '套装' + number + '件', number + '件套', number + '件套效果')[:160]
                                   for number in ('2', '4')}
                        if any(effects.values()):
                            catalog['sets'][row['set']] = {'source': row['source'], **effects}
                else:
                    row['element'] = get_value(props, '元素')
                    add_image(row, props.get('头像', '') or props.get('图片', ''))
                    # BWIKI's pet template uses the config ID in its head-icon filename.
                    if 'file' not in row:
                        row['file'] = 'Tex_icon_pet_' + code + '.png'
                previous = catalog[key].get(code, {})
                if previous.get('image') and row.get('file') == previous.get('file'):
                    row['image'] = previous['image']
                catalog[key][code] = {k: v for k, v in row.items() if v}
        for kind, entries in supplement.items():
            catalog.setdefault(kind, {})
            for code, entry in entries.items():
                catalog[kind].setdefault(code, entry)
        rows = [r for kind in ['soul', 'gear', 'pet'] for r in catalog[kind].values()]
        rows += [slot for record in catalog['skills'].values() for slot in record['slots']]
        files = sorted({row['file'] for row in rows if row.get('file') and not row.get('image')})
        urls = {}
        for batch in pool.map(lambda group: pages(['File:' + name for name in group], True), chunks(files, 36)):
            for page in batch:
                value = page.get('imageinfo', [{}])[0].get('url', '')
                if value.startswith('https://patchwiki.biligame.com/'):
                    urls[file_key(page['title'].split(':', 1)[-1])] = value
        for row in rows:
            url = urls.get(file_key(row.get('file', '')))
            if url:
                row['image'] = url
        return catalog


if __name__ == '__main__':
    index = build_indexes()
    if not all(index[kind] for kind in ('skills', 'soul', 'gear', 'pet')):
        raise SystemExit('有图鉴分区为空，旧文件未覆盖。')
    OUT.write_text(json.dumps(index, ensure_ascii=False, sort_keys=True, indent=2) + '\n', encoding='utf8')
    print({key: len(value) for key, value in index.items()})
