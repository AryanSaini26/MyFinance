// https://www.nyse.com/trade/hours-calendars. Scheduled core equity hours only, no unscheduled halts.
const closed = new Set(
  "2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24 2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25".split(
    " ",
  ),
);
const early = new Set([
  "2026-11-27",
  "2026-12-24",
  "2027-11-26",
  "2028-07-03",
  "2028-11-24",
]);
const ny = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
let cached, minute;
export function session(ms) {
  const start = Math.floor(ms / 60000) * 60000;
  if (cached && start === minute) return cached;
  const p = Object.fromEntries(
    ny.formatToParts(ms).map((x) => [x.type, x.value]),
  );
  const date = [p.year, p.month, p.day].join("-"),
    weekday = new Date(date + "T12:00Z").getUTCDay();
  const known = +p.year >= 2026 && +p.year <= 2028;
  const trading = known && weekday > 0 && weekday < 6 && !closed.has(date);
  const end = early.has(date) ? 780 : 960,
    clock = 60 * Number(p.hour) + Number(p.minute);
  const open = trading && clock >= 570 && clock < end;
  minute = start;
  return (cached = {
    date,
    open,
    expires: open ? start + (end - clock) * 60000 : 0,
    text: !known
      ? "Schedule unverified"
      : !trading
        ? "Scheduled day off"
        : clock < 570
          ? "Pre-market · 09:30 ET open"
          : open
            ? "Core · " + (end === 780 ? "13:00" : "16:00") + " ET close"
            : "Core closed",
  });
}
export const sampleEnd = Date.UTC(2026, 0, 5, 15, 0);
