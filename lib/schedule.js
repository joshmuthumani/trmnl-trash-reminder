import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";

dayjs.extend(utc);
dayjs.extend(timezone);

export const TZ = "America/Los_Angeles";
export const ACTIVE_WEEKDAY = 0;
export const ACTIVE_START = { hour: 6, minute: 0 };
export const ACTIVE_END = { hour: 21, minute: 30 };
const RECYCLE_ANCHOR_SUNDAY = "2025-08-24";

export const nowLocal = () => dayjs().tz(TZ);
const startOfLocalDay = (d = dayjs()) => d.tz(TZ).startOf("day");

export function isWithinActiveWindow(d = nowLocal()) {
  const local = d.tz(TZ);
  if (local.day() !== ACTIVE_WEEKDAY) return false;
  const currentMinute = local.hour() * 60 + local.minute();
  const startMinute = ACTIVE_START.hour * 60 + ACTIVE_START.minute;
  const endMinute = ACTIVE_END.hour * 60 + ACTIVE_END.minute;
  return currentMinute >= startMinute && currentMinute < endMinute;
}

function thisSunday(d = nowLocal()) {
  const local = d.tz(TZ);
  const delta = (local.day() - ACTIVE_WEEKDAY + 7) % 7;
  return local.subtract(delta, "day").startOf("day");
}

export function isRecycleSunday(d = nowLocal()) {
  const sunday = thisSunday(d);
  const anchor = startOfLocalDay(dayjs(RECYCLE_ANCHOR_SUNDAY));
  const weeks = sunday.diff(anchor, "week");
  return ((weeks % 2) + 2) % 2 === 0; // safe modulo
}

export function nextPickupText(d, forceRecycle) {
  const local = d.tz(TZ);
  const currentMinute = local.hour() * 60 + local.minute();
  const endMinute = ACTIVE_END.hour * 60 + ACTIVE_END.minute;
  let daysUntilSunday = (ACTIVE_WEEKDAY - local.day() + 7) % 7;
  if (daysUntilSunday === 0 && currentMinute >= endMinute) daysUntilSunday = 7;

  // Add calendar days in UTC, then resolve the pickup date with its own LA offset.
  const pickupDate = dayjs.utc(local.format("YYYY-MM-DD"))
    .add(daysUntilSunday, "day")
    .format("YYYY-MM-DD");
  const pickup = dayjs.tz(pickupDate, TZ);
  const label = forceRecycle || isRecycleSunday(pickup) ? "Trash + Recycle" : "Trash";
  return `Next: ${pickup.format("ddd MMM D")}, ${label}`;
}
