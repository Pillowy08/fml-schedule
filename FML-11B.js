// Scriptable • ФМЛ 11Б
// В параметре виджета укажите HTTPS-адрес schedule.json (см. README).
// Без адреса виджет показывает свежие ссылки школьного сайта.
const SOURCE = 'https://kirov-fml.gosuslugi.ru/glavnoe/raspisanie/';
const ENDPOINT = 'https://raw.githubusercontent.com/Pillowy08/fml-schedule/main/schedule.json'; // или вставьте сюда URL schedule.json
const endpoint = (args.widgetParameter || ENDPOINT).trim();
const fm = FileManager.local();
const cache = fm.joinPath(fm.documentsDirectory(), 'fml-11b-' + (endpoint ? 'json' : 'links') + '.json');
const family = config.widgetFamily || 'large';
const w = new ListWidget();
w.backgroundColor = new Color('#101722');
w.setPadding(13, 15, 13, 15);
w.url = SOURCE;
w.refreshAfterDate = new Date(Date.now() + 30*60*1000);
const fg = Color.white();
const muted = new Color('#9AAAC0');
const amber = new Color('#FFD166');

function label(stack, text, size, color, bold=false) {
  const t = stack.addText(String(text));
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = .65;
  return t;
}
function mskDay(d = new Date()) { return new Date(d.getTime()+3*3600000).toISOString().slice(0,10); }
function dayLabel(day) {
  if (day === mskDay()) return 'Сегодня • '+day.slice(8)+'.'+day.slice(5,7);
  if (day === mskDay(new Date(Date.now()+86400000))) return 'Завтра • '+day.slice(8)+'.'+day.slice(5,7);
  return day.slice(8)+'.'+day.slice(5,7);
}
function updated(iso) {
  return new Date(new Date(iso).getTime()+3*3600000).toISOString().slice(11,16)+' МСК';
}
function extractLinks(html) {
  const a = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
  const today = new Date(mskDay()+'T00:00:00Z');
  const list=[]; let m;
  while ((m=a.exec(html))) {
    const title=m[2].replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
    if (!/^Изменени[ея]\s+в\s+расписании/i.test(title)) continue;
    const d=title.toLowerCase().match(/(\d{1,2})\s+([а-яё]+)/i);
    if (!d || !months.includes(d[2])) continue;
    const candidates=[-1,0,1].map(y=>new Date(Date.UTC(today.getUTCFullYear()+y,months.indexOf(d[2]),Number(d[1]))));
    candidates.sort((x,y)=>Math.abs(x-today)-Math.abs(y-today));
    const url=m[1].startsWith('/')?'https://kirov-fml.gosuslugi.ru'+m[1]:m[1];
    if (!url.startsWith('https://kirov-fml.gosuslugi.ru/')) continue;
    list.push({date:candidates[0].toISOString().slice(0,10),title,url,lessons:[]});
  }
  if (!list.length) throw Error('Список изменений не найден');
  list.sort((a,b)=>a.date.localeCompare(b.date));
  const future=list.filter(x=>x.date>=mskDay());
  return {updated_at:new Date().toISOString(), dates:(future.length?future:list.slice(-1)).slice(0,3),links_only:true};
}
let data, offline=false;
try {
  const r = new Request(endpoint || SOURCE);
  r.timeoutInterval=15;
  data=endpoint?await r.loadJSON():extractLinks(await r.loadString());
  if (!Array.isArray(data.dates) || !data.updated_at || (endpoint && data.class_name!=='11Б')) throw Error('Неверные данные');
  fm.writeString(cache,JSON.stringify(data));
} catch(e) {
  offline=true;
  try { data=JSON.parse(fm.readString(cache)); } catch(_) {}
}
const header=w.addStack(); header.centerAlignContent();
label(header,'ФМЛ • 11Б',15,fg,true); header.addSpacer();
label(header,'ЗАМЕНЫ',10,amber,true); w.addSpacer(8);
if (!data || !data.dates.length) {
  label(w,'Нет данных',15,fg,true);
  w.addSpacer(5); label(w,'Открыть сайт лицея',11,muted);
} else {
  let dates=data.dates.slice().sort((a,b)=>a.date.localeCompare(b.date));
  const afterSchool=new Date(Date.now()+3*3600000).getUTCHours()>=16;
  if(afterSchool && dates.some(d=>d.date>mskDay())) dates=dates.filter(d=>d.date>mskDay());
  const day=dates[0]; w.url=day.url || SOURCE;
  label(w,dayLabel(day.date),20,fg,true); w.addSpacer(6);
  if (day.date<mskDay()) label(w,'Архив • свежих файлов нет',11,amber);
  if(data.links_only) {
    label(w,'Открыть файл изменений ↗',13,amber,true);
    w.addSpacer(5);
    label(w,'Для уроков подключи schedule.json',10,muted);
    if(family==='large') for(const d of dates.slice(1)){
      w.addSpacer(8);const s=w.addStack();s.url=d.url;label(s,dayLabel(d.date)+'  ↗',13,fg,true);
    }
  } else if(day.error) {
    label(w,'Не удалось разобрать файл',13,amber,true);
    label(w,'Нажми, чтобы открыть оригинал',11,muted);
  } else {
    const changes=day.lessons.filter(x=>x.changed);
    if (!changes.length) label(w,'Нет жёлтых отметок',14,fg,true);
    const limit=family==='small'?2:family==='medium'?3:7;
    for (const l of changes.slice(0,limit)) {
      const row=w.addStack(); row.centerAlignContent(); row.url=day.url;
      label(row,String(l.number)+' урок',11,amber,true); row.addSpacer(6);
      label(row,l.subject || 'Пустая ячейка',13,fg,true); row.addSpacer();
      if(l.room) label(row,l.room,11,muted); w.addSpacer(5);
    }
    if(changes.length>limit) label(w,'+'+(changes.length-limit)+' в документе',10,muted);
    if(family==='large') {
      w.addSpacer(4); label(w,'Полное расписание  ↗',11,amber);
      for(const d of dates.slice(1,3)) { w.addSpacer(7);const row=w.addStack();row.url=d.url;label(row,dayLabel(d.date)+'  ↗',12,fg,true); }
    }
  }
  w.addSpacer();
  const stale=Date.now()-new Date(data.updated_at).getTime()>2*3600000;
  label(w,(offline||stale?'Кэш / ':'')+'Проверка '+updated(data.updated_at),10,offline||stale?amber:muted);
}
if(config.runsInWidget) Script.setWidget(w); else await w.presentLarge();
Script.complete();
