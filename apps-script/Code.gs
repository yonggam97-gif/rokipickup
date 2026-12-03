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

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function sheet_(name) { return SpreadsheetApp.openById('1awqWV0FP_g_Kyrs9mH8uPyw_BaAUoVgchb8N4CjpxE8').getSheetByName(name); }
function table_(name) {
  const v = sheet_(name).getDataRange().getDisplayValues();
  return v.slice(1);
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
  if ((e.parameter.token || '') !== TOKEN) { log_(act, false, '비밀번호 틀림'); return out_({ ok: false, error: '비밀번호가 맞지 않아요' }); }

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
    return out_({ ok: true, cal });
    } catch (err) {
      log_('cal ' + e.parameter.from, false, err);
      return out_({ ok: false, error: '캘린더 읽기 오류: ' + err });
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
  return out_({ ok: true, members, events });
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
      if (b.status === '확정' && b.departIso && b.arriveIso) {
        const cal = cal_();
        const old = g.getRange(b.row, 17).getValue();
        if (old) { try { cal.getEventById(old).deleteEvent(); } catch (err) {} }
        const ev = cal.createEvent('[픽업] ' + b.depart + ' 출발 → ' + (b.title || ''), new Date(b.departIso), new Date(b.arriveIso), { description: b.desc || b.order || '' });
        g.getRange(b.row, 17).setValue(ev.getId());
      }
    }
    else if (b.action === 'addEvent') {       // 앱에서 확정한 일정 기록
      const id = 'A' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'MMddHHmm');
      g.appendRow([id, b.date, b.arrive, b.show || '', b.title || '', b.place || '', b.addr || '', b.lat, b.lon, b.people || '', b.status || '확정', "'" + (b.depart || ''), b.plan || '', b.order || '', b.fuel || '', "'" + now]);
    }
    else if (b.action === 'calPickup') {      // 캘린더에서 고른 행사의 픽업 확정 → [픽업] 일정 (같은 행사는 덮어씀)
      const props = PropertiesService.getScriptProperties();
      const cal = cal_();
      const old = props.getProperty('pk_' + b.key);
      if (old) { try { cal.getEventById(old).deleteEvent(); } catch (err) {} }
      const ev = cal.createEvent('[픽업] ' + b.depart + ' 출발 → ' + (b.title || ''), new Date(b.departIso), new Date(b.arriveIso), { description: b.desc || '' });
      props.setProperty('pk_' + b.key, ev.getId());
    }
    else if (b.action === 'calPickupDel') {   // 앱에서 픽업 일정 삭제
      const props = PropertiesService.getScriptProperties();
      const old = props.getProperty('pk_' + b.key);
      if (old) { try { cal_().getEventById(old).deleteEvent(); } catch (err) {} props.deleteProperty('pk_' + b.key); }
    }
    return out_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}
