/** A part of the screen, pixels. */
export interface Room {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where on the border of the room lies the way out of its middle towards `angle`: radians by the clock, 0 is up.
 */
export function onBorder({ left, top, right, bottom }: Room, angle: number): { x: number; y: number } {
  const [w, h] = [(right - left) / 2, (bottom - top) / 2];
  const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
  const t = Math.min(w / Math.max(Math.abs(dx), 1e-6), h / Math.max(Math.abs(dy), 1e-6));
  return { x: left + w + dx * t, y: top + h + dy * t };
}

export const inside = ({ left, top, right, bottom }: Room, { x, y }: { x: number; y: number }): boolean =>
  x >= left && x <= right && y >= top && y <= bottom;

/** The way from one place to another by the compass, radians by the clock from the north; good for a city. */
export function compass(from: { lat: number; lng: number }, to: { lat: number; lng: number }): number {
  const east = (to.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180);
  return Math.atan2(east, to.lat - from.lat);
}
