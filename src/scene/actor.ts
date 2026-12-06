import * as THREE from 'three';
import type { Appearance, MoodKey, PoseKey, RoomId } from '../../shared/types';
import { NAV_BY_ID } from '../../shared/world';
import { CHAR_H, CHAR_W, drawBlinkFor, drawCharacter } from './character-art';
import { ActorMotion, type MovementEvent, type MoveResult } from './motion';
import { easeInOut, expressionForMood, lerpPose, poseFor, type PoseFrame } from './poses';

export const CHAR_PLANE_H = 2.04;
export const CHAR_PLANE_W = (CHAR_PLANE_H * CHAR_W) / CHAR_H;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * One animated inhabitant. A plane with a live 2D canvas texture, grounded
 * in the 3D room so furniture correctly occludes it and the contact shadow
 * lands on the floor.
 *
 * Position truth lives in ActorMotion: this class only renders it.
 */
export class CharacterActor {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly userId: string;
  appearance: Appearance;
  mood: MoodKey | null;
  private motion: ActorMotion;
  private targetPose: PoseKey = 'idle';
  private pose: PoseKey = 'idle';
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
    this.motion = new ActorMotion(navId);
    this.targetPose = pose;
    this.pose = pose;
    this.blinkOffset = Math.random() * 5;

    const start = this.motion.position;
    this.group.position.set(start.x, 0, start.z);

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
    this.render(true);
  }

  /** Truthful current location, never the intended destination. */
  get navId(): string {
    return this.motion.currentNav;
  }

  get targetNav(): string {
    return this.motion.targetNav;
  }

  get status() {
    return this.motion.state.status;
  }

  get isAnimating(): boolean {
    // A hidden actor must not keep the render loop awake; its pose transition
    // completes on the next visible frame instead.
    return this.motion.isMoving || (this.fromFrame !== null && this.group.visible);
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
    const node = NAV_BY_ID[this.motion.currentNav] ?? NAV_BY_ID['l.entry'];
    const seat = node.y || 0.44;
    const walking = this.motion.isMoving;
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
    if (!this.group.visible) return;
    const now = performance.now();
    const interval = this.motion.isMoving ? 42 : 78;
    if (!force && now - this.lastRaster < interval) return;
    this.lastRaster = now;
    const time = now / 1000 + this.blinkOffset;
    const frame = this.currentFrame(time);
    drawCharacter(this.ctx, this.appearance, frame, {
      blink: drawBlinkFor(time),
      flip: this.motion.position.facing < 0,
    });
    this.texture.needsUpdate = true;
  }

  private beginTransition(): void {
    this.fromFrame = this.currentFrame(performance.now() / 1000 + this.blinkOffset);
    this.transitionStart = performance.now();
  }

  /**
   * Ask the body to walk to a node. The actor never teleports for an
   * unreachable target and never claims the room before arrival.
   */
  setDestination(navId: string, pose: PoseKey, at = performance.now()): MoveResult {
    const result = this.motion.moveTo(navId, at);
    if (result.ok) {
      if (result.alreadyThere) {
        if (pose !== this.pose) {
          this.beginTransition();
          this.pose = pose;
        }
      }
      this.targetPose = pose;
    }
    this.render();
    return result;
  }

  setImmediate(navId: string, pose: PoseKey): void {
    this.motion.snapTo(navId);
    this.targetPose = pose;
    this.pose = pose;
    this.fromFrame = null;
    const position = this.motion.position;
    this.group.position.set(position.x, 0, position.z);
    this.shadow.position.y = 0.014;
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
    return this.motion.currentRoom;
  }

  /** True when the character can be seen from the given room. */
  visibleIn(room: RoomId): boolean {
    return this.motion.visibleRooms().has(room);
  }

  /** Advance movement and animation. Safe while the actor is off-camera. */
  update(at = performance.now()): MovementEvent[] {
    const events = this.motion.update(at);
    const position = this.motion.position;
    const seated = this.motion.isSeated;
    const node = NAV_BY_ID[this.motion.currentNav];
    const floor = seated && node ? node.y : 0;
    this.group.position.set(position.x, floor, position.z);
    // Keep the contact shadow on the actual floor even when seated.
    this.shadow.position.y = 0.014 - floor;
    this.facingShadow();
    if (events.some((event) => event.type === 'arrived')) {
      this.pose = this.targetPose;
      this.beginTransition();
    }
    this.render();
    return events;
  }

  /** Mirror the contact shadow when the body faces the other way. */
  private facingShadow(): void {
    const squash = this.motion.position.facing;
    this.shadow.scale.x = squash === -1 ? -1 : 1;
  }

  headScreen(
    camera: THREE.Camera,
    width: number,
    height: number,
  ): { x: number; y: number; visible: boolean } {
    const node = NAV_BY_ID[this.motion.currentNav] ?? NAV_BY_ID['l.entry'];
    const seated = this.motion.isSeated;
    const y = seated ? node.y + 0.78 : 1.56 * this.appearance.height;
    const vector = new THREE.Vector3(this.group.position.x, y, this.group.position.z).project(camera);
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
