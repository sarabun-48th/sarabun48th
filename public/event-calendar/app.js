import { SITE } from "/config.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const TZ = "Asia/Bangkok";
const TZ_OFFSET_H = 7; // Asia/Bangkok has no DST
const DAY = 86400000;
const MONTH_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const MONTH_TH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MONTH_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DOW_TH = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const TYPE_ORDER = ["schooltour", "fanmeet", "birthday", "roadshow", "handshake", "concert", "exhibition", "release", "other"];
const TYPE_TH = {
  schooltour: "School Tour",
  fanmeet: "แฟนมีต",
  birthday: "วันเกิด",
  roadshow: "Roadshow",
  handshake: "งานจับมือ",
  concert: "คอนเสิร์ต",
  exhibition: "นิทรรศการ",
  release: "ปล่อยผลงาน",
  other: "อื่น ๆ",
};
const TYPE_EN = {
  schooltour: "school tour schooltour",
  fanmeet: "fan meet fanmeet fansign",
  birthday: "birthday",
  roadshow: "roadshow",
  handshake: "handshake",
  concert: "concert",
  exhibition: "exhibition",
  release: "release premiere",
  other: "other",
};
const GROUP_TH = { BNK48: "BNK48", CGM48: "CGM48", both: "BNK48 & CGM48" };

let DATA = null;
let EVENTS = [];
let memberById = new Map();
let sourceById = new Map();
let state = { q: "", group: "", type: "", province: "", view: "month", month: "", day: "" };
let sig = "";
const params = new URLSearchParams(location.search);
const mockedNow = parseNowParam();

function parseNowParam() {
  const raw = params.get("now");
  if (!raw) return null;
  const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
}

// "Bangkok wall-clock as UTC ms": every date in this page is compared in this frame.
function nowMs() {
  if (mockedNow != null) return mockedNow;
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

const isoToMs = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const msToIso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (iso, n) => msToIso(isoToMs(iso) + n * DAY);
const hm = (t) => {
  const [h, m] = t.split(":").map(Number);
  return (h * 60 + m) * 60000;
};
const todayIso = () => msToIso(nowMs());

function dateParts(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}
function fmtDate(iso, withYear = false) {
  const p = dateParts(iso);
  return `${p.d} ${MONTH_TH[p.m - 1]}${withYear ? " " + p.y : ""}`;
}
function fmtRange(e, withYear = false) {
  if (e.start === e.end) return fmtDate(e.start, withYear);
  const a = dateParts(e.start);
  const b = dateParts(e.end);
  if (a.m === b.m && a.y === b.y) return `${a.d}–${b.d} ${MONTH_TH[b.m - 1]}${withYear ? " " + b.y : ""}`;
  return `${fmtDate(e.start, false)} – ${fmtDate(e.end, withYear)}`;
}
const fmtTime = (t) => t.replace(/^0/, "");
function timeLabel(e) {
  if (!e.startTime) return "";
  return e.endTime ? `${fmtTime(e.startTime)}–${fmtTime(e.endTime)} น.` : `${fmtTime(e.startTime)} น.`;
}

// ---------- event timing ----------
const startMs = (e) => isoToMs(e.start) + (e.startTime ? hm(e.startTime) : 0);
const endMs = (e) => isoToMs(e.end) + (e.endTime ? hm(e.endTime) : DAY);
const dayCount = (e) => Math.round((isoToMs(e.end) - isoToMs(e.start)) / DAY) + 1;
const coversDay = (e, iso) => iso >= e.start && iso <= e.end;
const isPast = (e, now) => now >= endMs(e);

function isLive(e, now) {
  if (!e.startTime) return false;
  const day = msToIso(now);
  if (!coversDay(e, day)) return false;
  const t = now - isoToMs(day);
  if (t < hm(e.startTime)) return false;
  return e.endTime ? t < hm(e.endTime) : true;
}
// next future start instant (Bangkok wall ms) or null
function nextStart(e, now) {
  const st = e.startTime ? hm(e.startTime) : 0;
  if (!e.startTime) {
    const s = isoToMs(e.start);
    return s > now ? s : null;
  }
  for (let i = 0; i < dayCount(e); i++) {
    const t = isoToMs(addDays(e.start, i)) + st;
    if (t > now) return t;
  }
  return null;
}
function weekEndIso(today) {
  const dow = dateParts(today).dow; // Sunday = 0; week runs Mon–Sun
  return addDays(today, (7 - dow) % 7);
}
function flags(e, now) {
  const today = msToIso(now);
  const past = isPast(e, now);
  const todayFlag = !past && coversDay(e, today);
  const live = !past && isLive(e, now);
  const wEnd = weekEndIso(today);
  const week = !past && !todayFlag && e.end >= addDays(today, 1) && e.start <= wEnd;
  return { past, today: todayFlag, live, week };
}

function formatCountdown(fromMs, toMs) {
  let diff = Math.max(0, toMs - fromMs);
  if (diff === 0) return "ถึงเวลาแล้ว";
  const days = Math.floor(diff / DAY);
  diff -= days * DAY;
  const hours = Math.floor(diff / 3600000);
  diff -= hours * 3600000;
  const mins = Math.floor(diff / 60000);
  if (days > 0) return `อีก ${days} วัน ${hours} ชม.`;
  if (hours > 0) return mins ? `อีก ${hours} ชม. ${mins} น.` : `อีก ${hours} ชม.`;
  return `อีก ${Math.max(1, mins)} นาที`;
}

// ---------- search / filter ----------
const norm = (s) => String(s || "").toLowerCase().normalize("NFC");

function memberIdsOf(e) {
  const ids = new Set([...(e.members || []), ...(e.hostMembers || [])]);
  for (const d of e.days || []) for (const id of d.members || []) ids.add(id);
  return [...ids];
}
function memberOf(id) {
  return memberById.get(id) || { id, name: id, group: null, searchAliases: [] };
}
function memberBlob(m) {
  return norm([m.name, ...(m.searchAliases || [])].join(" "));
}

function blobFor(e) {
  const bits = [e.nameTh, e.name, e.shortTh, TYPE_TH[e.type], TYPE_EN[e.type], e.group === "both" ? "bnk48 cgm48 ร่วม" : e.group,
    e.venue, e.venueTh, e.province, e.provinceTh, e.membersLabel, e.membersLabelTh, ...(e.search || [])];
  for (const s of e.stops || []) bits.push(s.place, s.placeTh, s.provinceTh);
  for (const id of memberIdsOf(e)) bits.push(memberBlob(memberOf(id)));
  const first = dateParts(e.start);
  const last = dateParts(e.end);
  for (let ms = isoToMs(e.start); ms <= isoToMs(e.end); ms += DAY) {
    const p = dateParts(msToIso(ms));
    bits.push(`${p.d} ${MONTH_TH[p.m - 1]} ${MONTH_TH_FULL[p.m - 1]} ${MONTH_EN[p.m - 1]} ${MONTH_EN[p.m - 1].slice(0, 3)}`);
  }
  void first; void last;
  return norm(bits.filter(Boolean).join(" "));
}

function matches(e, skip = "") {
  if (skip !== "group" && state.group) {
    if (e.group !== state.group) return false; // exclusive: joint events only under BNK48 & CGM48
  }
  if (skip !== "type" && state.type && e.type !== state.type) return false;
  if (skip !== "province" && state.province && e.province !== state.province) return false;
  if (skip !== "q" && state.q.trim()) {
    const tokens = norm(state.q).split(/\s+/).filter(Boolean);
    if (!tokens.every((t) => e._blob.includes(t))) return false;
  }
  return true;
}
const filtered = () => EVENTS.filter((e) => matches(e));
const hasFilter = () => !!(state.q.trim() || state.group || state.type || state.province);

// ---------- ICS ----------
const icsEsc = (s) =>
  String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const enc = new TextEncoder();
function fold(line) {
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const l = enc.encode(ch).length;
    if (len + l > 75) { out.push(cur); cur = " "; len = 1; }
    cur += ch;
    len += l;
  }
  out.push(cur);
  return out.join("\r\n");
}
const ymd = (iso) => iso.replace(/-/g, "");
function utcStamp(ms) {
  const d = new Date(ms);
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${z(d.getUTCMonth() + 1)}${z(d.getUTCDate())}T${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(d.getUTCSeconds())}Z`;
}
// Bangkok wall time -> true UTC instant
const bkkToUtc = (iso, t) => isoToMs(iso) + hm(t) - TZ_OFFSET_H * 3600000;
const isTimed = (e) => !!(e.startTime && e.endTime);

function membersText(e) {
  const names = (ids) => ids.map((id) => memberOf(id).name).join(", ");
  if (e.days && e.days.length) return e.days.map((d) => `${fmtDate(d.date)}: ${names(d.members)}`).join("\n");
  if (e.members && e.members.length) return names(e.members);
  if (e.membersLabelTh) return e.membersLabelTh;
  if (e.membersTbc) return "รายชื่อ: รอประกาศ" + (e.hostMembers ? ` (ตามชื่องาน: ${names(e.hostMembers)})` : "");
  return "";
}
function description(e) {
  const lines = [e.name];
  if (e.stops) for (const s of e.stops) lines.push(`${s.time}${s.timeUnconfirmed ? ` (ประกาศ School Tour: ${s.timeAlt} · รอตรวจสอบ)` : ""} ${s.placeTh}`);
  if (!isTimed(e) && e.startTime && !e.stops) lines.push(`เริ่ม ${fmtTime(e.startTime)} น.`);
  if (e.timeNoteTh) lines.push(e.timeNoteTh);
  const m = membersText(e);
  if (m) lines.push("สมาชิก: " + m);
  for (const p of e.pending || []) lines.push("รอตรวจสอบ: " + p.full);
  lines.push(DATA.meta.scheduleNoteTh);
  const src = (e.sources || []).map((id) => sourceById.get(id)).filter(Boolean);
  for (const s of src) lines.push(`${s.short}: ${s.url}`);
  return lines.join("\n");
}
function location_(e) {
  return `${e.venueTh || e.venue}, ${e.provinceTh || e.province}`;
}
function primaryUrl(e) {
  const s = (e.sources || []).map((id) => sourceById.get(id)).find(Boolean);
  return s ? s.url : "";
}
function vevent(e, stamp) {
  const L = [];
  L.push("BEGIN:VEVENT");
  L.push(`UID:${e.id}@sarabun48th.space`);
  L.push(`DTSTAMP:${stamp}`);
  if (isTimed(e)) {
    L.push(`DTSTART:${utcStamp(bkkToUtc(e.start, e.startTime))}`);
    L.push(`DTEND:${utcStamp(bkkToUtc(e.start, e.endTime))}`);
    if (dayCount(e) > 1) L.push(`RRULE:FREQ=DAILY;COUNT=${dayCount(e)}`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${ymd(e.start)}`);
    L.push(`DTEND;VALUE=DATE:${ymd(addDays(e.end, 1))}`); // exclusive end
  }
  L.push(`SUMMARY:${icsEsc(e.nameTh || e.name)}`);
  L.push(`LOCATION:${icsEsc(location_(e))}`);
  L.push(`DESCRIPTION:${icsEsc(description(e))}`);
  const url = primaryUrl(e);
  if (url) L.push(`URL:${url}`);
  L.push(`CATEGORIES:${icsEsc(TYPE_TH[e.type] || e.type)}`);
  L.push(`STATUS:${e.status === "unconfirmed" ? "TENTATIVE" : "CONFIRMED"}`);
  L.push("TRANSP:TRANSPARENT");
  L.push("END:VEVENT");
  return L;
}
function buildIcs(list, calName) {
  const stamp = utcStamp(Date.now());
  const L = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//sarabun48th//event-calendar//TH",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEsc(calName)}`,
    `X-WR-TIMEZONE:${TZ}`,
  ];
  for (const e of list) L.push(...vevent(e, stamp));
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
function download(filename, text) {
  const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function gcalUrl(e) {
  let dates;
  let extra = "";
  if (isTimed(e)) {
    dates = `${utcStamp(bkkToUtc(e.start, e.startTime))}/${utcStamp(bkkToUtc(e.start, e.endTime))}`;
    if (dayCount(e) > 1) extra = `&recur=${encodeURIComponent(`RRULE:FREQ=DAILY;COUNT=${dayCount(e)}`)}`;
  } else {
    dates = `${ymd(e.start)}/${ymd(addDays(e.end, 1))}`;
  }
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.nameTh || e.name,
    dates,
    details: description(e),
    location: location_(e),
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}${extra}`;
}

// ---------- rendering ----------
function groupCls(e) {
  return e.group === "BNK48" ? "bnk" : e.group === "CGM48" ? "cgm" : "both";
}
function memberChip(id, hitTokens) {
  const m = memberOf(id);
  const blob = memberBlob(m);
  const hit = hitTokens.length && hitTokens.some((t) => blob.includes(t));
  const cls = m.group === "CGM48" ? "cgm" : "bnk";
  return `<span class="member-chip ${cls}${hit ? " is-hit" : ""}"><i></i>${esc(m.name)}</span>`;
}
function statusTags(e, f) {
  const t = [];
  if (f.past) t.push(`<span class="tag-status is-done">จบแล้ว</span>`);
  if (f.live) t.push(`<span class="tag-status is-live">กำลังจัด</span>`);
  if (f.today) t.push(`<span class="tag-status is-today">วันนี้</span>`);
  if (f.week) t.push(`<span class="tag-status is-week">สัปดาห์นี้</span>`);
  return t.join("");
}
function dateBadge(e) {
  const a = dateParts(e.start);
  const b = dateParts(e.end);
  if (e.start === e.end) {
    return `<div class="date-badge"><span class="dow">${DOW_TH[a.dow]}</span><span class="d">${a.d}</span><span class="m">${MONTH_TH[a.m - 1]}</span></div>`;
  }
  const d = `${a.d}–${b.d}`;
  const m = a.m === b.m ? MONTH_TH[a.m - 1] : `${MONTH_TH[a.m - 1]}–${MONTH_TH[b.m - 1]}`;
  return `<div class="date-badge range"><span class="dow">${DOW_TH[a.dow]}–${DOW_TH[b.dow]}</span><span class="d">${d}</span><span class="m">${m}</span></div>`;
}
function lineupHtml(e, hitTokens) {
  const parts = [];
  if (e.days && e.days.length) {
    parts.push(e.days.map((d) => {
      const p = dateParts(d.date);
      return `<div class="day-lineup"><span class="day-label">${p.d} ${MONTH_TH[p.m - 1]} (${DOW_TH[p.dow]})</span><span class="member-chips">${d.members.map((id) => memberChip(id, hitTokens)).join("")}</span></div>`;
    }).join(""));
  } else if (e.members && e.members.length) {
    parts.push(`<div class="day-lineup"><span class="member-chips">${e.members.map((id) => memberChip(id, hitTokens)).join("")}</span></div>`);
    if (e.membersNoteTh) parts.push(`<p class="lineup-note">${esc(e.membersNoteTh)}</p>`);
  } else if (e.membersLabelTh) {
    parts.push(`<p class="lineup-label">${esc(e.membersLabelTh)}</p>`);
  }
  if (e.membersTbc) {
    const host = e.hostMembers && e.hostMembers.length
      ? `<div class="day-lineup"><span class="day-label">ตามชื่องาน</span><span class="member-chips">${e.hostMembers.map((id) => memberChip(id, hitTokens)).join("")}</span></div>`
      : "";
    parts.push(`${host}<p class="lineup-label"><span class="tag tbc">รอประกาศ</span> ${e.hostMembers ? "รายละเอียดผู้ร่วมงาน" : "รายชื่อสมาชิก"} <span class="muted-en">[To be announced]</span></p>`);
  }
  return parts.join("");
}
function stopsHtml(e) {
  if (!e.stops) return "";
  return `<ul class="stops">${e.stops.map((s) => `
    <li><span class="t">${esc(fmtTime(s.time))} น.</span>
      <span class="what">${esc(s.placeTh)}<span class="sub">${esc(s.provinceTh)}</span>
      ${s.timeUnconfirmed ? `<span class="tag pend">รอตรวจสอบ · ${esc(s.timeBadge || "เวลา")}</span>` : ""}</span></li>`).join("")}</ul>`;
}
function sourcesInline(e) {
  const links = (e.sources || []).map((id) => sourceById.get(id)).filter(Boolean).map((s) =>
    `<a href="${esc(s.url)}" target="_blank" rel="noopener"${s.kind === "fan" ? ' class="fan"' : ""}>${esc(s.short)}</a>`);
  return `<span class="srcs"><span class="srcs-label">ที่มา</span> ${links.join(" · ")}</span>`;
}

function placeLine(e) {
  return e.stops ? e.provinceTh : `${e.venueTh || e.venue} · ${e.provinceTh}`;
}

const isMobile = () => window.matchMedia("(max-width:720px)").matches;

function eventCard(e, now, opts = {}) {
  const f = flags(e, now);
  const tokens = norm(state.q).split(/\s+/).filter(Boolean);
  const cls = ["ev", groupCls(e)];
  if (f.past) cls.push("is-past");
  if (f.today) cls.push("is-today");
  if (f.live) cls.push("is-live");
  const t = timeLabel(e);
  const venueLine = esc(placeLine(e));
  const pend = e.pending || [];
  return `
  <article class="${cls.join(" ")}" title="${esc(e.nameTh || e.name)}" ${opts.noId ? "" : `id="ev-${esc(e.id)}"`} data-ev="${esc(e.id)}">
    ${dateBadge(e)}
    <div class="ev-body">
      <div class="ev-tags">
        <span class="tag grp ${groupCls(e)}">${esc(GROUP_TH[e.group] || e.group)}</span>
        <span class="tag">${esc(TYPE_TH[e.type] || e.type)}</span>
        ${statusTags(e, f)}
      </div>
      <h3 class="ev-title">${esc(e.nameTh || e.name)}</h3>
      <p class="ev-meta">${t ? `<strong class="time">${esc(t)}</strong> · ` : `<span class="notime">ไม่ระบุเวลา</span> · `}${venueLine}</p>
      ${stopsHtml(e)}
      ${lineupHtml(e, tokens)}
      ${pend.length ? `<ul class="pending">${pend.map((p) => `<li><span class="tag pend">รอตรวจสอบ</span> ${esc(p.short)}</li>`).join("")}</ul>` : ""}
      <div class="actions">
        <details class="addcal">
          <summary class="btn ghost small">เพิ่มลงปฏิทิน</summary>
          <div class="addcal-menu">
            <button type="button" data-ics="${esc(e.id)}">ดาวน์โหลด .ics</button>
            <a href="${esc(gcalUrl(e))}" target="_blank" rel="noopener">Google Calendar</a>
          </div>
        </details>
      </div>
      <details class="more"${isMobile() ? "" : " open"}>
        <summary>รายละเอียดและที่มา</summary>
        <div class="more-body">
          <p class="ev-en">${esc(e.name)}</p>
          ${e.timeNoteTh ? `<p class="ev-note">${esc(e.timeNoteTh)}</p>` : ""}
          ${(e.notesTh || []).map((n) => `<p class="ev-note">${esc(n)}</p>`).join("")}
          ${pend.map((p) => `<p class="ev-note"><strong>รอตรวจสอบ:</strong> ${esc(p.full)}</p>`).join("")}
          ${sourcesInline(e)}
        </div>
      </details>
    </div>
  </article>`;
}

function sortEvents(list) {
  const tk = (e) => e.startTime || "99:99"; // timed events first within a day
  return [...list].sort((a, b) => a.start.localeCompare(b.start) || tk(a).localeCompare(tk(b)) || a.end.localeCompare(b.end) || a.id.localeCompare(b.id));
}

function monthKeys() {
  const keys = new Set();
  for (const e of EVENTS) {
    let ms = isoToMs(e.start.slice(0, 7) + "-01");
    const endM = e.end.slice(0, 7);
    for (;;) {
      const k = msToIso(ms).slice(0, 7);
      keys.add(k);
      if (k >= endM) break;
      const d = new Date(ms);
      ms = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    }
  }
  return [...keys].sort();
}
const monthLabel = (k) => {
  const [y, m] = k.split("-").map(Number);
  return `${MONTH_TH_FULL[m - 1]} ${y}`;
};

function renderHero() {
  const now = nowMs();
  const today = msToIso(now);
  $("schedule-note").textContent = DATA.meta.scheduleNoteTh;
  const live = EVENTS.filter((e) => isLive(e, now) && !isPast(e, now));
  let next = null;
  for (const e of sortEvents(EVENTS)) {
    const t = nextStart(e, now);
    if (t != null && (next == null || t < next.t)) next = { e, t };
  }
  const todayList = sortEvents(EVENTS.filter((e) => flags(e, now).today));
  const weekList = sortEvents(EVENTS.filter((e) => flags(e, now).week));
  const chip = (e) => `<button type="button" class="hl-chip" data-focus="${esc(e.id)}">${esc(e.shortTh || e.nameTh)}${e.startTime ? ` <span class="hl-time">${esc(fmtTime(e.startTime))}</span>` : ""}</button>`;

  let main;
  if (next) {
    const e = next.e;
    const same = EVENTS.filter((x) => x.id !== e.id && nextStart(x, now) === next.t).length;
    main = `
      <p class="kicker">งานถัดไป</p>
      <p class="countdown" id="countdown" data-target="${next.t}">${esc(formatCountdown(now, next.t))}</p>
      <p class="next-title">${esc(e.nameTh || e.name)}</p>
      <p class="next-meta">${esc(fmtDate(msToIso(next.t), true))}${e.startTime ? ` · ${esc(fmtTime(e.startTime))} น.` : ""} · ${esc(placeLine(e))}${same ? ` · วันเดียวกันอีก ${same} งาน` : ""}</p>`;
  } else {
    const all = EVENTS.length && EVENTS.every((e) => isPast(e, now));
    main = `
      <p class="kicker">งานถัดไป</p>
      <p class="countdown" id="countdown">${all ? "ตารางนี้จบแล้ว" : "ไม่มีงานที่จะถึง"}</p>
      <p class="next-meta">ไม่มีงานเริ่มหลังเวลานี้ในตารางพ.ย.–ธ.ค. 2026 ดูตารางล่าสุดจากประกาศทางการ</p>`;
  }
  const liveHtml = live.length
    ? `<p class="live-line"><span class="tag-status is-live">กำลังจัด</span> ${live.map((e) => esc(e.nameTh || e.name)).join(" · ")}</p>`
    : "";
  $("next").innerHTML = `
    <div class="next-card">
      ${main}
      ${liveHtml}
      <div class="hl-rows">
        <div class="hl-row"><span class="tag-status is-today">วันนี้ · ${esc(fmtDate(today))}</span>${todayList.length ? todayList.map(chip).join("") : `<span class="none">ไม่มีงาน</span>`}</div>
        <div class="hl-row"><span class="tag-status is-week">สัปดาห์นี้</span>${weekList.length ? weekList.map(chip).join("") : `<span class="none">ไม่มีงานที่เหลือ</span>`}</div>
      </div>
      ${mockedNow != null ? `<p class="mock-note">ทดสอบด้วย ?now= ${esc(params.get("now"))} (เวลาไทย)</p>` : ""}
    </div>`;
}

function tickCountdown() {
  const el = $("countdown");
  if (!el || !el.dataset.target) return;
  el.textContent = formatCountdown(nowMs(), Number(el.dataset.target));
}
function stateSig() {
  const now = nowMs();
  return EVENTS.map((e) => {
    const f = flags(e, now);
    return `${e.id}:${+f.past}${+f.today}${+f.live}${+f.week}`;
  }).join("|") + "|" + todayIso();
}

function chipBtn(attr, value, label, count, on) {
  return `<button type="button" class="chip${on ? " is-on" : ""}${count === 0 && !on ? " is-zero" : ""}" data-${attr}="${esc(value)}">${esc(label)}<span class="chip-count">${count}</span></button>`;
}
function renderFilters() {
  const countWhere = (skip, pred) => EVENTS.filter((e) => matches(e, skip) && pred(e)).length;
  const groupChips = [
    chipBtn("group", "", "ทั้งหมด", countWhere("group", () => true), state.group === ""),
    chipBtn("group", "BNK48", "BNK48", countWhere("group", (e) => e.group === "BNK48"), state.group === "BNK48"),
    chipBtn("group", "CGM48", "CGM48", countWhere("group", (e) => e.group === "CGM48"), state.group === "CGM48"),
    chipBtn("group", "both", "BNK48 & CGM48", countWhere("group", (e) => e.group === "both"), state.group === "both"),
  ].join("");
  const types = TYPE_ORDER.filter((t) => EVENTS.some((e) => e.type === t));
  const typeChips = [chipBtn("type", "", "ทุกประเภท", countWhere("type", () => true), state.type === "")]
    .concat(types.map((t) => chipBtn("type", t, TYPE_TH[t], countWhere("type", (e) => e.type === t), state.type === t))).join("");
  const provinces = [];
  for (const e of EVENTS) if (!provinces.find((p) => p.v === e.province)) provinces.push({ v: e.province, th: e.provinceTh });
  const provChips = [chipBtn("province", "", "ทุกจังหวัด", countWhere("province", () => true), state.province === "")]
    .concat(provinces.map((p) => chipBtn("province", p.v, p.th, countWhere("province", (e) => e.province === p.v), state.province === p.v))).join("");
  $("filters").innerHTML = `
    <div class="filter-row"><span class="filter-label">วง</span><div class="chip-scroll">${groupChips}</div></div>
    <div class="filter-row"><span class="filter-label">ประเภท</span><div class="chip-scroll">${typeChips}</div></div>
    <div class="filter-row"><span class="filter-label">จังหวัด</span><div class="chip-scroll">${provChips}</div></div>
    <p class="facet-hint">ตัวเลขบนชิป = จำนวนงานถ้าเลือกชิปนั้น (นับรวมคำค้นและตัวกรองของแถวอื่น) · BNK48 และ CGM48 หมายถึงเฉพาะงานของวงนั้น งานที่จัดร่วมอยู่ใต้ BNK48 &amp; CGM48</p>
    ${hasFilter() ? `<div class="filter-row"><button type="button" class="btn ghost small" data-clear>ล้างตัวกรอง</button></div>` : ""}`;
  const nf = [state.group, state.type, state.province].filter(Boolean).length;
  const tg = $("filters-toggle");
  tg.textContent = nf ? `ตัวกรอง (${nf})` : "ตัวกรอง";
  tg.classList.toggle("is-active", nf > 0);
}

function renderViewBar() {
  for (const v of ["month", "list"]) {
    const b = $("tab-" + v);
    b.classList.toggle("is-on", state.view === v);
    b.setAttribute("aria-selected", String(state.view === v));
  }
  const list = filtered();
  const ex = $("export-all");
  ex.textContent = `ดาวน์โหลด .ics ทั้งหมดที่กรอง (${list.length})`;
  ex.disabled = list.length === 0;
  const total = EVENTS.length;
  $("count").textContent = hasFilter()
    ? `แสดง ${list.length} จาก ${total} งาน · กำลังกรองอยู่`
    : `แสดงทั้งหมด ${total} งาน`;
}

function eventsOnDay(list, iso) {
  return sortEvents(list.filter((e) => coversDay(e, iso)));
}

function renderMonth(list, now) {
  const months = monthKeys();
  const today = msToIso(now);
  const inMonth = (k) => list.filter((e) => e.start.slice(0, 7) <= k && e.end.slice(0, 7) >= k);
  const tabs = months.map((k) => {
    const n = inMonth(k).length;
    return `<button type="button" class="month-tab${state.month === k ? " is-on" : ""}" data-month="${k}">${esc(monthLabel(k))}<span class="chip-count">${n}</span></button>`;
  }).join("");
  const here = inMonth(state.month).length;
  let banner = "";
  if (here === 0 && list.length > 0) {
    const links = months.filter((k) => k !== state.month && inMonth(k).length)
      .map((k) => `<button type="button" class="link-btn" data-month="${k}">ดู ${MONTH_TH[Number(k.slice(5)) - 1]} (${inMonth(k).length})</button>`).join(" ");
    banner = `<p class="empty-month" role="status">เดือนนี้ไม่มีงานที่ตรง · ${links}</p>`;
  }
  const [y, m] = state.month.split("-").map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const isoOf = (d) => `${state.month}-${String(d).padStart(2, "0")}`;
  const monthEvs = sortEvents(inMonth(state.month));
  const weekCount = Math.ceil((lead + dim) / 7);
  let weeks = "";
  for (let w = 0; w < weekCount; w++) {
    let cells = "";
    const colIso = [];
    for (let c = 0; c < 7; c++) {
      const d = w * 7 + c - lead + 1;
      if (d < 1 || d > dim) { colIso.push(null); cells += `<span class="cell blank" aria-hidden="true"></span>`; continue; }
      const iso = isoOf(d);
      colIso.push(iso);
      const evs = eventsOnDay(list, iso);
      const cls = ["cell"];
      if (iso < today) cls.push("is-past");
      if (iso === today) cls.push("is-today");
      if (iso === state.day) cls.push("is-sel");
      if (evs.length) cls.push("has-ev");
      const dots = evs.slice(0, 4).map((e) => `<i class="dot ${groupCls(e)}"></i>`).join("");
      const label = `${fmtDate(iso)} ${evs.length ? evs.length + " งาน" : "ไม่มีงาน"}`;
      cells += `<button type="button" class="${cls.join(" ")}" data-day="${iso}" aria-label="${esc(label)}" aria-pressed="${iso === state.day}"><span class="num">${d}</span><span class="dots">${dots}</span></button>`;
    }
    // segments of events inside this week row (desktop bars)
    const valid = colIso.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    const segs = [];
    for (const e of monthEvs) {
      const cols = valid.filter((i) => colIso[i] >= e.start && colIso[i] <= e.end);
      if (!cols.length) continue;
      const c1 = cols[0];
      const c2 = cols[cols.length - 1];
      segs.push({ e, c1, c2, contL: e.start < colIso[c1], contR: e.end > colIso[c2] });
    }
    segs.sort((a, b) => a.c1 - b.c1 || (b.c2 - b.c1) - (a.c2 - a.c1) || (a.e.startTime || "99").localeCompare(b.e.startTime || "99") || a.e.id.localeCompare(b.e.id));
    const laneEnd = [];
    for (const sg of segs) {
      let l = laneEnd.findIndex((end) => end < sg.c1);
      if (l < 0) { l = laneEnd.length; laneEnd.push(-1); }
      laneEnd[l] = sg.c2;
      sg.lane = l;
    }
    const bars = segs.map((sg) => {
      const e = sg.e;
      const cls = ["bar", groupCls(e)];
      if (sg.contL) cls.push("cont-l");
      if (sg.contR) cls.push("cont-r");
      if (e.end < today) cls.push("is-past");
      const tip = `${e.nameTh || e.name} · ${fmtRange(e)}${e.startTime ? " · " + timeLabel(e) : ""}`;
      return `<button type="button" class="${cls.join(" ")}" style="grid-column:${sg.c1 + 1} / span ${sg.c2 - sg.c1 + 1};grid-row:${sg.lane + 1}" data-day="${colIso[sg.c1]}" title="${esc(tip)}" aria-label="${esc(tip)}">${esc(e.shortTh || e.nameTh)}</button>`;
    }).join("");
    weeks += `<div class="week" style="--lanes:${laneEnd.length}"><div class="week-cells">${cells}</div><div class="week-bars">${bars}</div></div>`;
  }
  const dayEvs = eventsOnDay(list, state.day);
  const dp = dateParts(state.day);
  const panel = `
    <div class="day-panel" id="day-panel">
      <h3 class="day-title">${dp.d} ${MONTH_TH_FULL[dp.m - 1]} ${dp.y} <small>(${DOW_TH[dp.dow]})${state.day === today ? " · วันนี้" : ""} · ${dayEvs.length} งาน</small></h3>
      ${dayEvs.length ? `<div class="ev-list">${dayEvs.map((e) => eventCard(e, now, { noId: true })).join("")}</div>` : `<p class="empty">ไม่มีงานในวันนี้${hasFilter() ? " (ตามตัวกรองที่เลือก)" : ""}</p>`}
    </div>`;
  const legend = `<p class="legend"><span><i class="dot bnk"></i>BNK48</span><span><i class="dot cgm"></i>CGM48</span><span><i class="dot both"></i>BNK48 &amp; CGM48</span></p>`;
  $("view").innerHTML = `
    <div class="month-tabs" role="tablist">${tabs}</div>
    ${banner}
    <div class="cal${here === 0 ? " is-empty" : ""}" role="group" aria-label="${esc(monthLabel(state.month))}">
      <div class="dow-row" aria-hidden="true">${DOW_TH.map((x) => `<span>${x}</span>`).join("")}</div>
      <div class="grid">${weeks}</div>
    </div>
    ${legend}
    ${panel}`;
}

function renderList(list, now) {
  if (!list.length) {
    $("view").innerHTML = `<p class="empty">ไม่พบงานที่ตรงกับคำค้นหรือตัวกรอง</p>`;
    return;
  }
  const groups = new Map();
  for (const e of sortEvents(list)) {
    const k = e.start.slice(0, 7);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  $("view").innerHTML = [...groups.entries()].map(([k, evs]) => `
    <h3 class="month-head">${esc(monthLabel(k))} <small>${evs.length} งาน</small></h3>
    <div class="ev-list">${evs.map((e) => eventCard(e, now)).join("")}</div>`).join("");
}

function renderView() {
  const now = nowMs();
  const list = filtered();
  renderViewBar();
  if (state.view === "month") renderMonth(list, now);
  else renderList(list, now);
}

function renderStats() {
  const total = EVENTS.length;
  const months = monthKeys();
  const byMonth = months.map((k) => ({ k, n: EVENTS.filter((e) => e.start.slice(0, 7) === k).length }));
  const pend = EVENTS.filter((e) => (e.pending || []).length || e.membersTbc).length;
  const prov = new Set(EVENTS.map((e) => e.province)).size;
  const cards = [
    { label: "งานทั้งหมด", value: total },
    ...byMonth.map((b) => ({ label: `เริ่มในเดือน${MONTH_TH_FULL[Number(b.k.slice(5)) - 1]}`, value: b.n })),
    { label: "จังหวัด", value: prov },
    { label: "มีรายการรอประกาศ/รอตรวจสอบ", value: pend },
  ];
  $("stat-cards").innerHTML = cards.map((c) => `
    <div class="stat-card"><p class="label">${esc(c.label)}</p><p class="value">${c.value}</p></div>`).join("");
  $("stats-hint").textContent = `นับจาก ${total} งานในไฟล์ข้อมูล ไม่ขึ้นกับตัวกรอง · งานที่คาบเกี่ยวหลายวันนับครั้งเดียวที่วันเริ่ม`;
  const counts = TYPE_ORDER.map((t) => ({ t, n: EVENTS.filter((e) => e.type === t).length })).filter((x) => x.n > 0);
  const max = Math.max(1, ...counts.map((x) => x.n));
  $("type-bars").innerHTML = counts.map((x) => `
    <li><button type="button" class="type-row" data-type-pick="${x.t}">
      <span class="tl">${esc(TYPE_TH[x.t])}</span>
      <span class="bar"><i style="width:${Math.round((x.n / max) * 100)}%"></i></span>
      <span class="tn">${x.n}</span></button></li>`).join("");
}

function renderNotes() {
  $("schedule-note-2").textContent = DATA.meta.scheduleNoteTh;
  $("sources").innerHTML = DATA.sources.map((s) => `
    <li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>
    <span class="src-kind ${s.kind}">${s.kind === "official" ? "ทางการ" : "แฟนคลับ · ยังไม่ยืนยัน"}</span></li>`).join("");
  $("source-note").textContent = DATA.meta.sourceNote;
  $("footnotes").innerHTML = (DATA.meta.footnotes || []).map((f) => `<li>${esc(f)}</li>`).join("");
  $("hero-sub").textContent = `${DATA.meta.titleEn} · พ.ย.–ธ.ค. 2026`;
}

const X_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.727-8.835L1.254 2.25H8.08l4.253 5.622L18.244 2.25zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77z"/></svg>`;
function renderFooter() {
  $("social").innerHTML = Object.entries(SITE.social || {})
    .filter(([, v]) => v)
    .map(([k, v]) => {
      const href = esc(k === "email" && !String(v).startsWith("mailto:") ? "mailto:" + v : v);
      return `<a href="${href}" target="_blank" rel="noopener" aria-label="${esc(k)}">${k === "x" ? X_ICON : ""}<span>${k === "x" ? "@sarabun48th" : k === "facebook" ? "Facebook" : "อีเมล"}</span></a>`;
    }).join("");
  $("year").textContent = new Date().getFullYear();
}

function pickDay(month, list) {
  const today = todayIso();
  if (today.slice(0, 7) === month) return today;
  const evs = sortEvents(list.filter((e) => e.start.slice(0, 7) <= month && e.end.slice(0, 7) >= month));
  if (evs.length) {
    const e = evs[0];
    return e.start.slice(0, 7) === month ? e.start : `${month}-01`;
  }
  return `${month}-01`;
}

function renderAll() {
  renderHero();
  renderFilters();
  renderView();
  sig = stateSig();
}

// ---------- events ----------
function setView(v) {
  state.view = v;
  renderViewBar();
  renderView();
}
function focusEvent(id) {
  const e = EVENTS.find((x) => x.id === id);
  if (!e) return;
  if (!matches(e)) {
    state.q = ""; state.group = ""; state.type = ""; state.province = "";
    $("q").value = "";
    renderFilters();
  }
  state.view = "list";
  renderView();
  const el = document.getElementById("ev-" + id);
  if (el) {
    const d = el.querySelector("details.more");
    if (d) d.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1800);
  }
}

$("q").addEventListener("input", (ev) => {
  state.q = ev.target.value;
  renderFilters();
  renderView();
});
$("filters-toggle").addEventListener("click", () => {
  const open = $("filters").classList.toggle("is-open");
  $("filters-toggle").setAttribute("aria-expanded", String(open));
});
$("filters").addEventListener("click", (ev) => {
  const g = ev.target.closest("[data-group]");
  const t = ev.target.closest("[data-type]");
  const p = ev.target.closest("[data-province]");
  if (g) state.group = g.getAttribute("data-group");
  else if (t) state.type = t.getAttribute("data-type");
  else if (p) state.province = p.getAttribute("data-province");
  else if (ev.target.closest("[data-clear]")) { state.q = ""; state.group = ""; state.type = ""; state.province = ""; $("q").value = ""; }
  else return;
  renderFilters();
  renderView();
});
document.querySelector(".view-bar").addEventListener("click", (ev) => {
  const v = ev.target.closest("[data-view]");
  if (v) setView(v.getAttribute("data-view"));
});
$("export-all").addEventListener("click", () => {
  const list = sortEvents(filtered());
  if (!list.length) return;
  download(hasFilter() ? "bnk48-cgm48-events-filtered.ics" : "bnk48-cgm48-events-nov-dec-2026.ics",
    buildIcs(list, hasFilter() ? "ปฏิทินงาน 48 (ตัวกรอง)" : "ปฏิทินงาน 48 พ.ย.–ธ.ค. 2026"));
});
$("view").addEventListener("click", (ev) => {
  const mt = ev.target.closest("[data-month]");
  if (mt) {
    state.month = mt.getAttribute("data-month");
    state.day = pickDay(state.month, filtered());
    renderView();
    return;
  }
  const dy = ev.target.closest("[data-day]");
  if (dy) {
    state.day = dy.getAttribute("data-day");
    renderView();
    const panel = $("day-panel");
    if (panel && window.matchMedia("(max-width:720px)").matches) panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  const ics = ev.target.closest("[data-ics]");
  if (ics) {
    const e = EVENTS.find((x) => x.id === ics.getAttribute("data-ics"));
    if (e) download(`${e.id}.ics`, buildIcs([e], e.nameTh || e.name));
    const d = ics.closest("details");
    if (d) d.open = false;
  }
});
$("next").addEventListener("click", (ev) => {
  const f = ev.target.closest("[data-focus]");
  if (f) focusEvent(f.getAttribute("data-focus"));
});
$("type-bars").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-type-pick]");
  if (!b) return;
  state.type = state.type === b.getAttribute("data-type-pick") ? "" : b.getAttribute("data-type-pick");
  state.view = "list";
  renderFilters();
  renderView();
  $("browse").scrollIntoView({ behavior: "smooth" });
});

// ---------- boot ----------
const data = await fetch("/event-calendar/data.json").then((r) => r.json());
DATA = data;
memberById = new Map((data.members || []).map((m) => [m.id, m]));
sourceById = new Map((data.sources || []).map((s) => [s.id, s]));
EVENTS = (data.events || []).map((e) => ({ ...e }));
for (const e of EVENTS) e._blob = blobFor(e);

const months = monthKeys();
const today = todayIso();
state.view = params.get("view") === "list" ? "list" : "month";
state.month = months.includes(params.get("month")) ? params.get("month")
  : months.includes(today.slice(0, 7)) ? today.slice(0, 7)
  : today < months[0] + "-01" ? months[0] : months[months.length - 1];
state.day = /^\d{4}-\d{2}-\d{2}$/.test(params.get("day") || "") && params.get("day").startsWith(state.month)
  ? params.get("day") : pickDay(state.month, EVENTS);
if (params.get("q")) { state.q = params.get("q"); $("q").value = state.q; }

renderNotes();
renderStats();
renderFooter();
renderAll();

window.matchMedia("(max-width:720px)").addEventListener("change", () => renderView());

setInterval(() => {
  if (stateSig() !== sig) renderAll();
  else tickCountdown();
}, 15000);
