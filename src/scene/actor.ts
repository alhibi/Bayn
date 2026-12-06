import * as THREE from 'three';
import type { Appearance, MoodKey, PoseKey, RoomId } from '../../shared/types';
import { NAV_BY_ID, findPath, roomOfNav } from '../../shared/world';
import { CHAR_H, CHAR_W, drawBlinkFor, drawCharacter } from './character-art';
import { easeInOut, expressionForMood, lerpPose, poseFor, type PoseFrame } from './poses';

export const CHAR_PLANE_H = 2.04;
export const CHAR_PLANE_W = (CHAR_PLANE_H * CHAR_W) / CHAR_H;
const WALK_SPEED = 0.95;

interface Segment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  start: number;
  duration: number;
  node: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * One animated inhabitant. A plane with a live 2D canvas texture, grounded
 * in the 3D room so furniture correctly occludes it and the contact shadow
 * lands on the floor.
 */
export class CharacterActor {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly userId: string;
  appearance: Appearance;
  mood: MoodKey | null;
  navId: string;
  private targetPose: PoseKey = 'idle';
  private pose: PoseKey = 'idle';
  private walkNode: string;
  private segments: Segment[] = [];
  private x = 0;
  private z = 0;
  private facing = 1;
  private wasWalking = false;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private shadow: THREE.Mesh;
  private lastRaster = 0;
  private fromFrame: PoseFrame | null = null;
  private transitionStart = 0;
  private blinkOffset: number;

  constructor(
    userId: string,
    appearance: Appearance,
    navId: string,
    pose: PoseKey,
    mood: MoodKey | null,
    shadowMaterial: THREE.Material,
    azimuth: number,
  ) {
    this.userId = userId;
    this.appearance = appearance;
    this.mood = mood;
    this.navId = navId;
    this.walkNode = navId;
    this.targetPose = pose;
    this.pose = pose;
    const node = NAV_BY_ID[navId] ?? NAV_BY_ID['l.entry'];
    this.x = node.x;
    this.z = node.z;
    this.blinkOffset = Math.random() * 5;

    this.canvas = document.createElement('canvas');
    this.canvas.width = CHAR_W;
    this.canvas.height = CHAR_H;
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.anisotropy = 4;

    const material = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      alphaTest: 0.24,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(CHAR_PLANE_W, CHAR_PLANE_H), material);
    this.mesh.position.y = CHAR_PLANE_H / 2;
    this.mesh.rotation.y = azimuth;
    this.mesh.userData = { kind: 'character', userId };
    this.mesh.renderOrder = 2;

    const shadowGeometry = new THREE.PlaneGeometry(0.92, 0.58);
    this.shadow = new THREE.Mesh(shadowGeometry, shadowMaterial.clone());
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.014;
    this.shadow.renderOrder = 1;
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.46;

    this.group.add(this.shadow);
    this.group.add(this.mesh);
    this.group.position.set(this.x, 0, this.z);
    this.render(true);
  }

  private expression() {
    if (this.pose === 'sleep') return 'sleepy' as const;
    if (this.pose === 'greet' || this.pose === 'wave' || this.pose === 'celebrate') {
      return 'happy' as const;
    }
    if (this.pose === 'receive' || this.pose === 'react') return 'surprised' as const;
    if (this.pose === 'affection' || this.pose === 'read') return 'smile' as const;
    return expressionForMood(this.mood);
  }

  private currentFrame(time: number): PoseFrame {
    const node = NAV_BY_ID[this.navId] ?? NAV_BY_ID['l.entry'];
    const seat = node.y || 0.44;
    const walking = this.segments.length > 0;
    const target = poseFor(walking ? 'walk' : this.pose, time, seat, this.expression());
    if (!this.fromFrame) return target;
    const t = clamp((performance.now() - this.transitionStart) / 300, 0, 1);
    if (t >= 1) {
      this.fromFrame = null;
      return target;
    }
    return lerpPose(this.fromFrame, target, easeInOut(t));
  }

  private render(force = false): void {
    const now = performance.now();
    const interval = this.segments.length ? 42 : 78;
    if (!force && now - this.lastRaster < interval) return;
    this.lastRaster = now;
    const time = now / 1000 + this.blinkOffset;
    const frame = this.currentFrame(time);
    drawCharacter(this.ctx, this.appearance, frame, {
      blink: drawBlinkFor(time),
      flip: this.facing < 0,
    });
    this.texture.needsUpdate = true;
  }

  private beginTransition(): void {
    this.fromFrame = this.currentFrame(performance.now() / 1000 + this.blinkOffset);
    this.transitionStart = performance.now();
  }

  setDestination(navId: string, pose: PoseKey): void {
    const node = NAV_BY_ID[navId];
    if (!node) return;
    const sameNode = navId === this.navId;
    if (sameNode && this.segments.length === 0) {
      if (pose !== this.pose) {
        this.beginTransition();
        this.targetPose = pose;
        this.pose = pose;
      }
      this.render();
      return;
    }
    this.targetPose = pose;
    this.navId = navId;
    if (pose !== this.pose) {
      this.beginTransition();
      this.pose = pose;
    }
    const path = findPath(this.walkNode, navId);
    if (path.length <= 1) {
      this.x = node.x;
      this.z = node.z;
      this.walkNode = navId;
      this.segments = [];
      this.group.position.set(this.x, 0, this.z);
      this.render(true);
      return;
    }
    const now = performance.now();
    const segments: Segment[] = [];
    let fromX = this.x;
    let fromZ = this.z;
    let start = now;
    for (const id of path.slice(1)) {
      const next = NAV_BY_ID[id];
      if (!next) continue;
      const distance = Math.hypot(next.x - fromX, next.z - fromZ);
      const duration = Math.max(220, (distance / WALK_SPEED) * 1000);
      segments.push({ x0: fromX, z0: fromZ, x1: next.x, z1: next.z, start, duration, node: id });
      start += duration;
      fromX = next.x;
      fromZ = next.z;
    }
    this.segments = segments;
    this.render(true);
  }

  setImmediate(navId: string, pose: PoseKey): void {
    const node = NAV_BY_ID[navId] ?? NAV_BY_ID['l.entry'];
    this.navId = navId;
    this.walkNode = navId;
    this.targetPose = pose;
    this.pose = pose;
    this.segments = [];
    this.x = node.x;
    this.z = node.z;
    this.group.position.set(this.x, 0, this.z);
    this.fromFrame = null;
    this.render(true);
  }

  setAppearance(appearance: Appearance): void {
    this.appearance = appearance;
    this.render(true);
  }

  setMood(mood: MoodKey | null): void {
    if (this.mood === mood) return;
    this.mood = mood;
    this.render(true);
  }

  get room(): RoomId {
    return NAV_BY_ID[this.navId]?.room ?? 'living';
  }

  /** True when the character can be seen from the given room. */
  visibleIn(room: RoomId): boolean {
    if (roomOfNav(this.walkNode) === room) return true;
    if (this.segments.some((segment) => NAV_BY_ID[segment.node]?.room === room)) return true;
    return NAV_BY_ID[this.navId]?.room === room;
  }

  update(): void {
    const now = performance.now();
    const node = NAV_BY_ID[this.navId] ?? NAV_BY_ID['l.entry'];
    while (this.segments.length) {
      const segment = this.segments[0];
      const t = (now - segment.start) / segment.duration;
      if (t >= 1) {
        this.x = segment.x1;
        this.z = segment.z1;
        this.walkNode = segment.node;
        this.segments.shift();
        continue;
      }
      const eased = clamp(t, 0, 1);
      this.x = segment.x0 + (segment.x1 - segment.x0) * eased;
      this.z = segment.z0 + (segment.z1 - segment.z0) * eased;
      if (Math.abs(segment.x1 - segment.x0) > 0.05) {
        this.facing = segment.x1 < segment.x0 ? -1 : 1;
      }
      break;
    }
    const walking = this.segments.length > 0;
    if (this.wasWalking && !walking) {
      this.pose = this.targetPose;
      this.beginTransition();
    }
    this.wasWalking = walking;
    this.group.position.set(this.x, 0, this.z);
    if (node.seat && !walking) {
      this.shadow.position.y = 0.014;
      this.shadow.scale.setScalar(0.92);
    } else {
      this.shadow.scale.setScalar(1);
    }
    this.render();
  }

  headScreen(
    camera: THREE.Camera,
    width: number,
    height: number,
  ): { x: number; y: number; visible: boolean } {
    const node = NAV_BY_ID[this.navId] ?? NAV_BY_ID['l.entry'];
    const seated = node.seat && this.segments.length === 0;
    const y = seated ? node.y + 0.78 : 1.56 * this.appearance.height;
    const vector = new THREE.Vector3(this.x, y, this.z).project(camera);
    return {
      x: (vector.x * 0.5 + 0.5) * width,
      y: (-vector.y * 0.5 + 0.5) * height,
      visible: vector.z < 1,
    };
  }

  dispose(): void {
    this.group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else material?.dispose();
    });
    this.texture.dispose();
    this.group.removeFromParent();
  }
}
