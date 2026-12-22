import io
import json
import re
from datetime import datetime, date, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse

import fitz
import requests
from bs4 import BeautifulSoup
from openpyxl import load_workbook

SITE = 'https://kirov-fml.gosuslugi.ru/glavnoe/raspisanie/'
CLASS = '11Б'
MSK = timezone(timedelta(hours=3))
MONTHS = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split()
OUT = Path(__file__).with_name('schedule.json')


def clean(x):
    return ' '.join(str(x or '').split())


def parse_date(title, today):
    m = re.search(r'(\d{1,2})\s+(' + '|'.join(MONTHS) + r')', title.lower())
    if not m:
        return None
    d, mo = int(m[1]), MONTHS.index(m[2]) + 1
    dates = []
    for y in range(today.year - 1, today.year + 2):
        try: dates.append(date(y, mo, d))
        except ValueError: pass
    return min(dates, key=lambda x: abs((x-today).days)) if dates else None


def entry(number, subject, room, time, changed):
    return dict(number=int(number), subject=clean(subject), room=clean(room), time=clean(time), changed=bool(changed))


def set_end_times(lessons, times):
    for lesson in lessons:
        lesson['end_time'] = times.get(lesson['number'], '')
    return lessons


def pdf_rows(data):
    with fitz.open(stream=data, filetype='pdf') as doc:
        for page in doc:
            if CLASS not in page.get_text(): continue
            yellow = [d['rect'] for d in page.get_drawings() if d.get('fill') and len(d['fill']) == 3 and d['fill'][0] > .8 and d['fill'][1] > .8 and d['fill'][2] < .35]
            for table in page.find_tables():
                rows = table.extract()
                for h, row in enumerate(rows):
                    if CLASS not in [clean(v) for v in row]: continue
                    c = [clean(v) for v in row].index(CLASS)
                    if h+1 >= len(rows) or clean(rows[h+1][c]) != 'Предмет': continue
                    result, num, start, ends = [], None, '', {}
                    for i in range(h+2, len(rows)):
                        r = rows[i]
                        if clean(r[1]).isdigit():
                            num, start = int(r[1]), clean(r[2])
                        elif num is not None and clean(r[2]):
                            ends[num] = clean(r[2])
                        if num is None: continue
                        cells = table.rows[i].cells
                        marked = False
                        for cell in cells[c:c+2]:
                            if cell is not None:
                                rect = fitz.Rect(cell)
                                if rect.get_area() and any((rect & y).get_area() / rect.get_area() > .35 for y in yellow): marked = True
                        subject, room = clean(r[c]), clean(r[c+1])
                        if subject or room or marked:
                            result.append(entry(num, subject, room, start, marked))
                    return set_end_times(result, ends), page.number + 1
    raise ValueError('Не найдена таблица 11Б в PDF')


def xlsx_yellow(cell):
    if cell.fill.patternType != 'solid': return False
    color = cell.fill.fgColor
    if color.type == 'indexed': return color.indexed in (5, 13)
    rgb = color.rgb if color.type == 'rgb' else None
    if not isinstance(rgb, str) or len(rgb) < 6: return False
    r, g, b = [int(rgb[-6:][i:i+2],16) for i in (0,2,4)]
    return r > 200 and g > 200 and b < 90


def xlsx_rows(data):
    wb = load_workbook(io.BytesIO(data), data_only=True)
    for sheet in wb:
        for row in sheet.iter_rows():
            for cell in row:
                if clean(cell.value) != CLASS: continue
                h, c = cell.row, cell.column
                if clean(sheet.cell(h+1,c).value) != 'Предмет': continue
                result, num, start, ends = [], None, '', {}
                for i in range(h+2, min(h+20,sheet.max_row)+1):
                    n = clean(sheet.cell(i,2).value)
                    if n.isdigit(): num, start = int(n), clean(sheet.cell(i,3).value)
                    elif num is not None and clean(sheet.cell(i,3).value):
                        ends[num] = clean(sheet.cell(i,3).value)
                    if num is None: continue
                    a,b = sheet.cell(i,c),sheet.cell(i,c+1)
                    marked = xlsx_yellow(a) or xlsx_yellow(b)
                    if clean(a.value) or clean(b.value) or marked:
                        result.append(entry(num,a.value,b.value,start,marked))
                return set_end_times(result, ends), None
    raise ValueError('Не найдена таблица 11Б в Excel')


def main():
    now = datetime.now(MSK)
    today = now.date()
    session = requests.Session()
    session.headers['User-Agent'] = 'FML-schedule-widget/1.0'
    def get(url):
        res = session.get(url, timeout=30)
        res.raise_for_status()
        return res
    res = get(SITE)
    soup = BeautifulSoup(res.content, 'html.parser')
    links = {}
    for a in soup.select('a[href]'):
        title = clean(a.get_text(' ',strip=True))
        if not re.match(r'^Изменени[ея]\s+в\s+расписании',title,re.I): continue
        when = parse_date(title,today)
        url = urljoin(SITE,a['href'])
        if when and urlparse(url).hostname == urlparse(SITE).hostname: links[when] = (title,url)
    if not links: raise ValueError('На сайте не найдены ссылки на изменения')
    # Проверяем сегодняшний и все опубликованные будущие дни; если их нет, последний архивный день.
    upcoming = sorted(d for d in links if d >= today)
    chosen = upcoming[:3] if upcoming else [max(links)]
    days = []
    for day in chosen:
        title,url = links[day]
        record = dict(date=day.isoformat(), title=title, url=url, lessons=[], error=None)
        try:
            content = get(url).content
            if content.startswith(b'%PDF'): lessons,page = pdf_rows(content)
            elif content.startswith(b'PK'): lessons,page = xlsx_rows(content)
            else: raise ValueError('Неизвестный формат документа')
            record['lessons'] = lessons
            if page: record['url'] += f'#page={page}'
        except Exception as e:
            record['error'] = str(e)
        days.append(record)
    payload = dict(class_name=CLASS, updated_at=now.isoformat(), dates=days, source=SITE)
    temp = OUT.with_suffix('.tmp')
    temp.write_text(json.dumps(payload,ensure_ascii=False,indent=2),encoding='utf-8')
    temp.replace(OUT)

if __name__ == '__main__': main()
