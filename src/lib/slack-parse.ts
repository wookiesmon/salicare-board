import { addDays, type Priority } from "./data";

export type ParsedTask = {
  title: string;
  due: string;
  dueGiven: boolean;
  priority: Priority;
  phaseId: string | null;
  labelNames: string[];
};

// Korean weekdays only in full (월요일), since 일, 월 and 수 are everyday words too.
const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0, 일요일: 0,
  mon: 1, monday: 1, 월요일: 1,
  tue: 2, tues: 2, tuesday: 2, 화요일: 2,
  wed: 3, wednesday: 3, 수요일: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, 목요일: 4,
  fri: 5, friday: 5, 금요일: 5,
  sat: 6, saturday: 6, 토요일: 6,
};

const RELATIVE: Record<string, number> = { today: 0, 오늘: 0, tomorrow: 1, tmr: 1, 내일: 1, 모레: 2 };

const PRIORITIES: Record<string, Priority> = {
  urgent: "p1", p1: "p1", 긴급: "p1", 급함: "p1", "!": "p1",
  low: "p3", p3: "p3", 나중: "p3",
  normal: "p2", p2: "p2",
};

function isoParts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** A date token, relative to today (yyyy-mm-dd). Returns null when the word is not a date. */
export function parseDateToken(word: string, today: string): string | null {
  const w = word.toLowerCase();
  if (w in RELATIVE) return addDays(today, RELATIVE[w]);
  if (w in WEEKDAYS) {
    const now = new Date(today + "T00:00:00").getDay();
    const ahead = (WEEKDAYS[w] - now + 7) % 7 || 7; // the next one, never today
    return addDays(today, ahead);
  }
  let m = w.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  // 12/28, 12.28, 12월28일
  m = w.match(/^(\d{1,2})[/.](\d{1,2})$/) ?? w.match(/^(\d{1,2})월(\d{1,2})일?$/);
  if (m) {
    const { y, m: tm, d: td } = isoParts(today);
    const month = +m[1];
    const day = +m[2];
    // A month/day already passed this year means next year.
    const year = month < tm || (month === tm && day < td) ? y + 1 : y;
    return valid(year, month, day);
  }
  return null;
}

function valid(y: number, m: number, d: number): string | null {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Reads `/task` text such as "동일제약 견적 확인 금요일 urgent #P5 #동일제약".
 * Dates, priority words and #tags can go anywhere; everything else is the title.
 * A #tag that is not a phase code is treated as a label name.
 */
export function parseTaskCommand(text: string, today: string, defaultDueDays = 7): ParsedTask {
  let due: string | null = null;
  let priority: Priority = "p2";
  let phaseId: string | null = null;
  const labelNames: string[] = [];
  const titleWords: string[] = [];

  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    if (word.startsWith("#") && word.length > 1) {
      const tag = word.slice(1);
      const phase = tag.match(/^p([0-8])$/i);
      if (phase) phaseId = `p${phase[1]}`;
      else labelNames.push(tag);
      continue;
    }
    const lower = word.toLowerCase();
    if (lower in PRIORITIES) {
      priority = PRIORITIES[lower];
      continue;
    }
    const date: string | null = due ? null : parseDateToken(word, today);
    if (date) {
      due = date;
      continue;
    }
    titleWords.push(word);
  }

  return {
    title: titleWords.join(" "),
    due: due ?? addDays(today, defaultDueDays),
    dueGiven: due !== null,
    priority,
    phaseId,
    labelNames,
  };
}

/** Today's date in Korea, as yyyy-mm-dd, whatever time zone the server runs in. */
export function todayInSeoul(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
}
