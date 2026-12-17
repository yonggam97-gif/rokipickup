/**
 * 로키 픽업 ↔ 구글 시트 · 캘린더 연결
 * 앱이 이 주소로 멤버·공연·캘린더 일정을 읽고, 확정한 픽업안을 저장합니다.
 * 확정되면 로키아트 회사 캘린더에 "[픽업] 출발" 일정을 만듭니다.
 *
 * ※ 공개 저장소용 사본이에요. 실제로 붙여넣을 때는 아래 TOKEN 을
 *    기존 Apps Script 에 있던 비밀번호로 바꿔야 해요.
 */
const TOKEN = '여기에_기존_비밀번호';
const CAL_ID = 'genj8db0kfi222ms699q1jutg4@group.calendar.google.com';

function out_(o, cb) {
  // callback 이 있으면 JSONP 로 (폰 브라우저가 일반 요청을 막을 때 대비)
  if (cb && /^[A-Za-z0-9_$.]{1,60}$/.test(cb))
    return ContentService.createTextOutput(cb + '(' + JSON.stringify(o) + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// 기기 연결: 비밀번호가 없는 폰이 요청하면 시트 "기기" 탭에 줄이 생김.
// 그 줄의 E칸(허용)에 O 를 적으면 그 폰에 비밀번호를 넘겨줌.
function pair_(dev, info) {
  if (!/^[A-Za-z0-9]{20,64}$/.test(dev || '')) return { ok: false, error: '기기 코드 오류' };
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.openById('1awqWV0FP_g_Kyrs9mH8uPyw_BaAUoVgchb8N4CjpxE8');
    let sh = ss.getSheetByName('기기');
    if (!sh) { sh = ss.insertSheet('기기'); sh.appendRow(['요청 시간', '확인 코드', '기기 ID', '정보', '허용(O)']); }
    const v = sh.getDataRange().getDisplayValues();
    const code = dev.slice(0, 4).toUpperCase();
    for (let i = 1; i < v.length; i++) {
      if (v[i][2] === dev) {
        if (/^(o|ㅇ|허용|ok|y)$/i.test(String(v[i][4]).trim())) { log_('기기 연결', true, code); return { ok: true, token: TOKEN }; }
        return { ok: true, wait: true, code };
      }
    }
    if (v.length > 80) return { ok: false, error: '연결 요청이 너무 많아요' };
    sh.appendRow([Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy.MM.dd HH:mm:ss'), code, dev, String(info || '').slice(0, 300), '']);
    log_('기기 연결 요청', true, code + ' ' + String(info || '').slice(0, 200));
    return { ok: true, wait: true, code };
  } finally { lock.releaseLock(); }
}
function sheet_(name) { return SpreadsheetApp.openById('1awqWV0FP_g_Kyrs9mH8uPyw_BaAUoVgchb8N4CjpxE8').getSheetByName(name); }
function table_(name) {
  const v = sheet_(name).getDataRange().getDisplayValues();
  return v.slice(1);
}
const PK_START = '━━ 픽업 안내 (픽업앱) ━━', PK_END = '━━ 픽업 안내 끝 ━━';
// 행사 찾기: 앱의 key = 일정ID|시작시각(ms)
function findEvent_(key) {
  const i = String(key).lastIndexOf('|'), id = key.slice(0, i), ms = +key.slice(i + 1);
  const evs = cal_().getEvents(new Date(ms - 60000), new Date(ms + 60000));
  return evs.filter(ev => ev.getId() === id && Math.abs(ev.getStartTime().getTime() - ms) < 60000)[0] || evs.filter(ev => ev.getId() === id)[0] || null;
}
// 메모의 픽업 안내 부분만 바꾸기 (txt 비면 지우기). 원래 메모는 그대로.
function setPickupMemo_(ev, txt) {
  const d = ev.getDescription() || '';
  const html = /<br|<p|<div/i.test(d);
  let base = d.replace(/(\n|<br\s*\/?>)*━━ 픽업 안내 \(픽업앱\) ━━[\s\S]*?━━ 픽업 안내 끝 ━━/g, '');
  if (txt) {
    const block = PK_START + '\n' + txt.trim() + '\n' + PK_END;
    base = base + (base ? '\n\n' : '') + block;
    if (html) base = base.replace(/\n/g, '<br>');
  }
  ev.setDescription(base);
}
// 예전 방식으로 만든 [픽업] 따로 일정이 있으면 지움
function oldPickupEvent_(key) {
  const props = PropertiesService.getScriptProperties(), old = props.getProperty('pk_' + key);
  if (old) { try { cal_().getEventById(old).deleteEvent(); } catch (err) {} props.deleteProperty('pk_' + key); }
}
function cal_() { return CalendarApp.getCalendarById(CAL_ID) || CalendarApp.getDefaultCalendar(); }

// 접속 기록 (문제 찾기용) — 시트 "로그" 탭, 최근 300줄만
function log_(what, ok, detail) {
  try {
    const ss = SpreadsheetApp.openById('1awqWV0FP_g_Kyrs9mH8uPyw_BaAUoVgchb8N4CjpxE8');
    const sh = ss.getSheetByName('로그') || ss.insertSheet('로그');
    sh.appendRow([Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy.MM.dd HH:mm:ss'), what, ok ? 'OK' : '실패', String(detail || '').slice(0, 300)]);
    if (sh.getLastRow() > 320) sh.deleteRows(1, sh.getLastRow() - 300);
  } catch (err) {}
}

function doGet(e) {
  const act = e.parameter.action || 'members';
  const cb = e.parameter.callback;
  // 앱이 문제를 스스로 알려주는 기록 (비밀번호 없이 기록만 함)
  if (act === 'diag') { log_('앱 진단', false, e.parameter.info); return out_({ ok: true }, cb); }
  if (act === 'pair') return out_(pair_(e.parameter.dev, e.parameter.info), cb);
  if ((e.parameter.token || '') !== TOKEN) { log_(act, false, '비밀번호 틀림'); return out_({ ok: false, error: '비밀번호가 맞지 않아요' }, cb); }

  // 주소 → 좌표 (구글 지도): ?action=geo&q=부산 동래구 명안로77번길 19
  if (act === 'geo') {
    const r = Maps.newGeocoder().setRegion('kr').setLanguage('ko').geocode(e.parameter.q || '');
    const list = (r.results || []).slice(0, 5).map(x => ({ addr: x.formatted_address, lat: x.geometry.location.lat, lon: x.geometry.location.lng, type: x.geometry.location_type }));
    log_('geo', list.length > 0, (e.parameter.q || '').slice(0, 60) + ' → ' + list.length + '곳');
    return out_({ ok: true, list }, cb);
  }

  // 대중교통 길찾기 (구글): ?action=transit&from=lat,lon&to=lat,lon&arrive=ISO시간
  if (act === 'transit') {
    try {
      const f = String(e.parameter.from || '').split(','), t = String(e.parameter.to || '').split(',');
      const df = Maps.newDirectionFinder().setLanguage('ko').setRegion('kr').setMode(Maps.DirectionFinder.Mode.TRANSIT)
        .setOrigin(+f[0], +f[1]).setDestination(+t[0], +t[1]);
      if (e.parameter.arrive) df.setArrive(new Date(e.parameter.arrive));
      const r = df.getDirections();
      const rt = r.routes && r.routes[0], lg = rt && rt.legs && rt.legs[0];
      if (!lg) { log_('transit', false, r.status); return out_({ ok: true, found: false, status: r.status }, cb); }
      const steps = (lg.steps || []).map(s => {
        if (s.travel_mode !== 'TRANSIT') return { walk: true, sec: s.duration.value };
        const d = s.transit_details, l = d.line || {}, v = (l.vehicle || {});
        return { type: v.type || '', vehicle: v.name || '', line: l.short_name || l.name || '', from: d.departure_stop && d.departure_stop.name, to: d.arrival_stop && d.arrival_stop.name, stops: d.num_stops, sec: s.duration.value };
      });
      log_('transit', true, Math.round(lg.duration.value / 60) + '분');
      return out_({ ok: true, found: true, sec: lg.duration.value, depart: lg.departure_time && lg.departure_time.value, fare: rt.fare ? rt.fare.value : 0, steps }, cb);
    } catch (err) { log_('transit', false, err); return out_({ ok: false, error: '대중교통 길찾기 오류: ' + err }, cb); }
  }

  // 승인 기다리는 기기 목록 (관리용)
  if (act === 'devices') {
    const sh = SpreadsheetApp.openById('1awqWV0FP_g_Kyrs9mH8uPyw_BaAUoVgchb8N4CjpxE8').getSheetByName('기기');
    const v = sh ? sh.getDataRange().getDisplayValues().slice(1) : [];
    return out_({ ok: true, devices: v.filter(r => r[2]).map(r => ({ time: r[0], code: r[1], info: r[3], ok: r[4] })) }, cb);
  }

  // 캘린더 일정 읽기: ?action=cal&from=2026-12-01&to=2027-01-01
  if (act === 'cal') {
    try {
    const from = new Date(e.parameter.from + 'T00:00:00+09:00');
    const to = new Date(e.parameter.to + 'T00:00:00+09:00');
    const cal = cal_().getEvents(from, to).map(ev => ({
      id: ev.getId() + '|' + ev.getStartTime().getTime(),
      title: ev.getTitle(),
      start: ev.getStartTime().toISOString(),
      end: ev.getEndTime().toISOString(),
      allDay: ev.isAllDayEvent(),
      location: ev.getLocation() || '',
      desc: ev.getDescription() || ''
    }));
    log_('cal ' + e.parameter.from, true, cal.length + '건');
    return out_({ ok: true, cal }, cb);
    } catch (err) {
      log_('cal ' + e.parameter.from, false, err);
      return out_({ ok: false, error: '캘린더 읽기 오류: ' + err }, cb);
    }
  }

  const members = table_('멤버').map((r, i) => ({
    row: i + 2, name: r[0], phone: r[1], label: r[2], addr: r[3], lat: r[4], lon: r[5], memo: r[6], def: r[7]
  })).filter(x => x.name);
  const events = table_('공연').map((r, i) => ({
    row: i + 2, id: r[0], date: r[1], arrive: r[2], show: r[3], title: r[4], place: r[5], addr: r[6],
    lat: r[7], lon: r[8], people: r[9], status: r[10], depart: r[11], plan: r[12], order: r[13], fuel: r[14]
  })).filter(x => x.date);
  log_('members', true, members.length + '명');
  return out_({ ok: true, members, events }, cb);
}

function doPost(e) {
  const b = JSON.parse(e.postData.contents || '{}');
  if (b.token !== TOKEN) return out_({ ok: false, error: '비밀번호가 맞지 않아요' });
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const m = sheet_('멤버'), g = sheet_('공연');
    const now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy.MM.dd HH:mm');

    if (b.action === 'memberGeo') {           // 주소로 찾은 좌표 저장
      m.getRange(b.row, 5, 1, 2).setValues([[b.lat, b.lon]]);
    }
    else if (b.action === 'setMemberAddr') {  // 멤버 기본 주소 바꾸기
      m.getRange(b.row, 3, 1, 4).setValues([[b.label || '집', b.addr || '', b.lat, b.lon]]);
    }
    else if (b.action === 'addMember') {      // 앱에서 새로 등록한 사람·장소
      (b.spots || []).forEach((s, i) => m.appendRow([b.name, "'" + (b.phone || ''), s.label || '', s.addr || s.name || '', s.lat, s.lon, s.memo || '', i === 0 ? 'Y' : '', '앱에서 추가 ' + now]));
    }
    else if (b.action === 'eventGeo') {       // 공연 장소 좌표 저장
      g.getRange(b.row, 8, 1, 2).setValues([[b.lat, b.lon]]);
    }
    else if (b.action === 'saveEvent') {      // 계산·확정 결과 저장
      g.getRange(b.row, 11, 1, 6).setValues([[b.status, "'" + b.depart, b.plan, b.order, b.fuel, "'" + now]]);
      // (캘린더에 [픽업] 따로 일정을 만들지 않음 — 픽업 안내는 행사 메모에)
    }
    else if (b.action === 'addEvent') {       // 앱에서 확정한 일정 기록
      const id = 'A' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'MMddHHmm');
      g.appendRow([id, b.date, b.arrive, b.show || '', b.title || '', b.place || '', b.addr || '', b.lat, b.lon, b.people || '', b.status || '확정', "'" + (b.depart || ''), b.plan || '', b.order || '', b.fuel || '', "'" + now]);
    }
    else if (b.action === 'calPickup') {      // 픽업 확정 → 그 행사 일정의 메모 맨 아래에 픽업 안내 (같은 행사는 덮어씀)
      oldPickupEvent_(b.key);
      const ev = findEvent_(b.key);
      if (!ev) return out_({ ok: false, error: '캘린더에서 그 행사를 못 찾았어요' });
      setPickupMemo_(ev, b.desc || '');
    }
    else if (b.action === 'calPickupDel') {   // 앱에서 픽업 삭제 → 메모의 픽업 안내만 지움
      oldPickupEvent_(b.key);
      const ev = findEvent_(b.key);
      if (ev) setPickupMemo_(ev, '');
    }
    else if (b.action === 'movePickups') {    // (한 번만) 예전 [픽업] 따로 일정 → 같은 날 원래 행사 메모로 옮기고 지움
      const props = PropertiesService.getScriptProperties(), all = props.getProperties();
      const byId = {}; Object.keys(all).filter(k => k.indexOf('pk_') === 0).forEach(k => { byId[all[k]] = k.slice(3); });
      const res = [];
      cal_().getEvents(new Date(b.from + 'T00:00:00+09:00'), new Date(b.to + 'T00:00:00+09:00')).forEach(pe => {
        const t = pe.getTitle(); if (!/^\s*\[픽업\]/.test(t)) return;
        let ev = byId[pe.getId()] ? findEvent_(byId[pe.getId()]) : null;
        if (!ev) {  // 같은 날 행사 중 이름이 맞는 것
          const day = new Date(pe.getStartTime()); day.setHours(0, 0, 0, 0);
          const name = t.replace(/^.*→\s*/, '').trim(), words = name.replace(/[()]/g, ' ').split(/\s+/).filter(w => w.length >= 2);
          const cands = cal_().getEventsForDay(day).filter(x => !/^\s*\[픽업\]/.test(x.getTitle()));
          const hit = cands.filter(x => { const s2 = x.getTitle() + ' ' + x.getLocation() + ' ' + x.getDescription(); return words.some(w => s2.indexOf(w) >= 0); });
          ev = hit.length === 1 ? hit[0] : (cands.length === 1 ? cands[0] : null);
        }
        if (!ev) { res.push('못 옮김: ' + t); return; }
        const txt = (pe.getDescription() || '').split('\n').filter(l => !/^\s*(https?:\/\/|길 보기:)/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
        setPickupMemo_(ev, txt);
        if (byId[pe.getId()]) props.deleteProperty('pk_' + byId[pe.getId()]);
        pe.deleteEvent();
        res.push('옮김: ' + t + ' → ' + ev.getTitle());
      });
      return out_({ ok: true, res });
    }
    return out_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}
