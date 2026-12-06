import * as THREE from 'three';
import type {
  Appearance,
  DecorView,
  GiftView,
  HomeConfig,
  MoodKey,
  PoseKey,
  RoomId,
} from '../../shared/types';
import { DOORWAYS, NAV_BY_ID, ROOMS, WORLD_OBJECTS } from '../../shared/world';
import { CharacterActor } from './actor';
import { buildDecor, buildFurniture, createMaterials, updateMaterials, type Materials } from './furniture';
import { skyTexture } from './textures';
import { ambienceAt, cloneAmbience, lerpAmbience, type Ambience } from './ambience';
import { buildTrace, type Trace } from './traces';

const AZIMUTH = THREE.MathUtils.degToRad(33);
const ELEVATION = THREE.MathUtils.degToRad(41);
const WALL_H = 2.7;
const WALL_T = 0.16;

const DIR = new THREE.Vector3(
  Math.sin(AZIMUTH) * Math.cos(ELEVATION),
  Math.sin(ELEVATION),
  Math.cos(AZIMUTH) * Math.cos(ELEVATION),
).normalize();

const MOBILE_FOCUS: Record<RoomId, { x: number; z: number }> = {
  // Keep the entry and the reading corner in frame on a narrow screen, so
  // the person is never cropped out of their own home.
  living: { x: 2.6, z: 3.9 },
  kitchen: { x: 7.8, z: -2.25 },
  bedroom: { x: 2.7, z: -2.15 },
  balcony: { x: 10.8, z: 3.05 },
};

export interface WorldCallbacks {
  onObject: (id: string | null) => void;
  onDoor: (room: RoomId) => void;
  onGift: (id: string) => void;
  onCharacter: (userId: string) => void;
  onFloor: (room: RoomId, x: number, z: number) => void;
  /** A destination could not be reached; the body stayed where it was. */
  onBlocked?: (reason: string) => void;
  /** A body actually reached a node (not merely intended to). */
  onActorArrived?: (userId: string, nav: string, room: RoomId) => void;
}

function disposeObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
    else material?.dispose();
  });
}

/** Only geometry — shared room materials must survive decor updates. */
function disposeGeometries(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
  });
}

/**
 * The isometric apartment. Architecture, furniture, lighting and the two
 * animated inhabitants live in one persistent scene; the camera frames one
 * room at a time and the character walks through real doorways between them.
 */
export class World {
  private container: HTMLElement;
  private callbacks: WorldCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private layout = new THREE.Group();
  private actorsGroup = new THREE.Group();
  private materials: Materials;
  private config: HomeConfig;
  private reducedMotion: boolean;
  private pickables: THREE.Object3D[] = [];
  private floorMeshes: THREE.Mesh[] = [];
  private decorRoot = new THREE.Group();
  private giftRoot = new THREE.Group();
  private actors = new Map<string, CharacterActor>();
  private selfId: string | null = null;
  private decor: DecorView[] = [];
  private gifts: GiftView[] = [];
  private placing: string | null = null;
  /** Camera target (may be animating towards it). */
  private focusRoom: RoomId = 'living';
  /** Room whose framing and hit-testing are actually settled on screen. */
  private displayedRoom: RoomId = 'living';
  private targetRoom: RoomId = 'living';
  private transitionState: 'idle' | 'transitioning' = 'idle';
  private doorLeaves = new Map<
    string,
    { hinge: THREE.Group; angle: number; target: number; openAngle: number }
  >();
  private doorTimers = new Map<string, number>();
  private loopRunning = false;
  private lastFrameAt = 0;
  private activeUntil = 0;
  private ambienceUntil = 0;
  private dustTime = 0;
  private focusPoint = new THREE.Vector3();
  private zoom = 4.55;
  private transition: {
    from: THREE.Vector3;
    to: THREE.Vector3;
    fromZoom: number;
    toZoom: number;
    start: number;
    duration: number;
  } | null = null;
  private pan = { x: 0, z: 0, targetX: 0, targetZ: 0 };
  private pointer = { x: 0, y: 0, downX: 0, downY: 0, downTime: 0, dragging: false, moved: false };
  private raycaster = new THREE.Raycaster();
  private lampLights: THREE.PointLight[] = [];
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private ambient!: THREE.AmbientLight;
  private fill!: THREE.DirectionalLight;
  private windowLight!: THREE.PointLight;
  private skyMaterial: THREE.MeshBasicMaterial | null = null;
  private windowCards: THREE.MeshBasicMaterial[] = [];
  private dust: THREE.Points | null = null;
  private dustMaterial: THREE.PointsMaterial | null = null;
  private dustBase: Float32Array | null = null;
  private dustSeed: Float32Array | null = null;
  private traceRoot = new THREE.Group();
  private traces: Trace[] = [];
  private traceKey = '';
  private ambience: Ambience = ambienceAt(new Date());
  private targetAmbience: Ambience = cloneAmbience(this.ambience);
  private ambienceTimer: number | null = null;
  private arrivalDim = 0.72;
  private observer: ResizeObserver | null = null;
  private resizeHandler = () => this.resize();
  private visibilityHandler = () => this.handleVisibility();
  private contextLost = false;
  private disposed = false;

  constructor(
    container: HTMLElement,
    config: HomeConfig,
    room: RoomId,
    reducedMotion: boolean,
    callbacks: WorldCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.config = config;
    this.reducedMotion = reducedMotion;
    this.arrivalDim = reducedMotion ? 1 : 0.72;
    this.focusRoom = room;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor('#2a211b', 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const mobile = window.matchMedia('(max-width: 720px)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.8 : 2));
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored, false);
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 120);
    this.camera.position.copy(DIR).multiplyScalar(30);
    this.camera.lookAt(0, 1, 0);

    this.scene.add(this.layout);
    this.scene.add(this.actorsGroup);
    this.scene.add(this.decorRoot);
    this.scene.add(this.giftRoot);
    this.scene.add(this.traceRoot);
    this.materials = createMaterials(config);
    this.displayedRoom = room;
    this.targetRoom = room;
    this.build();
    this.resize();
    this.focusRoomNow(room);
    this.applyAmbience(this.ambience);
    this.ambienceTimer = window.setInterval(() => {
      this.setAmbience(ambienceAt(new Date()));
    }, 60_000);

    container.addEventListener('pointerdown', this.onPointerDown);
    container.addEventListener('pointermove', this.onPointerMove);
    container.addEventListener('pointerup', this.onPointerUp);
    container.addEventListener('pointercancel', this.onPointerCancel);
    container.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('resize', this.resizeHandler);
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    // Demand-based rendering: the scene sleeps once it is visually settled.
    this.invalidate(1800);
  }

  /* ---------------------------------------------------------------- */
  /* Construction                                                      */
  /* ---------------------------------------------------------------- */

  private build(): void {
    for (const timer of this.doorTimers.values()) window.clearTimeout(timer);
    this.doorTimers.clear();
    this.doorLeaves.clear();
    this.layout.clear();
    this.pickables = [];
    this.floorMeshes = [];
    this.lampLights = [];
    this.windowCards = [];
    disposeGeometries(this.decorRoot);
    this.decorRoot.clear();
    disposeGeometries(this.giftRoot);
    this.giftRoot.clear();
    this.addLighting();
    this.addExterior();
    this.addFloors();
    this.addWalls();
    this.addWindows();
    this.addDoorways();
    this.addFurniture();
    this.addDetails();
    this.addDecor();
    this.addGifts();
    this.addDust();
    this.addTraces();
  }

  private addLighting(): void {
    this.hemi = new THREE.HemisphereLight(0xffe7c8, 0x3a2b20, 0.55);
    this.layout.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0x4a382c, 0.5);
    this.layout.add(this.ambient);

    this.sun = new THREE.DirectionalLight(0xffe2b8, 2.1);
    this.sun.position.set(-11, 15, 9);
    this.sun.target.position.set(4, 0, 1);
    this.sun.castShadow = true;
    const mobile = window.matchMedia('(max-width: 720px)').matches;
    this.sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    this.sun.shadow.camera.left = -16;
    this.sun.shadow.camera.right = 16;
    this.sun.shadow.camera.top = 16;
    this.sun.shadow.camera.bottom = -16;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 48;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.layout.add(this.sun);
    this.layout.add(this.sun.target);

    this.fill = new THREE.DirectionalLight(0xbfd4e8, 0.5);
    this.fill.position.set(12, 8, -6);
    this.layout.add(this.fill);

    const cool = this.config.lamp === 'cool';
    const soft = this.config.lamp === 'soft';
    const color = cool ? 0xcfe0ee : soft ? 0xffcf9c : 0xffb877;
    const specs: { x: number; y: number; z: number; intensity: number; distance: number }[] = [
      { x: 5.98, y: 1.02, z: 1.16, intensity: soft ? 5 : 7, distance: 5.5 },
      { x: 4.0, y: 0.95, z: -4.0, intensity: 3.6, distance: 4.2 },
      { x: 6.6, y: 1.95, z: -2.2, intensity: soft ? 4.5 : 6.5, distance: 5.2 },
      { x: 12.2, y: 1.5, z: 1.2, intensity: 2.8, distance: 4.4 },
    ];
    for (const spec of specs) {
      const light = new THREE.PointLight(color, spec.intensity, spec.distance, 2);
      light.position.set(spec.x, spec.y, spec.z);
      light.userData.base = spec.intensity;
      this.layout.add(light);
      this.lampLights.push(light);
    }

    // A soft window wash so the west light reads on the floor.
    this.windowLight = new THREE.PointLight(0xffe4c0, 3.2, 7, 2);
    this.windowLight.position.set(0.9, 1.75, 4.2);
    this.layout.add(this.windowLight);
  }

  private addExterior(): void {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({ color: '#7f8770', roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.28;
    ground.receiveShadow = true;
    this.layout.add(ground);

    const path = new THREE.Mesh(
      new THREE.PlaneGeometry(4.6, 8),
      new THREE.MeshStandardMaterial({ color: '#a99e8a', roughness: 1 }),
    );
    path.rotation.x = -Math.PI / 2;
    path.position.set(12.4, -0.27, 8);
    this.layout.add(path);

    this.skyMaterial = new THREE.MeshBasicMaterial({ map: skyTexture(), toneMapped: false });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(64, 26), this.skyMaterial);
    sky.position.set(6, 8, -22);
    this.layout.add(sky);

    const treeMaterial = new THREE.MeshStandardMaterial({ color: '#5f6c54', roughness: 0.95 });
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#5a4230', roughness: 0.9 });
    const trees: [number, number, number][] = [
      [-6, -11, 1.5],
      [-1, -13, 1.8],
      [5.5, -12, 2.1],
      [12, -10, 1.6],
      [17, -7, 2],
      [-8, -3, 1.2],
    ];
    for (const [x, z, scale] of trees) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.6 * scale, 8), trunkMaterial);
      trunk.position.set(x, 0.8 * scale - 0.28, z);
      this.layout.add(trunk);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.95 * scale, 12, 9), treeMaterial);
      crown.position.set(x, 1.9 * scale, z);
      crown.scale.set(1, 0.9, 1);
      this.layout.add(crown);
    }
  }

  private addFloors(): void {
    const floor = (
      w: number,
      d: number,
      x: number,
      z: number,
      material: THREE.Material,
      room: RoomId,
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), material);
      mesh.position.set(x, -0.06, z);
      mesh.receiveShadow = true;
      mesh.userData = { kind: 'floor', room };
      this.layout.add(mesh);
      this.floorMeshes.push(mesh);
    };
    floor(8.4, 7.4, 4.2, 3.7, this.materials.oakFloor, 'living');
    floor(5.0, 4.6, 7.9, -2.3, this.materials.stoneFloor, 'kitchen');
    floor(5.4, 4.6, 2.7, -2.3, this.materials.oakFloor, 'bedroom');
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.1, 5.2), this.materials.deckFloor);
    deck.position.set(10.8, -0.055, 3.0);
    deck.receiveShadow = true;
    deck.userData = { kind: 'floor', room: 'balcony' };
    this.layout.add(deck);
    this.floorMeshes.push(deck);

    // threshold strips
    const thresholdMaterial = this.materials.darkWood;
    for (const doorway of DOORWAYS) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.02, 0.22), thresholdMaterial);
      strip.position.set(doorway.a.x, 0.006, doorway.a.z + (doorway.from === 'living' ? 0.02 : 0));
      strip.rotation.y = doorway.id === 'door.balcony' ? Math.PI / 2 : 0;
      this.layout.add(strip);
    }

    // living rug
    const livingRug = new THREE.Mesh(new THREE.PlaneGeometry(4.75, 3.5), this.materials.rug);
    livingRug.rotation.x = -Math.PI / 2;
    livingRug.position.set(4.0, 0.008, 3.05);
    livingRug.receiveShadow = true;
    this.layout.add(livingRug);

    const bedroomRug = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.35), this.materials.rug);
    bedroomRug.rotation.x = -Math.PI / 2;
    bedroomRug.position.set(2.7, 0.008, -1.62);
    bedroomRug.receiveShadow = true;
    this.layout.add(bedroomRug);

    const balconyRug = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), this.materials.rug);
    balconyRug.rotation.x = -Math.PI / 2;
    balconyRug.position.set(10.9, 0.012, 3.1);
    balconyRug.receiveShadow = true;
    this.layout.add(balconyRug);
  }

  private wall(w: number, h: number, d: number, x: number, y: number, z: number): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.materials.plaster);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.layout.add(mesh);
  }

  private addWalls(): void {
    // living north wall with two door openings
    this.wall(0.9, WALL_H, WALL_T, 0.45, WALL_H / 2, 0);
    this.wall(3.8, WALL_H, WALL_T, 4.0, WALL_H / 2, 0);
    this.wall(1.3, WALL_H, WALL_T, 7.75, WALL_H / 2, 0);
    for (const [x, w] of [
      [1.5, 1.2],
      [6.5, 1.2],
    ] as [number, number][]) {
      this.wall(w, WALL_H - 2.12, WALL_T, x, 2.12 + (WALL_H - 2.12) / 2, 0);
    }

    // north walls of the back rooms
    this.wall(5.4, WALL_H, WALL_T, 2.7, WALL_H / 2, -4.6);
    this.wall(5.0, WALL_H, WALL_T, 7.9, WALL_H / 2, -4.6);

    // west wall with two window openings
    this.wall(WALL_T, WALL_H, 0.95, 0, WALL_H / 2, -4.125);
    this.wall(WALL_T, WALL_H, 5.45, 0, WALL_H / 2, 0.575);
    this.wall(WALL_T, WALL_H, 2.3, 0, WALL_H / 2, 6.25);
    // under and above windows
    for (const [z, d] of [
      [-2.9, 1.5],
      [4.2, 1.8],
    ] as [number, number][]) {
      this.wall(WALL_T, 0.95, d, 0, 0.475, z);
      this.wall(WALL_T, WALL_H - 2.3, d, 0, 2.3 + (WALL_H - 2.3) / 2, z);
    }

    // kitchen east wall
    this.wall(WALL_T, WALL_H, 4.6, 10.4, WALL_H / 2, -2.3);
    // divider between bedroom and kitchen
    this.wall(WALL_T, WALL_H, 4.6, 5.4, WALL_H / 2, -2.3);

    // glass wall between living and balcony (with sliding opening)
    const glassFrame = this.materials.darkWood;
    const post = (z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, WALL_H, 0.07), glassFrame);
      mesh.position.set(8.4, WALL_H / 2, z);
      mesh.castShadow = true;
      this.layout.add(mesh);
    };
    for (const z of [0, 0.9, 1.7, 3.3, 4.2, 5.3, 6.4, 7.4]) post(z);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 7.4), glassFrame);
    rail.position.set(8.4, 0.02, 3.7);
    this.layout.add(rail);
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 7.4), glassFrame);
    header.position.set(8.4, WALL_H - 0.05, 3.7);
    this.layout.add(header);
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 7.4), glassFrame);
    midRail.position.set(8.4, 1.22, 3.7);
    this.layout.add(midRail);

    const glassRuns: [number, number][] = [
      [0.08, 0.82],
      [0.98, 1.62],
      [3.38, 4.12],
      [4.28, 5.22],
      [5.38, 6.32],
      [6.48, 7.32],
    ];
    for (const [z0, z1] of glassRuns) {
      const pane = new THREE.Mesh(
        new THREE.PlaneGeometry(z1 - z0, WALL_H - 0.12),
        this.materials.glass,
      );
      pane.rotation.y = -Math.PI / 2;
      pane.position.set(8.4, WALL_H / 2, (z0 + z1) / 2);
      this.layout.add(pane);
    }

    // sliding door leaves in the opening
    for (const offset of [-0.42, 0.42]) {
      const leaf = new THREE.Group();
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.78, WALL_H - 0.2), this.materials.glass);
      pane.rotation.y = -Math.PI / 2;
      pane.position.set(8.4, WALL_H / 2, 2.5 + offset);
      leaf.add(pane);
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.82), glassFrame);
      frameTop.position.set(8.4, WALL_H - 0.14, 2.5 + offset);
      leaf.add(frameTop);
      const frameBottom = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.82), glassFrame);
      frameBottom.position.set(8.4, 0.08, 2.5 + offset);
      leaf.add(frameBottom);
      this.layout.add(leaf);
    }

    // balcony railings
    const railMaterial = this.materials.oak;
    const railPost = this.materials.darkWood;
    const balconyRail = (x: number, z: number, length: number, horizontal: boolean) => {
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(horizontal ? length : 0.07, 0.07, horizontal ? 0.07 : length),
        railMaterial,
      );
      top.position.set(x, 1.02, z);
      top.castShadow = true;
      this.layout.add(top);
      const count = Math.max(3, Math.round(length / 0.16));
      for (let i = 0; i < count; i++) {
        const offset = -length / 2 + (i / (count - 1)) * length;
        const postMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.028, 1, 0.028),
          railPost,
        );
        postMesh.position.set(horizontal ? x + offset : x, 0.5, horizontal ? z : z + offset);
        this.layout.add(postMesh);
      }
    };
    balconyRail(10.8, 0.4, 4.8, true);
    balconyRail(10.8, 5.6, 4.8, true);
    balconyRail(13.2, 3.0, 5.2, false);

    // baseboards
    const trim = this.materials.trim;
    const baseboard = (w: number, x: number, z: number, horizontal = true) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(horizontal ? w : 0.05, 0.13, horizontal ? 0.05 : w),
        trim,
      );
      mesh.position.set(x, 0.065, z);
      this.layout.add(mesh);
    };
    baseboard(8.4, 4.2, 0.1);
    baseboard(5.4, 2.7, -4.5);
    baseboard(5.0, 7.9, -4.5);
    baseboard(7.4, 0.1, 3.7, false);
    baseboard(4.6, 5.3, -2.3, false);
    baseboard(4.6, 10.3, -2.3, false);

    // wall art
    this.addArt(4.0, 1.62, 0.08, 1.05, 1.3, 0);
    this.addArt(2.6, 1.72, -4.5, 0.9, 0.7, Math.PI);
    this.addArt(9.0, 1.75, -4.5, 0.7, 0.55, Math.PI);
  }

  private addArt(x: number, y: number, z: number, w: number, h: number, rotation: number): void {
    const group = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.04), this.materials.walnut);
    frame.castShadow = true;
    group.add(frame);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.materials.art);
    art.position.z = 0.022;
    group.add(art);
    group.position.set(x, y, z);
    group.rotation.y = rotation;
    this.layout.add(group);
  }

  private addWindows(): void {
    const addWindow = (
      x: number,
      z: number,
      w: number,
      h: number,
      rotationY: number,
      withCurtains: boolean,
    ) => {
      const group = new THREE.Group();
      const frame = this.materials.trim;
      const depth = 0.09;
      const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.06, depth), frame);
      top.position.y = h / 2;
      group.add(top);
      const bottom = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.06, depth + 0.08), frame);
      bottom.position.y = -h / 2;
      group.add(bottom);
      for (const side of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, depth), frame);
        jamb.position.x = (side * w) / 2;
        group.add(jamb);
      }
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.035, h, depth * 0.7), frame);
      group.add(mullion);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.materials.glass);
      glass.position.z = 0.01;
      group.add(glass);
      // A card behind the pane that takes the colour of the current hour.
      const cardMaterial = new THREE.MeshBasicMaterial({ color: '#f6e3c4', toneMapped: false });
      this.windowCards.push(cardMaterial);
      const light = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cardMaterial);
      light.position.z = -0.09;
      group.add(light);
      if (withCurtains) {
        for (const side of [-1, 1]) {
          const curtain = new THREE.Mesh(
            new THREE.BoxGeometry(0.09, h + 0.5, 0.42),
            this.materials.linen,
          );
          curtain.position.set(side * (w / 2 + 0.16), 0.04, 0.2);
          curtain.castShadow = true;
          group.add(curtain);
        }
        const rod = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 0.02, w + 0.7, 8),
          this.materials.brass,
        );
        rod.rotation.z = Math.PI / 2;
        rod.position.y = h / 2 + 0.18;
        group.add(rod);
      }
      group.position.set(x, 1.65, z);
      group.rotation.y = rotationY;
      this.layout.add(group);
    };
    addWindow(0.02, 4.2, 1.72, 1.3, Math.PI / 2, true);
    addWindow(0.02, -2.9, 1.42, 1.28, Math.PI / 2, true);
    addWindow(8.3, -4.58, 1.1, 0.9, 0, false);
    addWindow(1.32, -4.58, 1.2, 1.0, 0, false);
  }

  private addDoorways(): void {
    const trim = this.materials.trim;
    const invisible = () => new THREE.MeshBasicMaterial({ visible: false });
    const hotspot = (id: string, room: RoomId, x: number, z: number, w: number, d: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, d), invisible());
      mesh.position.set(x, 1.1, z);
      mesh.userData = { kind: 'door', id, room };
      this.layout.add(mesh);
      this.pickables.push(mesh);
    };

    for (const doorway of DOORWAYS) {
      const { x } = doorway.a;
      if (!doorway.sliding) {
        const group = new THREE.Group();
        for (const side of [-1, 1]) {
          const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.12, 0.26), trim);
          jamb.position.set(side * 0.62, 1.06, 0);
          group.add(jamb);
        }
        const header = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.09, 0.26), trim);
        header.position.set(0, 2.12, 0);
        group.add(header);
        const slab = new THREE.Mesh(new THREE.BoxGeometry(1.14, 2.04, 0.045), this.materials.oak);
        slab.position.set(-0.57, 1.02, 0.06);

        // A real hinge: the leaf starts closed and swings into its room when
        // the portal is used, then settles shut again.
        const hinge = new THREE.Group();
        hinge.position.set(doorway.hinge * 0.58, 0, 0.06);
        hinge.rotation.y = 0;
        hinge.add(slab);
        group.add(hinge);
        const openAngle = doorway.hinge * 1.18;
        this.doorLeaves.set(doorway.id, { hinge, angle: 0, target: 0, openAngle });

        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), this.materials.brass);
        knob.position.set(doorway.hinge * 1.02, 1.02, 0.05);
        slab.add(knob);
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.86, 0.012), this.materials.darkWood);
        panel.position.set(-0.57, 0.25, 0.03);
        slab.add(panel);
        group.position.set(x, 0, doorway.a.z - 0.04);
        this.layout.add(group);
      }

      // Both sides of every threshold are real portals. Tapping from the
      // destination room returns to the source room.
      hotspot(doorway.id, doorway.from, x, doorway.a.z, doorway.sliding ? 0.7 : 1.35, doorway.sliding ? 1.5 : 0.7);
      hotspot(
        doorway.id,
        doorway.to,
        doorway.b.x,
        doorway.b.z,
        doorway.sliding ? 0.9 : 1.35,
        doorway.sliding ? 1.6 : 0.8,
      );
    }
  }

  private openDoor(id: string): void {
    const leaf = this.doorLeaves.get(id);
    if (!leaf) return;
    leaf.target = leaf.openAngle;
    const existing = this.doorTimers.get(id);
    if (existing !== undefined) window.clearTimeout(existing);
    this.doorTimers.set(
      id,
      window.setTimeout(() => {
        this.doorTimers.delete(id);
        const current = this.doorLeaves.get(id);
        if (current) current.target = 0;
        this.invalidate(900);
      }, 1500),
    );
    this.invalidate(1600);
  }

  private addFurniture(): void {
    for (const object of WORLD_OBJECTS) {
      const group = buildFurniture(object, this.materials);
      group.position.set(object.x, 0, object.z);
      group.rotation.y = object.rotation ?? 0;
      this.layout.add(group);
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(object.w, Math.max(0.5, object.h), object.d),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hit.position.set(object.x, Math.max(0.25, object.h / 2), object.z);
      hit.userData = { kind: 'object', id: object.id, room: object.room };
      this.layout.add(hit);
      this.pickables.push(hit);
    }
    // a second nightstand, symmetric with the interactive one
    const nightstand = WORLD_OBJECTS.find((object) => object.kind === 'nightstand');
    if (nightstand) {
      const twin = buildFurniture({ ...nightstand, id: 'nightstand.twin', x: 1.25 }, this.materials);
      twin.position.set(1.25, 0, -4.0);
      this.layout.add(twin);
    }
    // floor lamp tucked beside the sofa
    const lamp = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.03, 20), this.materials.iron);
    base.position.y = 0.015;
    lamp.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.42, 8), this.materials.brass);
    pole.position.y = 0.72;
    lamp.add(pole);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.22, 24), this.materials.lampGlow);
    shade.position.y = 1.5;
    lamp.add(shade);
    lamp.position.set(6.9, 0, 0.85);
    this.layout.add(lamp);
  }

  private addDetails(): void {
    const m = this.materials;
    // kitchen pendant lamp
    const pendant = new THREE.Group();
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 6), m.iron);
    cord.position.y = 2.34;
    pendant.add(cord);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 0.2, 24), m.lampGlow);
    shade.position.y = 1.96;
    pendant.add(shade);
    const pendantRod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.5, 6), m.iron);
    pendantRod.position.y = 2.62;
    pendant.add(pendantRod);
    pendant.position.set(6.6, 0, -2.2);
    this.layout.add(pendant);

    // coat hooks and a canvas tote by the entry
    const hook = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.04), m.brass);
    hook.position.set(1.5, 1.72, 7.28);
    this.layout.add(hook);
    const tote = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.4, 0.12), m.linen);
    tote.position.set(1.36, 1.45, 7.24);
    tote.castShadow = true;
    this.layout.add(tote);

    // kitchen shelf ceramics
    for (let i = 0; i < 3; i++) {
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.14 + i * 0.03, 14), m.ceramic);
      jar.position.set(6.0 + i * 0.22, 1.62, -4.28);
      jar.castShadow = true;
      this.layout.add(jar);
    }

    // bedroom book stack and slippers
    for (let i = 0; i < 3; i++) {
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.24 - i * 0.02, 0.035, 0.18), i % 2 ? m.accentOlive : m.accentRust);
      book.position.set(3.62, 0.6 + i * 0.04, -4.02);
      book.rotation.y = 0.15;
      this.layout.add(book);
    }
    for (let i = 0; i < 2; i++) {
      const slipper = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.24), m.linen);
      slipper.position.set(2.3 + i * 0.18, 0.03, -1.7);
      slipper.rotation.y = 0.1 + i * 0.12;
      this.layout.add(slipper);
    }

    // balcony string lights
    const cableMaterial = new THREE.MeshBasicMaterial({ color: '#2d2823' });
    for (let i = 0; i < 9; i++) {
      const x = 9.1 + i * 0.46;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), m.lampGlow);
      bulb.position.set(x, 2.35 - Math.sin((i / 8) * Math.PI) * 0.35, 5.52);
      this.layout.add(bulb);
    }
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 4.2, 5), cableMaterial);
    cable.rotation.z = Math.PI / 2;
    cable.position.set(11.0, 2.25, 5.52);
    this.layout.add(cable);

    // balcony side table plant
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.075, 0.18, 14), m.terracotta);
    pot.position.set(12.6, 0.09, 4.9);
    this.layout.add(pot);
    for (let i = 0; i < 4; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), m.leaf);
      leaf.position.set(12.6 + Math.cos(i * 1.6) * 0.08, 0.28, 4.9 + Math.sin(i * 1.6) * 0.08);
      leaf.scale.set(1, 1.3, 0.6);
      this.layout.add(leaf);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Decor and gifts                                                   */
  /* ---------------------------------------------------------------- */

  private addDecor(): void {
    disposeGeometries(this.decorRoot);
    this.decorRoot.clear();
    for (const item of this.decor) {
      const group = buildDecor(item.kind, item.variant, this.materials);
      group.position.set(item.x, 0, item.z);
      group.rotation.y = item.rotation;
      group.userData = { kind: 'decor', id: item.id, room: item.room };
      this.decorRoot.add(group);
    }
  }

  private addGifts(): void {
    disposeGeometries(this.giftRoot);
    this.giftRoot.clear();
    const now = Date.now();
    for (const gift of this.gifts) {
      if (gift.openedAt) continue;
      if (gift.toId !== this.selfId) continue;
      if (now - gift.createdAt > 1000 * 60 * 60 * 24 * 14) continue;
      const node = NAV_BY_ID[gift.nav];
      if (!node) continue;
      const group = new THREE.Group();
      group.userData = { kind: 'gift', id: gift.id, room: gift.room };
      const glow = new THREE.Mesh(
        new THREE.CircleGeometry(0.22, 24),
        new THREE.MeshBasicMaterial({
          color: '#f0c98a',
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
        }),
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.014;
      group.add(glow);
      const shape = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.16, 0.2),
        new THREE.MeshStandardMaterial({ color: '#b06a45', roughness: 0.7 }),
      );
      shape.position.y = 0.09;
      shape.castShadow = true;
      group.add(shape);
      const ribbon = new THREE.Mesh(
        new THREE.BoxGeometry(0.21, 0.17, 0.045),
        new THREE.MeshStandardMaterial({ color: '#e8d8bd', roughness: 0.8 }),
      );
      ribbon.position.y = 0.09;
      group.add(ribbon);
      group.position.set(node.x + 0.24, 0, node.z + 0.1);
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.6, 0.5),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hit.position.y = 0.3;
      hit.userData = { kind: 'gift', id: gift.id, room: gift.room };
      group.add(hit);
      this.giftRoot.add(group);
    }
  }

  /** Dust suspended in the room, visible only where the light is low. */
  private addDust(): void {
    if (this.dust) {
      this.layout.remove(this.dust);
      this.dust.geometry.dispose();
      this.dust = null;
      this.dustMaterial = null;
    }
    const count = 140;
    const positions = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const x = 0.6 + Math.random() * 12.4;
      const y = 0.35 + Math.random() * 2.15;
      const z = -4.2 + Math.random() * 11.2;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
      seeds[i] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustMaterial = new THREE.PointsMaterial({
      color: 0xffe2b8,
      size: 0.028,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    this.dust = new THREE.Points(geometry, this.dustMaterial);
    this.dust.frustumCulled = false;
    this.layout.add(this.dust);
    this.dustBase = base;
    this.dustSeed = seeds;
  }

  /** Physical evidence of the other person, rebuilt from real session state. */
  private addTraces(): void {
    for (const child of this.traceRoot.children) {
      child.traverse((node) => {
        const part = node as THREE.Mesh;
        part.geometry?.dispose();
      });
    }
    this.traceRoot.clear();
    for (const trace of this.traces) {
      const group = buildTrace(trace, this.materials);
      group.position.set(trace.x, trace.y ?? 0, trace.z);
      group.userData = { room: trace.room, kind: 'trace' };
      group.visible = trace.room === this.displayedRoom;
      this.traceRoot.add(group);
    }
  }

  private applyAmbience(value: Ambience): void {
    this.sun.color.copy(value.sunColor);
    this.sun.intensity = value.sunIntensity;
    const distance = 30;
    this.sun.position.set(
      Math.sin(value.sunAzimuth) * Math.cos(value.sunElevation) * distance,
      Math.sin(value.sunElevation) * distance,
      Math.cos(value.sunAzimuth) * Math.cos(value.sunElevation) * distance,
    );
    this.hemi.color.copy(value.hemiSky);
    this.hemi.groundColor.copy(value.hemiGround);
    this.hemi.intensity = value.hemiIntensity;
    this.ambient.color.copy(value.ambientColor);
    this.ambient.intensity = value.ambientIntensity;
    this.fill.color.copy(value.fillColor);
    this.fill.intensity = value.fillIntensity;
    for (const light of this.lampLights) {
      const base = (light.userData.base as number) ?? light.intensity;
      light.intensity = base * value.lamp;
    }
    this.windowLight.intensity = 3.2 * value.window;
    this.materials.lampGlow.emissiveIntensity = value.lampGlow;
    for (const card of this.windowCards) {
      card.color.copy(value.windowColor).multiplyScalar(value.window);
    }
    if (this.skyMaterial) this.skyMaterial.color.copy(value.skyTint);
    if (this.dustMaterial) this.dustMaterial.opacity = value.dust * 0.5;
    this.renderer.toneMappingExposure = value.exposure * this.arrivalDim;
  }

  /* ---------------------------------------------------------------- */
  /* Public API                                                        */
  /* ---------------------------------------------------------------- */

  setConfig(config: HomeConfig): void {
    if (JSON.stringify(config) === JSON.stringify(this.config)) return;
    const previous = this.config;
    this.config = config;
    // Mutate the shared materials in place: actors keep walking, the camera
    // keeps its framing and no geometry is disposed.
    updateMaterials(this.materials, config);
    if (previous.lamp !== config.lamp) {
      const color = config.lamp === 'cool' ? 0xcfe0ee : config.lamp === 'soft' ? 0xffcf9c : 0xffb877;
      for (const light of this.lampLights) light.color.setHex(color);
    }
    this.applyAmbience(this.ambience);
    this.invalidate(700);
  }

  setTraces(traces: Trace[]): void {
    const key = traces
      .map((trace) => `${trace.id}:${trace.kind}:${trace.room}:${trace.x.toFixed(2)}:${trace.z.toFixed(2)}`)
      .join('|');
    if (key === this.traceKey) return;
    this.traceKey = key;
    this.traces = traces;
    this.addTraces();
    this.applyVisibility();
    this.invalidate(500);
  }

  setAmbience(next: Ambience, instant = false): void {
    this.targetAmbience = next;
    if (instant || this.reducedMotion) {
      this.ambience = cloneAmbience(next);
      this.applyAmbience(this.ambience);
      this.ambienceUntil = 0;
      this.invalidate(600);
      return;
    }
    this.ambienceUntil = performance.now() + 1600;
    this.invalidate(1600);
  }

  setDecor(decor: DecorView[]): void {
    this.decor = decor;
    this.addDecor();
    this.invalidate(500);
  }

  setGifts(gifts: GiftView[]): void {
    this.gifts = gifts;
    this.addGifts();
    this.invalidate(500);
  }

  setPlacing(kind: string | null): void {
    this.placing = kind;
    this.container.style.cursor = kind ? 'crosshair' : '';
    this.invalidate(300);
  }

  setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
    if (value) this.pan.targetX = this.pan.targetZ = 0;
    this.invalidate(400);
  }

  private actorFor(
    userId: string,
    appearance: Appearance,
    nav: string,
    pose: PoseKey,
    mood: MoodKey | null,
    immediate: boolean,
  ): CharacterActor {
    let actor = this.actors.get(userId);
    if (!actor) {
      actor = new CharacterActor(
        userId,
        appearance,
        nav,
        pose,
        mood,
        this.materials.shadow,
        AZIMUTH,
      );
      this.actors.set(userId, actor);
      this.actorsGroup.add(actor.group);
      this.pickables.push(actor.mesh);
      actor.setImmediate(nav, pose);
    } else if (immediate) {
      actor.setAppearance(appearance);
      actor.setImmediate(nav, pose);
    } else {
      actor.setAppearance(appearance);
      const result = actor.setDestination(nav, pose);
      if (!result.ok) this.callbacks.onBlocked?.(result.reason ?? 'unreachable');
    }
    actor.setMood(mood);
    return actor;
  }

  setSelf(
    userId: string,
    appearance: Appearance,
    nav: string,
    pose: PoseKey,
    mood: MoodKey | null,
    immediate = false,
  ): void {
    const isNew = this.selfId !== userId;
    this.selfId = userId;
    this.actorFor(userId, appearance, nav, pose, mood, immediate || isNew);
    this.addGifts();
    this.applyVisibility();
    this.invalidate(900);
  }

  setPartner(
    userId: string,
    appearance: Appearance,
    nav: string,
    pose: PoseKey,
    mood: MoodKey | null,
    immediate = false,
  ): void {
    const isNew = !this.actors.has(userId);
    this.actorFor(userId, appearance, nav, pose, mood, immediate);
    this.applyVisibility();
    if (isNew) {
      const room = NAV_BY_ID[nav]?.room;
      if (room) this.callbacks.onActorArrived?.(userId, nav, room);
    }
    this.invalidate(900);
  }

  removePartner(userId: string): void {
    const actor = this.actors.get(userId);
    if (actor) {
      actor.dispose();
      this.actors.delete(userId);
    }
    this.invalidate(500);
  }

  private applyVisibility(): void {
    // During a camera move the old and the new room are both legitimately on
    // screen; hit-testing is locked until the framing settles.
    const visible = new Set<RoomId>([this.displayedRoom]);
    if (this.transitionState === 'transitioning') visible.add(this.targetRoom);
    for (const actor of this.actors.values()) {
      actor.group.visible = [...visible].some((room) => actor.visibleIn(room));
    }
    for (const child of this.giftRoot.children) {
      child.visible = child.userData.room === undefined || visible.has(child.userData.room as RoomId);
    }
    for (const child of this.traceRoot.children) {
      child.visible = visible.has(child.userData.room as RoomId);
    }
  }

  focusRoomNow(room: RoomId): void {
    this.focusRoom = room;
    this.displayedRoom = room;
    this.targetRoom = room;
    this.transitionState = 'idle';
    const aspect = this.currentAspect();
    const narrow = aspect < 0.82;
    const base = narrow ? MOBILE_FOCUS[room] : ROOMS[room].focus;
    this.pan = { x: 0, z: 0, targetX: 0, targetZ: 0 };
    this.transition = null;
    this.focusPoint.set(base.x, 0.9, base.z);
    this.zoom = this.roomZoom(room, aspect);
    this.applyCamera();
    this.applyVisibility();
    this.invalidate(900);
  }

  focusRoomAnimated(room: RoomId): void {
    if (this.targetRoom === room && this.displayedRoom === room && this.transitionState === 'idle') return;
    if (this.targetRoom === room && this.transitionState === 'transitioning') return;
    this.focusRoom = room;
    this.targetRoom = room;
    const aspect = this.currentAspect();
    const narrow = aspect < 0.82;
    const base = narrow ? MOBILE_FOCUS[room] : ROOMS[room].focus;
    this.pan = { x: this.pan.x, z: this.pan.z, targetX: 0, targetZ: 0 };
    this.transition = {
      from: this.cameraFocus(),
      to: new THREE.Vector3(base.x, 0.9, base.z),
      fromZoom: this.zoom,
      toZoom: this.roomZoom(room, aspect),
      start: performance.now(),
      duration: this.reducedMotion ? 1 : 880,
    };
    this.transitionState = 'transitioning';
    this.applyVisibility();
    this.invalidate(1400);
  }

  private roomZoom(room: RoomId, aspect: number): number {
    const base = ROOMS[room].zoom;
    if (aspect < 0.72) return base * 1.14;
    if (aspect < 0.92) return base * 1.06;
    if (aspect > 1.6) return base * 0.92;
    return base;
  }

  private currentAspect(): number {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    return width / height;
  }

  private cameraFocus(): THREE.Vector3 {
    return new THREE.Vector3(
      this.focusPoint.x + this.pan.x,
      this.focusPoint.y,
      this.focusPoint.z + this.pan.z,
    );
  }

  private applyCamera(): void {
    const focus = this.cameraFocus();
    this.camera.position.copy(focus).add(DIR.clone().multiplyScalar(30));
    this.camera.lookAt(focus);
  }

  resize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const zoom = this.roomZoom(this.focusRoom, aspect);
    this.zoom = zoom;
    if (this.transition) {
      this.transition.toZoom = zoom;
    }
    this.camera.left = -zoom * aspect;
    this.camera.right = zoom * aspect;
    this.camera.top = zoom;
    this.camera.bottom = -zoom;
    this.camera.updateProjectionMatrix();
    this.applyCamera();
    this.renderer.render(this.scene, this.camera);
    this.invalidate(400);
  }

  getHeadScreen(userId: string): { x: number; y: number; visible: boolean } | null {
    const actor = this.actors.get(userId);
    if (!actor) return null;
    if (!actor.group.visible) return null;
    return actor.headScreen(this.camera, this.container.clientWidth, this.container.clientHeight);
  }

  /* ---------------------------------------------------------------- */
  /* Interaction                                                       */
  /* ---------------------------------------------------------------- */

  private pointerNdc(event: PointerEvent): { x: number; y: number } {
    const rect = this.container.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
    };
  }

  private dataFor(object: THREE.Object3D): {
    kind?: string;
    id?: string;
    userId?: string;
    room?: RoomId;
  } {
    let current: THREE.Object3D | null = object;
    while (current) {
      const data = current.userData as {
        kind?: string;
        id?: string;
        userId?: string;
        room?: RoomId;
      };
      if (data.kind) return data;
      current = current.parent;
    }
    return {};
  }

  private pick(event: PointerEvent): { kind: string; id: string; room: RoomId } | null {
    if (this.transitionState !== 'idle') return null;
    const ndc = this.pointerNdc(event);
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    const hits = [
      ...this.raycaster.intersectObjects(this.pickables, false),
      ...this.raycaster.intersectObjects(this.giftRoot.children, true),
    ].sort((a, b) => a.distance - b.distance);
    for (const hit of hits) {
      const data = this.dataFor(hit.object);
      const id = data.kind === 'character' ? data.userId : data.id;
      if (!data.kind || !id) continue;
      if (data.kind === 'character') {
        const actor = this.actors.get(id);
        if (!actor || !actor.group.visible) continue;
        return { kind: 'character', id, room: this.displayedRoom };
      }
      if (data.room && data.room !== this.displayedRoom) continue;
      return { kind: data.kind, id, room: data.room ?? this.displayedRoom };
    }
    return null;
  }

  private pickFloor(event: PointerEvent): { room: RoomId; x: number; z: number } | null {
    if (this.transitionState !== 'idle') return null;
    const ndc = this.pointerNdc(event);
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    const hits = this.raycaster.intersectObjects(this.floorMeshes, false);
    for (const hit of hits) {
      const room = hit.object.userData.room as RoomId;
      if (room !== this.displayedRoom) continue;
      return { room, x: hit.point.x, z: hit.point.z };
    }
    return null;
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.invalidate(1200);
    if (this.transitionState !== 'idle') return;
    this.pointer.downX = event.clientX;
    this.pointer.downY = event.clientY;
    this.pointer.downTime = performance.now();
    this.pointer.moved = false;
    this.pointer.dragging = true;
    try {
      this.container.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.pointer.dragging) {
      const dx = event.clientX - this.pointer.downX;
      const dy = event.clientY - this.pointer.downY;
      if (!this.pointer.moved && Math.hypot(dx, dy) > 8) {
        this.pointer.moved = true;
      }
      if (this.pointer.moved) {
        const rect = this.container.getBoundingClientRect();
        const room = ROOMS[this.focusRoom];
        const aspect = rect.width / rect.height;
        const viewW = this.zoom * aspect;
        const viewH = this.zoom;
        const maxX = Math.max(0, (room.x1 - room.x0) / 2 - viewW + 0.4);
        const maxZ = Math.max(0, (room.z1 - room.z0) / 2 - viewH * 0.55 + 0.4);
        const centerX = room.focus.x;
        const centerZ = room.focus.z;
        this.pan.targetX = THREE.MathUtils.clamp(
          this.pan.targetX - (dx / rect.width) * viewW * 1.32,
          centerX - maxX - (room.focus.x - centerX),
          centerX + maxX - (room.focus.x - centerX),
        );
        this.pan.targetZ = THREE.MathUtils.clamp(
          this.pan.targetZ - (dy / rect.height) * viewH * 0.9,
          centerZ - maxZ - (room.focus.z - centerZ),
          centerZ + maxZ - (room.focus.z - centerZ),
        );
        this.pointer.downX = event.clientX;
        this.pointer.downY = event.clientY;
      }
      return;
    }
    this.invalidate(800);
    if (event.pointerType === 'mouse' && !this.reducedMotion) {
      const rect = this.container.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      this.pan.targetX = nx * 0.26;
      this.pan.targetZ = ny * 0.16;
    }
    this.container.style.cursor = this.placing
      ? 'crosshair'
      : this.pick(event)
        ? 'pointer'
        : 'grab';
  };

  private onPointerUp = (event: PointerEvent): void => {
    const wasDragging = this.pointer.dragging;
    this.pointer.dragging = false;
    if (!wasDragging) return;
    if (this.transitionState !== 'idle') return;
    this.invalidate(1200);
    const elapsed = performance.now() - this.pointer.downTime;
    if (this.pointer.moved || elapsed > 700) return;
    if (this.placing) {
      const point = this.pickFloor(event);
      if (point) this.callbacks.onFloor(point.room, point.x, point.z);
      else this.callbacks.onFloor(this.focusRoom, Number.NaN, Number.NaN);
      return;
    }
    const hit = this.pick(event);
    if (!hit) {
      this.callbacks.onObject(null);
      return;
    }
    if (hit.kind === 'object') this.callbacks.onObject(hit.id);
    else if (hit.kind === 'door') {
      const doorway = DOORWAYS.find((door) => door.id === hit.id);
      if (doorway) {
        const destination = this.displayedRoom === doorway.to ? doorway.from : doorway.to;
        this.openDoor(doorway.id);
        this.callbacks.onDoor(destination);
      }
    } else if (hit.kind === 'gift') this.callbacks.onGift(hit.id);
    else if (hit.kind === 'character') this.callbacks.onCharacter(hit.id);
  };

  private onPointerCancel = (): void => {
    this.pointer.dragging = false;
  };

  private onPointerLeave = (): void => {
    this.pointer.dragging = false;
    if (!this.reducedMotion) {
      this.pan.targetX = 0;
      this.pan.targetZ = 0;
    }
    this.invalidate(500);
  };

  /* ---------------------------------------------------------------- */
  /* Loop                                                              */
  /* ---------------------------------------------------------------- */

  /**
   * Demand-based scheduler. The renderer only runs while something is
   * visibly changing: a walk, a camera move, a door, a pan, an ambience
   * transition or a short interaction window. Otherwise it sleeps.
   */
  private invalidate(activeMs = 0): void {
    const now = performance.now();
    if (activeMs > 0) this.activeUntil = Math.max(this.activeUntil, now + activeMs);
    if (this.disposed || this.contextLost) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.loopRunning) return;
    this.loopRunning = true;
    this.lastFrameAt = now;
    this.renderer.setAnimationLoop(this.tick);
  }

  private settle(): void {
    this.loopRunning = false;
    this.renderer.setAnimationLoop(null);
  }

  private tick = (): void => {
    if (this.disposed || this.contextLost) {
      this.settle();
      return;
    }
    if (document.visibilityState === 'hidden') {
      this.settle();
      return;
    }
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameAt) / 1000));
    this.lastFrameAt = now;
    let animating = false;

    if (this.transition) {
      const t = Math.min(1, (now - this.transition.start) / this.transition.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const focus = this.transition.from.clone().lerp(this.transition.to, eased);
      this.focusPoint.copy(focus);
      this.zoom =
        this.transition.fromZoom + (this.transition.toZoom - this.transition.fromZoom) * eased;
      const aspect = this.currentAspect();
      this.camera.left = -this.zoom * aspect;
      this.camera.right = this.zoom * aspect;
      this.camera.top = this.zoom;
      this.camera.bottom = -this.zoom;
      this.camera.updateProjectionMatrix();
      animating = true;
      if (t >= 1) {
        this.transition = null;
        this.transitionState = 'idle';
        this.displayedRoom = this.targetRoom;
        this.applyVisibility();
      }
    }

    // Frame-rate independent smoothing: 120Hz behaves like 60Hz.
    const panEase = 1 - Math.exp(-12 * dt);
    const panDx = this.pan.targetX - this.pan.x;
    const panDz = this.pan.targetZ - this.pan.z;
    if (Math.abs(panDx) > 0.0004 || Math.abs(panDz) > 0.0004) {
      this.pan.x += panDx * panEase;
      this.pan.z += panDz * panEase;
      animating = true;
    } else {
      this.pan.x = this.pan.targetX;
      this.pan.z = this.pan.targetZ;
    }

    if (this.ambienceUntil > 0) {
      if (now < this.ambienceUntil) {
        lerpAmbience(this.ambience, this.targetAmbience, Math.min(1, dt * 4.2));
      } else {
        this.ambience = cloneAmbience(this.targetAmbience);
        this.ambienceUntil = 0;
      }
      this.applyAmbience(this.ambience);
      animating = true;
    }

    if (this.arrivalDim < 1) {
      this.arrivalDim = Math.min(1, this.arrivalDim + dt / 2.6);
      this.applyAmbience(this.ambience);
      animating = true;
    }

    for (const leaf of this.doorLeaves.values()) {
      const delta = leaf.target - leaf.hinge.rotation.y;
      if (Math.abs(delta) > 0.002) {
        leaf.hinge.rotation.y += delta * Math.min(1, dt * 10);
        animating = true;
      } else if (leaf.hinge.rotation.y !== leaf.target) {
        leaf.hinge.rotation.y = leaf.target;
      }
    }

    if (this.dust && this.dustBase && this.dustSeed && !this.reducedMotion && now < this.activeUntil) {
      this.dustTime += dt;
      const attr = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
      const time = this.dustTime * 0.16;
      for (let i = 0; i < attr.count; i += 1) {
        const seed = this.dustSeed[i];
        attr.setX(i, this.dustBase[i * 3] + Math.sin(time * 1.3 + seed * 8.4) * 0.11);
        attr.setY(i, this.dustBase[i * 3 + 1] + Math.sin(time + seed * 11.2) * 0.15);
      }
      attr.needsUpdate = true;
      animating = true;
    }

    for (const [userId, actor] of this.actors) {
      const events = actor.update(now);
      for (const event of events) {
        if (event.type === 'arrived') {
          this.callbacks.onActorArrived?.(userId, event.nav, event.room);
        }
      }
      if (actor.isAnimating) animating = true;
    }

    this.applyCamera();
    this.renderer.render(this.scene, this.camera);

    if (!animating && !this.transition) this.settle();
  };

  private handleVisibility(): void {
    if (document.visibilityState === 'hidden') {
      this.settle();
    } else {
      this.setAmbience(ambienceAt(new Date()), true);
      this.resize();
      this.invalidate(1800);
    }
  }

  private onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.settle();
    console.warn('[BAYN] WebGL context lost');
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.resize();
    this.invalidate(1200);
    console.info('[BAYN] WebGL context restored');
  };

  dispose(): void {
    this.disposed = true;
    if (this.ambienceTimer !== null) {
      window.clearInterval(this.ambienceTimer);
      this.ambienceTimer = null;
    }
    for (const timer of this.doorTimers.values()) window.clearTimeout(timer);
    this.doorTimers.clear();
    this.doorLeaves.clear();
    this.loopRunning = false;
    this.renderer.setAnimationLoop(null);
    this.container.removeEventListener('pointerdown', this.onPointerDown);
    this.container.removeEventListener('pointermove', this.onPointerMove);
    this.container.removeEventListener('pointerup', this.onPointerUp);
    this.container.removeEventListener('pointercancel', this.onPointerCancel);
    this.container.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('resize', this.resizeHandler);
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.observer?.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    for (const actor of this.actors.values()) actor.dispose();
    disposeObject(this.layout);
    disposeObject(this.decorRoot);
    disposeObject(this.giftRoot);
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
