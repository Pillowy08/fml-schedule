// Scriptable • ФМЛ 11Б — текущий и следующий урок
const SOURCE = 'https://kirov-fml.gosuslugi.ru/glavnoe/raspisanie/';
const ENDPOINT = 'https://raw.githubusercontent.com/Pillowy08/fml-schedule/main/schedule.json';
const endpoint = (args.widgetParameter || ENDPOINT).trim();
const fm = FileManager.local();
const cache = fm.joinPath(fm.documentsDirectory(), 'fml-11b-json.json');
const family = config.widgetFamily || 'large';
const small = family === 'small';
const w = new ListWidget();
w.backgroundColor = new Color('#101722');
w.setPadding(small ? 10 : 14, small ? 10 : 15, small ? 10 : 14, small ? 10 : 15);
w.url = SOURCE;
const fg = Color.white();
const muted = new Color('#9AAAC0');
const amber = new Color('#FFD166');
const green = new Color('#70E0AC');

function label(stack, text, size, color, bold=false) {
  const t = stack.addText(String(text));
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = .65;
  return t;
}
function msk(d = new Date()) { return new Date(d.getTime()+3*3600000); }
function clock(min) {return String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');}
function asMin(s) {
  const m=String(s||'').trim().match(/^(\d{1,2})[.:](\d{2})(?::\d{2})?$/);
  return m && Number(m[1])<24 && Number(m[2])<60 ? Number(m[1])*60+Number(m[2]) : null;
}
function dayLabel(day, today) {
  return (day===today?'Сегодня • ':'')+day.slice(8)+'.'+day.slice(5,7);
}
function slots(day) {
  const byNum = {};
  for (const l of (day.lessons || [])) {
    const start=asMin(l.time);
    if(start===null) continue;
    const parsedEnd=asMin(l.end_time);
    const end=parsedEnd!==null && parsedEnd>start ? parsedEnd : start+40;
    const key=l.number+'@'+start;
    if(!byNum[key]) byNum[key]={number:l.number,start,end,approximate:parsedEnd===null||parsedEnd<=start,items:[],date:day.date,url:day.url||SOURCE};
    const slot=byNum[key];
    if(!slot.items.some(x=>x.subject===l.subject&&x.room===l.room)) slot.items.push(l);
  }
  return Object.values(byNum).sort((a,b)=>a.start-b.start);
}
let data, offline=false;
try {
  const r = new Request(endpoint);
  r.timeoutInterval=15;
  data=await r.loadJSON();
  if (!Array.isArray(data.dates) || !data.updated_at || data.class_name!=='11Б') throw Error('Неверные данные');
  fm.writeString(cache,JSON.stringify(data));
} catch(e) {
  offline=true;
  try { data=JSON.parse(fm.readString(cache)); } catch(_) {}
}
const now=new Date();
const local=msk(now);
const today=local.toISOString().slice(0,10);
const minute=local.getUTCHours()*60+local.getUTCMinutes()+local.getUTCSeconds()/60;
const dates=(data?.dates||[]).slice().sort((a,b)=>a.date.localeCompare(b.date));
const day=dates.find(d=>d.date===today);
const futureDays=dates.filter(d=>d.date>today && !d.error);
const future=futureDays.flatMap(slots);
const lessons=day && !day.error ? slots(day) : [];
const current=lessons.find(s=>s.start<=minute && minute<s.end);
const nextToday=lessons.find(s=>s.start>minute);
const next=nextToday || future[0];
const upcoming=future[0];
// Request refresh at lesson starts/ends as well as occasional data updates;
// iOS can delay the requested refresh.
const boundaries=lessons.flatMap(s=>[s.start,s.end]).filter(t=>t>minute);
const minsToBoundary=boundaries.length?Math.min(...boundaries)-minute:15;
w.refreshAfterDate=new Date(now.getTime()+Math.max(1,Math.min(15,minsToBoundary))*60000);
if(day?.url) w.url=day.url;
else if(next?.url) w.url=next.url;
const header=w.addStack(); header.centerAlignContent();
label(header,'ФМЛ • 11Б',small?13:15,fg,true); header.addSpacer();
label(header,clock(Math.floor(minute))+' МСК',small?9:10,muted,true);
w.addSpacer(small?6:9);

function section(title, slot, color) {
  const heading=w.addStack(); heading.centerAlignContent();
  label(heading,title,small?9:10,color,true); heading.addSpacer();
  if(slot) label(heading,(slot.date!==today?slot.date.slice(8)+'.'+slot.date.slice(5,7)+' • ':'')+slot.number+' урок',small?9:11,muted,true);
  w.addSpacer(small?2:4);
  if(!slot) return;
  const time=clock(slot.start)+'–'+clock(slot.end)+(slot.approximate?' ≈':'');
  label(w,time,small?10:12,muted);
  w.addSpacer(2);
  for(const item of slot.items.slice(0,2)) {
    const line=w.addStack(); line.centerAlignContent(); line.url=slot.url;
    const subject=item.subject || 'Пустая ячейка';
    label(line,subject,small?12:family==='medium'?15:20,item.changed?amber:fg,true);
    line.addSpacer(3);
    if(item.room){line.addSpacer();label(line,item.room,small?10:13,muted);}
    w.addSpacer(2);
  }
}
if(!data){
  label(w,'Нет данных',16,fg,true);
  w.addSpacer(4);label(w,'Нажми для открытия сайта',10,muted);
} else {
  section('СЕЙЧАС',current,green);
  if(!current) {
    if(day?.error) label(w,'Не удалось прочитать файл',small?12:16,amber,true);
    else if(!day) label(w,'Нет файла на сегодня',small?12:17,fg,true);
    else if(nextToday) {
      const first=lessons[0];
      label(w,minute<first.start?'До уроков':'Перемена',small?14:20,fg,true);
    } else label(w,lessons.length?'Уроки закончились':'Нет уроков в файле',small?12:17,fg,true);
  }
  w.addSpacer(small?5:12);
  section('СЛЕДУЮЩИЙ',next,amber);
  if(!next) label(w,'Нет опубликованного урока',small?10:15,muted);
  w.addSpacer();
  if(family==='large') {
    label(w,'Жёлтым — изменения в расписании',11,amber);
    w.addSpacer(3);
    label(w,'Полное расписание ↗',12,muted);
    w.addSpacer(5);
  }
  if(!small){
    const stale=Date.now()-new Date(data.updated_at).getTime()>2*3600000;
    label(w,(offline||stale?'Кэш / ':'')+'Проверка '+msk(new Date(data.updated_at)).toISOString().slice(11,16)+' МСК',10,offline||stale?amber:muted);
  }
}
if(config.runsInWidget) Script.setWidget(w); else await w.presentLarge();
Script.complete();
