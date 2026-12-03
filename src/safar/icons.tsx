/* Icons from Lucide (ISC licence, lucide.dev): one outline set for the map
   pins and the panels. svgIcon() gives the markup for Leaflet's divIcons;
   <Icon> renders the same markup in React. */
import {
  createElement, AlarmSmoke, BusFront, CalendarDays, Clock, Flame, GraduationCap, HeartHandshake, Hospital, Info, MapPin, Ruler,
  ShoppingBag, TrainFront, TreePine, TriangleAlert, Trophy, Users, Wind, X, Scan, Maximize, Minimize, Layers, SlidersHorizontal, Database, Sigma, Palette, Gauge, type IconNode
} from 'lucide';

export const ICONS = {
  school: GraduationCap, hospital: Hospital, elderly: HeartHandshake, park: TreePine, market: ShoppingBag, transit: TrainFront, bus: BusFront,
  stadium: Trophy, hotspot: Flame, alert: TriangleAlert, clock: Clock, calendar: CalendarDays, ruler: Ruler, pin: MapPin, people: Users,
  wind: Wind, smoke: AlarmSmoke, info: Info, close: X,
  fit: Scan, fullscreen: Maximize, exitFullscreen: Minimize, layers: Layers, sliders: SlidersHorizontal, data: Database, sum: Sigma, palette: Palette, gauge: Gauge
} satisfies Record<string, IconNode>;
export type IconName = keyof typeof ICONS;

const cache = new Map<string, string>();
export function svgIcon(name: IconName, size = 14, stroke = 2): string {
  const k = `${name}|${size}|${stroke}`;
  let s = cache.get(k);
  if (!s) {
    const el = createElement(ICONS[name], { width: size, height: size, 'stroke-width': stroke, 'aria-hidden': 'true', focusable: 'false' });
    s = el.outerHTML;
    cache.set(k, s);
  }
  return s;
}

export function Icon({ name, size = 14, stroke = 2, className, style }: { name: IconName; size?: number; stroke?: number; className?: string; style?: React.CSSProperties }) {
  return <span className={'ic' + (className ? ' ' + className : '')} style={style} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svgIcon(name, size, stroke) }} />;
}
