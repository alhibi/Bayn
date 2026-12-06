import type { ActivityKey, HomeConfig, InteractionId, MoodKey, RitualKind, RoomId } from './types';

/* ------------------------------------------------------------------ */
/* Architecture                                                        */
/* ------------------------------------------------------------------ */

export interface RoomDef {
  id: RoomId;
  label: string;
  /** x/z extents of the walkable floor */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** camera focus for this room */
  focus: { x: number; z: number };
  /** orthographic half-height when the camera settles in this room */
  zoom: number;
  floor: 'oak' | 'stone' | 'deck';
}

export const ROOMS: Record<RoomId, RoomDef> = {
  living: {
    id: 'living',
    label: 'Living room',
    x0: 0,
    x1: 8.4,
    z0: 0,
    z1: 7.4,
    focus: { x: 4.0, z: 3.6 },
    zoom: 4.55,
    floor: 'oak',
  },
  kitchen: {
    id: 'kitchen',
    label: 'Kitchen',
    x0: 5.4,
    x1: 10.4,
    z0: -4.6,
    z1: 0,
    focus: { x: 7.7, z: -2.3 },
    zoom: 3.6,
    floor: 'stone',
  },
  bedroom: {
    id: 'bedroom',
    label: 'Bedroom',
    x0: 0,
    x1: 5.4,
    z0: -4.6,
    z1: 0,
    focus: { x: 2.6, z: -2.2 },
    zoom: 3.5,
    floor: 'oak',
  },
  balcony: {
    id: 'balcony',
    label: 'Balcony',
    x0: 8.4,
    x1: 13.2,
    z0: 0.4,
    z1: 5.6,
    focus: { x: 10.7, z: 3.0 },
    zoom: 3.7,
    floor: 'deck',
  },
};

export const ROOM_ORDER: RoomId[] = ['living', 'kitchen', 'bedroom', 'balcony'];

/* ------------------------------------------------------------------ */
/* Navigation graph                                                    */
/* ------------------------------------------------------------------ */

export interface NavNode {
  id: string;
  room: RoomId;
  x: number;
  z: number;
  /** vertical offset of the character's feet, eg. sofa seat height */
  y: number;
  /** a seat is drawn in the sitting pose when idle */
  seat?: boolean;
  /** preferred pose while resting at this node */
  pose?: 'sit' | 'sleep' | 'read' | 'relax';
  label?: string;
}

export const NAV_NODES: NavNode[] = [
  // Living room
  { id: 'l.entry', room: 'living', x: 2.55, z: 6.05, y: 0, label: 'Entry' },
  { id: 'l.center', room: 'living', x: 4.0, z: 5.15, y: 0 },
  { id: 'l.table', room: 'living', x: 4.0, z: 4.25, y: 0 },
  { id: 'l.leftPass', room: 'living', x: 2.55, z: 4.2, y: 0 },
  { id: 'l.rightPass', room: 'living', x: 5.45, z: 4.2, y: 0 },
  { id: 'l.rug', room: 'living', x: 4.0, z: 2.72, y: 0 },
  { id: 'l.sofaA', room: 'living', x: 3.15, z: 1.9, y: 0.44, seat: true, pose: 'sit', label: 'Left seat' },
  { id: 'l.sofaB', room: 'living', x: 4.75, z: 1.9, y: 0.44, seat: true, pose: 'sit', label: 'Right seat' },
  { id: 'l.shelf', room: 'living', x: 1.15, z: 2.35, y: 0 },
  { id: 'l.window', room: 'living', x: 1.2, z: 4.3, y: 0 },
  { id: 'l.sideTable', room: 'living', x: 6.15, z: 1.95, y: 0 },
  { id: 'l.east', room: 'living', x: 7.15, z: 1.9, y: 0 },
  { id: 'l.plant', room: 'living', x: 6.7, z: 5.9, y: 0 },
  { id: 'l.doorBedroom', room: 'living', x: 1.5, z: 0.62, y: 0 },
  { id: 'l.doorKitchen', room: 'living', x: 6.5, z: 0.62, y: 0 },
  { id: 'l.doorBalcony', room: 'living', x: 7.85, z: 2.5, y: 0 },

  // Kitchen
  { id: 'k.entry', room: 'kitchen', x: 6.5, z: -0.62, y: 0 },
  { id: 'k.center', room: 'kitchen', x: 7.85, z: -1.15, y: 0 },
  { id: 'k.table', room: 'kitchen', x: 6.5, z: -1.15, y: 0 },
  { id: 'k.counter', room: 'kitchen', x: 8.55, z: -3.2, y: 0 },
  { id: 'k.sink', room: 'kitchen', x: 7.95, z: -3.2, y: 0 },
  { id: 'k.stove', room: 'kitchen', x: 9.25, z: -3.2, y: 0 },
  { id: 'k.fridge', room: 'kitchen', x: 9.75, z: -2.35, y: 0 },
  { id: 'k.door', room: 'kitchen', x: 6.5, z: -0.2, y: 0 },

  // Bedroom
  { id: 'b.entry', room: 'bedroom', x: 1.75, z: -0.55, y: 0 },
  { id: 'b.center', room: 'bedroom', x: 2.95, z: -1.35, y: 0 },
  { id: 'b.bedA', room: 'bedroom', x: 2.1, z: -2.05, y: 0.52, seat: true, pose: 'sit', label: 'Left side' },
  { id: 'b.bedB', room: 'bedroom', x: 3.05, z: -2.05, y: 0.52, seat: true, pose: 'sit', label: 'Right side' },
  { id: 'b.wardrobe', room: 'bedroom', x: 1.25, z: -1.35, y: 0 },
  { id: 'b.window', room: 'bedroom', x: 0.85, z: -2.95, y: 0 },
  { id: 'b.nightL', room: 'bedroom', x: 1.25, z: -3.2, y: 0 },
  { id: 'b.nightR', room: 'bedroom', x: 4.0, z: -3.25, y: 0 },
  { id: 'b.chair', room: 'bedroom', x: 3.85, z: -0.95, y: 0 },
  { id: 'b.door', room: 'bedroom', x: 1.75, z: -0.2, y: 0 },

  // Balcony
  { id: 'o.entry', room: 'balcony', x: 9.05, z: 2.5, y: 0 },
  { id: 'o.center', room: 'balcony', x: 10.15, z: 2.6, y: 0 },
  { id: 'o.seat', room: 'balcony', x: 10.85, z: 2.75, y: 0.4, seat: true, pose: 'sit', label: 'Outdoor seat' },
  { id: 'o.table', room: 'balcony', x: 10.1, z: 3.65, y: 0 },
  { id: 'o.planters', room: 'balcony', x: 9.55, z: 4.45, y: 0 },
  { id: 'o.rail', room: 'balcony', x: 11.8, z: 4.75, y: 0 },
  { id: 'o.door', room: 'balcony', x: 8.75, z: 2.5, y: 0 },
];

export const NAV_BY_ID: Record<string, NavNode> = Object.fromEntries(
  NAV_NODES.map((n) => [n.id, n]),
);

export const NAV_EDGES: [string, string][] = [
  // living
  ['l.entry', 'l.center'],
  ['l.entry', 'l.window'],
  ['l.entry', 'l.doorBedroom'],
  ['l.center', 'l.table'],
  ['l.center', 'l.leftPass'],
  ['l.center', 'l.plant'],
  ['l.table', 'l.leftPass'],
  ['l.table', 'l.rightPass'],
  ['l.leftPass', 'l.rug'],
  ['l.rightPass', 'l.rug'],
  ['l.rug', 'l.sofaA'],
  ['l.rug', 'l.sofaB'],
  ['l.leftPass', 'l.shelf'],
  ['l.leftPass', 'l.window'],
  ['l.leftPass', 'l.doorBedroom'],
  ['l.rightPass', 'l.east'],
  ['l.rightPass', 'l.sideTable'],
  ['l.sideTable', 'l.east'],
  ['l.east', 'l.doorKitchen'],
  ['l.east', 'l.doorBalcony'],
  ['l.doorKitchen', 'l.east'],
  ['l.doorBalcony', 'l.east'],
  // doorways
  ['l.doorBedroom', 'b.door'],
  ['l.doorKitchen', 'k.door'],
  ['l.doorBalcony', 'o.door'],
  // kitchen
  ['k.door', 'k.entry'],
  ['k.entry', 'k.center'],
  ['k.entry', 'k.table'],
  ['k.center', 'k.counter'],
  ['k.center', 'k.fridge'],
  ['k.counter', 'k.sink'],
  ['k.counter', 'k.stove'],
  ['k.stove', 'k.fridge'],
  // bedroom
  ['b.door', 'b.entry'],
  ['b.entry', 'b.center'],
  ['b.entry', 'b.wardrobe'],
  ['b.center', 'b.bedA'],
  ['b.center', 'b.bedB'],
  ['b.center', 'b.chair'],
  ['b.bedA', 'b.bedB'],
  ['b.wardrobe', 'b.window'],
  ['b.wardrobe', 'b.nightL'],
  ['b.chair', 'b.nightR'],
  // balcony
  ['o.door', 'o.entry'],
  ['o.entry', 'o.center'],
  ['o.center', 'o.seat'],
  ['o.center', 'o.table'],
  ['o.table', 'o.planters'],
  ['o.table', 'o.rail'],
  ['o.planters', 'o.rail'],
  ['o.rail', 'o.seat'],
];

const ADJ: Record<string, string[]> = {};
for (const [a, b] of NAV_EDGES) {
  (ADJ[a] ||= []).push(b);
  (ADJ[b] ||= []).push(a);
}

export function isWalkable(a: string, b: string): boolean {
  return (ADJ[a] ?? []).includes(b);
}

export type PathFailureReason = 'unreachable' | 'invalid-node' | 'blocked';

/**
 * Pathfinding must never conflate "already there" with "no route".
 * `reachable: false` means the caller may not move the actor at all.
 */
export type PathResult =
  | { reachable: true; path: string[]; cost: number }
  | { reachable: false; reason: PathFailureReason };

export interface PathOptions {
  /** nav nodes temporarily closed to traffic (e.g. a door mid-cycle) */
  blocked?: Iterable<string>;
}

/** A* over the hand-authored navigation graph. */
export function findPath(from: string, to: string, options: PathOptions = {}): PathResult {
  if (!NAV_BY_ID[from] || !NAV_BY_ID[to]) return { reachable: false, reason: 'invalid-node' };
  const blocked = new Set(options.blocked ?? []);
  if (blocked.has(from) || blocked.has(to)) return { reachable: false, reason: 'blocked' };
  if (from === to) return { reachable: true, path: [from], cost: 0 };

  const open = new Set([from]);
  const cameFrom: Record<string, string> = {};
  const g: Record<string, number> = { [from]: 0 };
  const h = (id: string) => {
    const a = NAV_BY_ID[id];
    const b = NAV_BY_ID[to];
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.z - b.z);
  };
  const f: Record<string, number> = { [from]: h(from) };
  while (open.size) {
    let best = '';
    let bestF = Infinity;
    for (const id of open) {
      const v = f[id] ?? Infinity;
      if (v < bestF) {
        bestF = v;
        best = id;
      }
    }
    if (!best) break;
    if (best === to) {
      const path = [best];
      let cur = best;
      while (cameFrom[cur]) {
        cur = cameFrom[cur];
        path.unshift(cur);
      }
      return { reachable: true, path, cost: g[to] ?? 0 };
    }
    open.delete(best);
    for (const next of ADJ[best] ?? []) {
      if (blocked.has(next)) continue;
      const node = NAV_BY_ID[best];
      const nNext = NAV_BY_ID[next];
      if (!node || !nNext) continue;
      const tentative = (g[best] ?? 0) + Math.hypot(node.x - nNext.x, node.z - nNext.z);
      if (tentative < (g[next] ?? Infinity)) {
        cameFrom[next] = best;
        g[next] = tentative;
        f[next] = tentative + h(next);
        open.add(next);
      }
    }
  }
  return { reachable: false, reason: 'unreachable' };
}

export function pathLength(path: string[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) {
    const a = NAV_BY_ID[path[i - 1]];
    const b = NAV_BY_ID[path[i]];
    if (a && b) d += Math.hypot(a.x - b.x, a.z - b.z);
  }
  return d;
}

/* ------------------------------------------------------------------ */
/* Interactive objects                                                 */
/* ------------------------------------------------------------------ */

export interface WorldObject {
  id: string;
  room: RoomId;
  kind: string;
  label: string;
  x: number;
  z: number;
  /** bounding box used by the raycast hit proxy and by the renderer */
  w: number;
  h: number;
  d: number;
  interactions: InteractionId[];
  /** nav node the character stands at to use this object */
  stand: string;
  /** optional seat node offered by this object */
  seats?: string[];
  rotation?: number;
}

export const WORLD_OBJECTS: WorldObject[] = [
  {
    id: 'living.sofa',
    room: 'living',
    kind: 'sofa',
    label: 'Linen sofa',
    x: 4.0,
    z: 1.7,
    w: 3.1,
    h: 0.95,
    d: 1.25,
    interactions: ['sit', 'stand', 'affection'],
    stand: 'l.rug',
    seats: ['l.sofaA', 'l.sofaB'],
  },
  {
    id: 'living.coffeeTable',
    room: 'living',
    kind: 'coffeeTable',
    label: 'Walnut coffee table',
    x: 4.0,
    z: 3.42,
    w: 1.8,
    h: 0.4,
    d: 0.86,
    interactions: ['note', 'gift', 'music'],
    stand: 'l.table',
  },
  {
    id: 'living.bookshelf',
    room: 'living',
    kind: 'bookshelf',
    label: 'Bookshelf',
    x: 0.34,
    z: 2.3,
    w: 0.5,
    h: 2.05,
    d: 1.5,
    interactions: ['memories', 'read'],
    stand: 'l.shelf',
  },
  {
    id: 'living.window',
    room: 'living',
    kind: 'windowWall',
    label: 'West window',
    x: 0.12,
    z: 4.3,
    w: 0.16,
    h: 1.7,
    d: 1.7,
    interactions: ['window'],
    stand: 'l.window',
  },
  {
    id: 'living.sideTable',
    room: 'living',
    kind: 'sideTable',
    label: 'Side table',
    x: 6.05,
    z: 1.2,
    w: 0.66,
    h: 0.55,
    d: 0.66,
    interactions: ['lamp', 'gift'],
    stand: 'l.sideTable',
  },
  {
    id: 'living.plant',
    room: 'living',
    kind: 'plant',
    label: 'Fiddle-leaf fig',
    x: 7.45,
    z: 6.35,
    w: 0.9,
    h: 1.6,
    d: 0.9,
    interactions: ['water'],
    stand: 'l.plant',
  },
  {
    id: 'living.console',
    room: 'living',
    kind: 'console',
    label: 'Entry console',
    x: 1.5,
    z: 6.95,
    w: 1.5,
    h: 0.8,
    d: 0.42,
    interactions: ['note', 'gift'],
    stand: 'l.entry',
  },
  // Kitchen
  {
    id: 'kitchen.counter',
    room: 'kitchen',
    kind: 'counter',
    label: 'Kitchen counter',
    x: 7.5,
    z: -4.05,
    w: 3.7,
    h: 0.92,
    d: 0.7,
    interactions: ['coffee', 'tea', 'cook'],
    stand: 'k.counter',
  },
  {
    id: 'kitchen.sink',
    room: 'kitchen',
    kind: 'sink',
    label: 'Sink',
    x: 7.95,
    z: -4.05,
    w: 0.8,
    h: 0.94,
    d: 0.7,
    interactions: ['water', 'coffee'],
    stand: 'k.sink',
  },
  {
    id: 'kitchen.stove',
    room: 'kitchen',
    kind: 'stove',
    label: 'Stove',
    x: 9.25,
    z: -4.05,
    w: 1.0,
    h: 0.94,
    d: 0.7,
    interactions: ['cook'],
    stand: 'k.stove',
  },
  {
    id: 'kitchen.table',
    room: 'kitchen',
    kind: 'roundTable',
    label: 'Breakfast table',
    x: 6.6,
    z: -2.2,
    w: 1.2,
    h: 0.76,
    d: 1.2,
    interactions: ['tea', 'coffee', 'note', 'gift'],
    stand: 'k.table',
  },
  {
    id: 'kitchen.fridge',
    room: 'kitchen',
    kind: 'fridge',
    label: 'Refrigerator',
    x: 9.85,
    z: -1.75,
    w: 0.75,
    h: 1.9,
    d: 0.78,
    interactions: ['open'],
    stand: 'k.fridge',
  },
  // Bedroom
  {
    id: 'bedroom.bed',
    room: 'bedroom',
    kind: 'bed',
    label: 'Bed',
    x: 2.6,
    z: -3.3,
    w: 1.95,
    h: 0.95,
    d: 2.1,
    interactions: ['rest', 'sleep', 'note'],
    stand: 'b.center',
    seats: ['b.bedA', 'b.bedB'],
  },
  {
    id: 'bedroom.wardrobe',
    room: 'bedroom',
    kind: 'wardrobe',
    label: 'Wardrobe',
    x: 0.45,
    z: -1.45,
    w: 0.68,
    h: 2.1,
    d: 1.6,
    interactions: ['open'],
    stand: 'b.wardrobe',
  },
  {
    id: 'bedroom.chair',
    room: 'bedroom',
    kind: 'readingChair',
    label: 'Reading chair',
    x: 4.3,
    z: -1.3,
    w: 0.9,
    h: 0.9,
    d: 0.9,
    interactions: ['read', 'relax'],
    stand: 'b.chair',
  },
  {
    id: 'bedroom.window',
    room: 'bedroom',
    kind: 'windowWall',
    label: 'Bedroom window',
    x: 0.12,
    z: -2.9,
    w: 0.16,
    h: 1.6,
    d: 1.5,
    interactions: ['window'],
    stand: 'b.window',
  },
  {
    id: 'bedroom.nightstand',
    room: 'bedroom',
    kind: 'nightstand',
    label: 'Bedside table',
    x: 4.0,
    z: -4.0,
    w: 0.62,
    h: 0.58,
    d: 0.62,
    interactions: ['lamp', 'note'],
    stand: 'b.nightR',
  },
  // Balcony
  {
    id: 'balcony.seat',
    room: 'balcony',
    kind: 'outdoorSeat',
    label: 'Outdoor bench',
    x: 11.6,
    z: 2.7,
    w: 1.5,
    h: 0.85,
    d: 1.0,
    interactions: ['sit', 'read', 'affection'],
    stand: 'o.center',
    seats: ['o.seat'],
  },
  {
    id: 'balcony.table',
    room: 'balcony',
    kind: 'outdoorTable',
    label: 'Balcony table',
    x: 10.1,
    z: 3.7,
    w: 0.8,
    h: 0.55,
    d: 0.8,
    interactions: ['tea', 'coffee', 'note', 'gift'],
    stand: 'o.table',
  },
  {
    id: 'balcony.planters',
    room: 'balcony',
    kind: 'planters',
    label: 'Planter boxes',
    x: 10.4,
    z: 5.15,
    w: 2.6,
    h: 0.75,
    d: 0.5,
    interactions: ['water'],
    stand: 'o.planters',
  },
  {
    id: 'balcony.railing',
    room: 'balcony',
    kind: 'railing',
    label: 'Railing',
    x: 12.95,
    z: 4.4,
    w: 0.14,
    h: 1.05,
    d: 2.2,
    interactions: ['window'],
    stand: 'o.rail',
  },
  {
    id: 'balcony.lantern',
    room: 'balcony',
    kind: 'lantern',
    label: 'Lantern',
    x: 12.2,
    z: 1.2,
    w: 0.45,
    h: 0.6,
    d: 0.45,
    interactions: ['lamp'],
    stand: 'o.seat',
  },
];

export const OBJECT_BY_ID: Record<string, WorldObject> = Object.fromEntries(
  WORLD_OBJECTS.map((o) => [o.id, o]),
);

export interface Doorway {
  id: string;
  from: RoomId;
  to: RoomId;
  /** hotspot position in each room */
  a: { x: number; z: number };
  b: { x: number; z: number };
  /** portal node on each side of the threshold */
  navFrom: string;
  navTo: string;
  label: string;
  /** which jamb carries the hinge, and which room the leaf swings into */
  hinge: 1 | -1;
  opensInto: RoomId;
  /** true for the glazed sliding door to the balcony */
  sliding?: boolean;
}

export const DOORWAYS: Doorway[] = [
  {
    id: 'door.bedroom',
    from: 'living',
    to: 'bedroom',
    a: { x: 1.5, z: 0.18 },
    b: { x: 1.75, z: -0.35 },
    navFrom: 'l.doorBedroom',
    navTo: 'b.door',
    label: 'Bedroom',
    hinge: 1,
    opensInto: 'bedroom',
  },
  {
    id: 'door.kitchen',
    from: 'living',
    to: 'kitchen',
    a: { x: 6.5, z: 0.18 },
    b: { x: 6.5, z: -0.35 },
    navFrom: 'l.doorKitchen',
    navTo: 'k.door',
    label: 'Kitchen',
    hinge: -1,
    opensInto: 'kitchen',
  },
  {
    id: 'door.balcony',
    from: 'living',
    to: 'balcony',
    a: { x: 8.28, z: 2.5 },
    b: { x: 8.55, z: 2.5 },
    navFrom: 'l.doorBalcony',
    navTo: 'o.door',
    label: 'Balcony',
    hinge: 1,
    opensInto: 'balcony',
    sliding: true,
  },
];

export function doorwayBetween(from: RoomId, to: RoomId): Doorway | null {
  return DOORWAYS.find((door) => door.from === from && door.to === to) ?? null;
}

export function doorwaysOf(room: RoomId): Doorway[] {
  return DOORWAYS.filter((door) => door.from === room || door.to === room);
}

/* ------------------------------------------------------------------ */
/* Moods, activities, rituals                                          */
/* ------------------------------------------------------------------ */

export const MOOD_META: Record<MoodKey, { label: string; tone: string }> = {
  happy: { label: 'Happy', tone: '#d8a445' },
  calm: { label: 'Calm', tone: '#7e9276' },
  excited: { label: 'Excited', tone: '#c1683f' },
  tired: { label: 'Tired', tone: '#7c7893' },
  missing: { label: 'Missing you', tone: '#b2706f' },
  distracted: { label: 'Distracted', tone: '#9a8b6c' },
  overwhelmed: { label: 'Overwhelmed', tone: '#8a6a63' },
  quiet: { label: 'Need quiet', tone: '#5f6d74' },
};

export const MOOD_KEYS = Object.keys(MOOD_META) as MoodKey[];

export const ACTIVITY_META: Record<ActivityKey, { label: string; room?: RoomId; pose?: string }> = {
  studying: { label: 'Studying', pose: 'read' },
  working: { label: 'Working', pose: 'sit' },
  reading: { label: 'Reading', pose: 'read' },
  gaming: { label: 'Playing a game', pose: 'sit' },
  relaxing: { label: 'Relaxing', pose: 'relax' },
  cooking: { label: 'Cooking', room: 'kitchen', pose: 'cook' },
  watching: { label: 'Watching something', pose: 'sit' },
  sleeping: { label: 'Sleeping', room: 'bedroom', pose: 'sleep' },
  break: { label: 'Taking a break', pose: 'relax' },
  dnd: { label: 'Do not disturb', pose: 'idle' },
  custom: { label: 'Custom', pose: 'idle' },
};

export const ACTIVITY_KEYS = Object.keys(ACTIVITY_META) as ActivityKey[];

export const RITUAL_META: Record<RitualKind, { label: string; cadence: 'daily' | 'weekly' }> = {
  question: { label: 'Question of the day', cadence: 'daily' },
  morning: { label: 'Morning greeting', cadence: 'daily' },
  evening: { label: 'Evening reflection', cadence: 'daily' },
  gratitude: { label: 'Small gratitude', cadence: 'daily' },
  weekly: { label: 'Weekly plan', cadence: 'weekly' },
};

export const RITUAL_PROMPTS: Record<RitualKind, string[]> = {
  question: [
    'What was the smallest good thing about today?',
    'Which song has been living in your head?',
    'What are you looking forward to this week?',
    'What place would you take me to right now?',
    'What made you laugh recently?',
    'What do you want more of, together?',
  ],
  morning: ['Say good morning the way only you can.', 'A line to start the day together.'],
  evening: ['Put the day down here.', 'What are you leaving behind tonight?'],
  gratitude: ['One small thing you are grateful for.', 'Someone who made today lighter.'],
  weekly: ['What should our week hold?', 'Pick one thing to do together this week.'],
};

/* ------------------------------------------------------------------ */
/* Home configuration                                                  */
/* ------------------------------------------------------------------ */

export const DEFAULT_HOME_CONFIG: HomeConfig = {
  sofaFabric: 'oat',
  wallTone: 'chalk',
  rug: 'sand',
  lamp: 'warm',
  plants: 'green',
  bedding: 'linen',
  balcony: 'teak',
  art: 'terracotta',
};

export const HOME_CONFIG_OPTIONS = {
  sofaFabric: ['oat', 'sage', 'clay', 'dusk', 'charcoal'],
  wallTone: ['chalk', 'warm-white', 'sand', 'olive'],
  rug: ['sand', 'clay', 'dusk', 'cream'],
  lamp: ['warm', 'soft', 'cool'],
  plants: ['green', 'olive', 'variegated'],
  bedding: ['linen', 'sage', 'clay', 'dusk'],
  balcony: ['teak', 'charcoal', 'cream'],
  art: ['terracotta', 'olive', 'dusk', 'ink'],
} as const;

export function validateHomeConfig(input: unknown): HomeConfig | null {
  if (!input || typeof input !== 'object') return null;
  const c = input as Record<string, unknown>;
  const out = { ...DEFAULT_HOME_CONFIG };
  for (const key of Object.keys(DEFAULT_HOME_CONFIG) as (keyof HomeConfig)[]) {
    const allowed = HOME_CONFIG_OPTIONS[key] as readonly string[];
    const value = c[key];
    if (typeof value === 'string' && allowed.includes(value)) {
      (out[key] as string) = value;
    } else {
      return null;
    }
  }
  return out;
}

export function roomOfNav(nav: string): RoomId | null {
  return NAV_BY_ID[nav]?.room ?? null;
}

export function isSeat(nav: string): boolean {
  return Boolean(NAV_BY_ID[nav]?.seat);
}

export const POSE_KEYS = [
  'idle',
  'stand',
  'walk',
  'sit',
  'read',
  'relax',
  'cook',
  'sleep',
  'greet',
  'wave',
  'react',
  'celebrate',
  'affection',
  'receive',
] as const;
