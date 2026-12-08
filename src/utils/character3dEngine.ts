import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type CharacterArchetype =
  | 'cyber-bot'
  | 'data-scientist'
  | 'tech-founder'
  | 'cyber-hacker'
  | 'quantum-sage'
  | 'studio-host';

export type CharacterPropType =
  | 'neural-cube'
  | 'data-chart'
  | 'holo-tablet'
  | 'cyber-shield'
  | 'rocket-core'
  | 'growth-arrow';

export type CharacterMotionType =
  | 'presenter-talk'
  | 'hero-hover'
  | 'energetic-bounce'
  | 'command-inspect'
  | 'power-turn';

export type Camera3DModeType =
  | 'dynamic-cuts'
  | 'orbit-showcase'
  | 'dolly-zoom'
  | 'hero-low-angle';

export interface Character3DConfig {
  enabled: boolean;
  full3dStage: boolean; // false = transparent 3D character over b-roll; true = full 3D studio stage
  name: string;
  roleTitle: string;
  archetype: CharacterArchetype;
  propType: CharacterPropType;
  motion: CharacterMotionType;
  cameraMode: Camera3DModeType;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  skinTone: string;
  scale: number; // 0.75 to 1.35
}

export const DEFAULT_CHARACTER_3D: Character3DConfig = {
  enabled: true,
  full3dStage: false,
  name: 'Aria-9',
  roleTitle: 'AI & Data Architect',
  archetype: 'cyber-bot',
  propType: 'neural-cube',
  motion: 'presenter-talk',
  cameraMode: 'dynamic-cuts',
  primaryColor: '#1e293b',
  secondaryColor: '#334155',
  accentColor: '#38bdf8',
  skinTone: '#d4a373',
  scale: 1.0,
};

// Reusable math helpers at module scope to ensure zero GC inside the render loop
const _dummy = new THREE.Object3D();
const _camTarget = new THREE.Vector3();
const _camDesiredPos = new THREE.Vector3();
const _lookAtPos = new THREE.Vector3();

let cachedIsSoftwareGl: boolean | null = null;
export function detectSoftwareWebGL(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof document === 'undefined') {
    cachedIsSoftwareGl = true;
    return true;
  }
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) {
      cachedIsSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedIsSoftwareGl;
  } catch {
    cachedIsSoftwareGl = true;
    return true;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStageFloorTexture(accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
    ctx.strokeStyle = accentHex;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  mouthBar: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  propGroup: THREE.Group;
  haloRing: THREE.Mesh;
  orbitNodes: THREE.InstancedMesh;
}

function buildTopicProp(
  propType: CharacterPropType,
  accentMat: THREE.MeshStandardMaterial,
  metalMat: THREE.MeshPhysicalMaterial,
  secondaryMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();

  if (propType === 'data-chart') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.16), metalMat);
    g.add(base);
    const heights = [0.16, 0.28, 0.42, 0.56];
    heights.forEach((h, i) => {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.075, h, 0.075),
        i === heights.length - 1 ? accentMat : secondaryMat
      );
      bar.position.set(-0.15 + i * 0.1, h / 2 + 0.02, 0);
      bar.castShadow = true;
      g.add(bar);
    });
  } else if (propType === 'holo-tablet') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.035), metalMat);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.042), accentMat);
    g.add(frame, screen);
  } else if (propType === 'cyber-shield') {
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.18, 0.05, 6), metalMat);
    outer.rotation.x = Math.PI / 2;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, 0.065, 6), accentMat);
    core.rotation.x = Math.PI / 2;
    g.add(outer, core);
  } else if (propType === 'rocket-core') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.38, 16), metalMat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 16), accentMat);
    nose.position.y = 0.28;
    const thruster = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 12), accentMat);
    thruster.rotation.x = Math.PI;
    thruster.position.y = -0.25;
    g.add(body, nose, thruster);
  } else if (propType === 'growth-arrow') {
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.09), metalMat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 4), accentMat);
    head.position.y = 0.26;
    head.rotation.y = Math.PI / 4;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 10, 28), accentMat);
    g.add(shaft, head, ring);
  } else {
    // Default: neural-cube
    const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), accentMat);
    const cage = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.32, 0.32),
      new THREE.MeshStandardMaterial({
        color: metalMat.color,
        wireframe: true,
        metalness: 0.8,
        roughness: 0.2,
      })
    );
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.016, 10, 32), accentMat);
    ring.rotation.x = Math.PI / 3;
    g.add(inner, cage, ring);
  }

  return g;
}

function buildCharacterRig(config: Character3DConfig): CharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const primaryColor = new THREE.Color(config.primaryColor || '#1e293b');
  const secondaryColor = new THREE.Color(config.secondaryColor || '#334155');
  const accentColor = new THREE.Color(config.accentColor || '#38bdf8');
  const skinColor = new THREE.Color(config.skinTone || '#d4a373');

  // Distinct roughness & metalness across adjacent parts for PBR realism
  const suitMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    roughness: 0.62,
    metalness: config.archetype === 'cyber-bot' ? 0.55 : 0.14,
  });

  const trimMat = new THREE.MeshPhysicalMaterial({
    color: secondaryColor,
    roughness: 0.22,
    metalness: 0.85,
    clearcoat: 0.65,
    clearcoatRoughness: 0.2,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.45,
    roughness: 0.2,
    metalness: 0.2,
  });

  const isRobotic = config.archetype === 'cyber-bot';
  const headMat = isRobotic
    ? new THREE.MeshPhysicalMaterial({
        color: '#e2e8f0',
        roughness: 0.18,
        metalness: 0.82,
        clearcoat: 0.9,
      })
    : new THREE.MeshStandardMaterial({
        color: skinColor,
        roughness: 0.54,
        metalness: 0.04,
      });

  const darkVisorMat = new THREE.MeshPhysicalMaterial({
    color: '#090d16',
    roughness: 0.12,
    metalness: 0.9,
    clearcoat: 1.0,
  });

  // 1. Legs (grounded bottom-center at y = 0)
  const makeLeg = (xOffset: number) => {
    const legGroup = new THREE.Group();
    legGroup.position.set(xOffset, 0.72, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.34, 8, 14), suitMat);
    upper.position.y = -0.24;
    upper.castShadow = true;

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.32), trimMat);
    boot.position.set(0, -0.62, 0.04);
    boot.castShadow = true;

    const soleGlow = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.03, 0.33), accentMat);
    soleGlow.position.set(0, -0.70, 0.04);

    legGroup.add(upper, boot, soleGlow);
    return legGroup;
  };

  const leftLeg = makeLeg(-0.18);
  const rightLeg = makeLeg(0.18);
  bodyPivot.add(leftLeg, rightLeg);

  // 2. Pelvis / Belt
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.29, 0.16, 18), trimMat);
  belt.position.y = 0.78;
  belt.castShadow = true;
  bodyPivot.add(belt);

  // 3. Articulated Torso Group
  const torso = new THREE.Group();
  torso.position.y = 0.86;
  bodyPivot.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.30, 0.76, 20), suitMat);
  chest.position.y = 0.38;
  chest.scale.set(1.08, 1, 0.78);
  chest.castShadow = true;
  torso.add(chest);

  // Sculpted Collar / Lapel / Armor Plate
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.055, 12, 24), trimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.76;
  torso.add(collar);

  // Glowing chest emblem / core
  const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), accentMat);
  chestCore.position.set(0, 0.48, 0.28);
  chestCore.scale.set(1.1, 1.1, 0.45);
  torso.add(chestCore);

  // Archetype-specific torso details
  if (config.archetype === 'data-scientist' || config.archetype === 'quantum-sage') {
    const coatMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.72,
      metalness: 0.05,
    });
    const leftLapel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.36), coatMat);
    leftLapel.position.set(-0.24, 0.35, 0.04);
    const rightLapel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.36), coatMat);
    rightLapel.position.set(0.24, 0.35, 0.04);
    torso.add(leftLapel, rightLapel);
  } else if (config.archetype === 'studio-host') {
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.05), accentMat);
    tie.position.set(0, 0.44, 0.29);
    torso.add(tie);
  } else if (config.archetype === 'cyber-hacker') {
    const hoodBack = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.09, 12, 24, Math.PI * 1.4),
      suitMat
    );
    hoodBack.position.set(0, 0.88, -0.05);
    hoodBack.rotation.z = -0.4;
    torso.add(hoodBack);
  }

  // Shoulder pauldrons
  const pauldronGeo = new THREE.SphereGeometry(0.15, 16, 12);
  const leftPauldron = new THREE.Mesh(pauldronGeo, trimMat);
  leftPauldron.position.set(-0.44, 0.68, 0);
  leftPauldron.scale.set(1.1, 0.85, 1);
  const rightPauldron = new THREE.Mesh(pauldronGeo, trimMat);
  rightPauldron.position.set(0.44, 0.68, 0);
  rightPauldron.scale.set(1.1, 0.85, 1);
  torso.add(leftPauldron, rightPauldron);

  // 4. Articulated Head Group
  const head = new THREE.Group();
  head.position.set(0, 0.84, 0);
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.16, 14), trimMat);
  neck.position.y = 0.04;
  head.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.31, 24, 20), headMat);
  skull.position.y = 0.34;
  skull.scale.set(0.95, 1.04, 0.96);
  skull.castShadow = true;
  head.add(skull);

  // Faceplate / Visor / Eyes
  if (isRobotic || config.archetype === 'cyber-hacker') {
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.14), darkVisorMat);
    visor.position.set(0, 0.37, 0.22);
    head.add(visor);

    const eyeGeo = new THREE.CapsuleGeometry(0.032, 0.06, 6, 10);
    const leftEye = new THREE.Mesh(eyeGeo, accentMat);
    leftEye.rotation.z = Math.PI / 2;
    leftEye.position.set(-0.1, 0.37, 0.295);
    const rightEye = new THREE.Mesh(eyeGeo, accentMat);
    rightEye.rotation.z = Math.PI / 2;
    rightEye.position.set(0.1, 0.37, 0.295);
    head.add(leftEye, rightEye);
  } else {
    // Stylized creator hair cap + eyes + smart glasses
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.325, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.78, metalness: 0.05 })
    );
    hair.position.set(0, 0.37, -0.02);
    hair.scale.set(0.97, 1.02, 0.99);
    head.add(hair);

    const eyeGeo = new THREE.SphereGeometry(0.034, 12, 12);
    const leftEye = new THREE.Mesh(eyeGeo, darkVisorMat);
    leftEye.position.set(-0.1, 0.36, 0.275);
    const rightEye = new THREE.Mesh(eyeGeo, darkVisorMat);
    rightEye.position.set(0.1, 0.36, 0.275);
    head.add(leftEye, rightEye);

    // Sleek holographic glasses for data/tech archetypes
    if (
      config.archetype === 'data-scientist' ||
      config.archetype === 'tech-founder' ||
      config.archetype === 'quantum-sage'
    ) {
      const frameLeft = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 20), accentMat);
      frameLeft.position.set(-0.105, 0.36, 0.295);
      const frameRight = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 20), accentMat);
      frameRight.position.set(0.105, 0.36, 0.295);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.016, 0.016), accentMat);
      bridge.position.set(0, 0.36, 0.295);
      head.add(frameLeft, frameRight, bridge);
    }
  }

  // Animated speech / lip-sync equalizer mouth bar
  const mouthBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.04), accentMat);
  mouthBar.position.set(0, 0.23, 0.285);
  head.add(mouthBar);

  // Archetype head gear (studio headphones or dual cyber antennae or quantum halo)
  if (config.archetype === 'tech-founder' || config.archetype === 'studio-host') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.026, 10, 28, Math.PI), trimMat);
    band.position.y = 0.36;
    const cupGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.06, 16);
    const cupL = new THREE.Mesh(cupGeo, trimMat);
    cupL.rotation.z = Math.PI / 2;
    cupL.position.set(-0.33, 0.34, 0);
    const cupR = new THREE.Mesh(cupGeo, trimMat);
    cupR.rotation.z = Math.PI / 2;
    cupR.position.set(0.33, 0.34, 0);
    const cupRingL = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 20), accentMat);
    cupRingL.rotation.y = Math.PI / 2;
    cupRingL.position.set(-0.36, 0.34, 0);
    const cupRingR = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 20), accentMat);
    cupRingR.rotation.y = Math.PI / 2;
    cupRingR.position.set(0.36, 0.34, 0);
    head.add(band, cupL, cupR, cupRingL, cupRingR);
  } else if (config.archetype === 'cyber-bot') {
    const antGeo = new THREE.CylinderGeometry(0.014, 0.02, 0.24, 10);
    const antL = new THREE.Mesh(antGeo, trimMat);
    antL.position.set(-0.18, 0.68, 0);
    antL.rotation.z = 0.24;
    const antR = new THREE.Mesh(antGeo, trimMat);
    antR.position.set(0.18, 0.68, 0);
    antR.rotation.z = -0.24;
    const tipGeo = new THREE.SphereGeometry(0.036, 10, 10);
    const tipL = new THREE.Mesh(tipGeo, accentMat);
    tipL.position.set(-0.21, 0.80, 0);
    const tipR = new THREE.Mesh(tipGeo, accentMat);
    tipR.position.set(0.21, 0.80, 0);
    head.add(antL, antR, tipL, tipR);
  } else if (config.archetype === 'quantum-sage') {
    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.016, 10, 32), accentMat);
    crownRing.position.set(0, 0.62, -0.05);
    crownRing.rotation.x = Math.PI / 2.6;
    head.add(crownRing);
  }

  // 5. Articulated Left & Right Arms
  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.46, 0.66, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.30, 8, 12), suitMat);
    upper.position.y = -0.18;
    upper.castShadow = true;

    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 14), trimMat);
    wrist.position.y = -0.38;

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), headMat);
    hand.position.y = -0.47;

    arm.add(upper, wrist, hand);
    return arm;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

  // 6. Floating Topic-Specific 3D Prop beside character's right hand
  const propGroup = buildTopicProp(config.propType, accentMat, trimMat, suitMat);
  propGroup.position.set(0.76, 1.56, 0.34);
  bodyPivot.add(propGroup);

  // 7. Holographic Stage Ring + Instanced Orbiting Data Nodes (24 instances)
  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.018, 12, 56),
    new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.75,
    })
  );
  haloRing.rotation.x = Math.PI / 2;
  haloRing.position.y = 0.05;
  root.add(haloRing);

  const nodeGeo = new THREE.OctahedronGeometry(0.045, 0);
  const nodeMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.35,
    roughness: 0.25,
    metalness: 0.4,
  });
  const orbitNodes = new THREE.InstancedMesh(nodeGeo, nodeMat, 24);
  orbitNodes.frustumCulled = false;
  root.add(orbitNodes);

  root.scale.setScalar(THREE.MathUtils.clamp(config.scale || 1.0, 0.72, 1.35));

  return {
    root,
    bodyPivot,
    torso,
    head,
    mouthBar,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    propGroup,
    haloRing,
    orbitNodes,
  };
}

export class ThreeCharacterStage {
  public readonly canvas: HTMLCanvasElement;
  public readonly isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envTexture: THREE.Texture;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private stageGroup: THREE.Group;
  private contactShadow: THREE.Mesh;
  private rig: CharacterRig | null = null;
  private currentConfigKey = '';
  private currentConfig: Character3DConfig;
  private lastElapsed = 0;

  constructor(width = 540, height = 960, initialConfig: Character3DConfig = DEFAULT_CHARACTER_3D) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.currentConfig = initialConfig;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(width, height, false);
    this.renderer.setPixelRatio(1); // Match exact composite canvas pixel dimensions
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvas = this.renderer.domElement;

    this.scene = new THREE.Scene();

    // Mandatory studio environment map via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    // 9:16 portrait camera framed cleanly above lower-third captions
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    this.camera.position.set(0, 1.55, 4.4);
    this.camera.lookAt(0, 1.05, 0);

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemi = new THREE.HemisphereLight('#bae6fd', '#0f172a', 0.85);
    hemi.position.set(0, 8, 0);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight('#fff7ed', 2.2);
    this.keyLight.position.set(3.2, 5.2, 4.0);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -2.5;
    this.keyLight.shadow.camera.right = 2.5;
    this.keyLight.shadow.camera.top = 3.2;
    this.keyLight.shadow.camera.bottom = -1.0;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(initialConfig.accentColor || '#38bdf8', 1.8);
    this.rimLight.position.set(-3.0, 3.2, -3.2);
    this.scene.add(this.rimLight);

    // Optional Full 3D Studio Pedestal + Horizon Fog
    this.stageGroup = new THREE.Group();
    const floorTex = createStageFloorTexture(initialConfig.accentColor || '#38bdf8');
    floorTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.5, 0.16, 40),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.42,
        metalness: 0.55,
      })
    );
    pedestal.position.y = -0.08;
    pedestal.receiveShadow = true;

    const studioFloor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({
        color: '#090e1c',
        roughness: 0.78,
        metalness: 0.25,
      })
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = -0.16;
    studioFloor.receiveShadow = true;

    this.stageGroup.add(pedestal, studioFloor);
    this.scene.add(this.stageGroup);

    // Soft contact shadow directly under character's boots
    const contactTex = createContactShadowTexture();
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.35, 1.35),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.015;
    this.scene.add(this.contactShadow);

    this.syncConfig(initialConfig);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public resize(width: number, height: number) {
    const safeW = Math.max(160, Math.round(width));
    const safeH = Math.max(160, Math.round(height));
    if (this.canvas.width === safeW && this.canvas.height === safeH) return;
    this.renderer.setSize(safeW, safeH, false);
    this.camera.aspect = safeW / safeH;
    this.camera.fov = safeW > safeH ? 34 : 36;
    this.camera.updateProjectionMatrix();
  }

  public syncConfig(config: Character3DConfig) {
    this.currentConfig = config;
    const key = [
      config.archetype,
      config.propType,
      config.primaryColor,
      config.secondaryColor,
      config.accentColor,
      config.skinTone,
      config.scale.toFixed(2),
    ].join('|');

    this.rimLight.color.set(config.accentColor || '#38bdf8');
    this.stageGroup.visible = config.full3dStage;
    if (config.full3dStage) {
      this.scene.background = new THREE.Color('#090e1c');
      this.scene.fog = new THREE.FogExp2('#090e1c', 0.085);
    } else {
      this.scene.background = null;
      this.scene.fog = null;
    }

    if (key !== this.currentConfigKey || !this.rig) {
      if (this.rig) {
        this.disposeObject(this.rig.root);
        this.scene.remove(this.rig.root);
      }
      this.rig = buildCharacterRig(config);
      // Elevate character slightly so head/torso & prop sit cleanly in upper/middle 9:16 safe area
      this.rig.root.position.set(0, 0.25, 0);
      this.contactShadow.position.y = 0.265;
      this.stageGroup.position.y = 0.25;
      this.scene.add(this.rig.root);
      this.currentConfigKey = key;
    }
  }

  public renderAt(
    elapsedSec: number,
    beatIdx: number,
    isPlaying: boolean,
    motionSpeed = 1.0,
    dialogueText = '',
    beatProgress = 0
  ): HTMLCanvasElement {
    const dt = THREE.MathUtils.clamp(Math.abs(elapsedSec - this.lastElapsed), 0.008, 0.08);
    this.lastElapsed = elapsedSec;
    const t = elapsedSec * motionSpeed;

    if (this.rig) {
      const {
        bodyPivot,
        torso,
        head,
        mouthBar,
        leftArm,
        rightArm,
        leftLeg,
        rightLeg,
        propGroup,
        haloRing,
        orbitNodes,
      } = this.rig;

      // Reset subtle baseline offsets
      let hoverY = Math.sin(t * 2.2) * 0.03;
      let rootRotY = Math.sin(t * 0.8) * 0.16;
      let torsoTiltX = Math.sin(t * 1.6) * 0.04;
      let torsoTiltZ = Math.sin(t * 1.1) * 0.04;
      let headNodX = Math.sin(t * 3.1) * 0.07;
      let headTurnY = Math.sin(t * 1.4) * 0.18;
      let lArmX = -0.35 + Math.sin(t * 2.8) * 0.35;
      let lArmZ = 0.22 + Math.cos(t * 2.0) * 0.12;
      let rArmX = -0.75 + Math.cos(t * 3.2) * 0.28;
      let rArmZ = -0.26 + Math.sin(t * 2.1) * 0.12;
      let legSwing = 0;

      switch (this.currentConfig.motion) {
        case 'hero-hover':
          hoverY = 0.24 + Math.sin(t * 2.4) * 0.11;
          torsoTiltX = 0.08 + Math.sin(t * 1.5) * 0.05;
          lArmX = -0.25 + Math.sin(t * 1.8) * 0.15;
          lArmZ = 0.45 + Math.sin(t * 2.2) * 0.1;
          rArmX = -0.65 + Math.cos(t * 1.8) * 0.18;
          rArmZ = -0.45 - Math.sin(t * 2.2) * 0.1;
          legSwing = 0.12;
          break;
        case 'energetic-bounce':
          hoverY = Math.abs(Math.sin(t * 4.2)) * 0.12;
          rootRotY = Math.sin(t * 2.1) * 0.28;
          torsoTiltZ = Math.sin(t * 4.2) * 0.09;
          lArmX = -0.65 + Math.sin(t * 5.2) * 0.5;
          rArmX = -0.85 + Math.cos(t * 5.2) * 0.45;
          legSwing = Math.sin(t * 4.2) * 0.16;
          break;
        case 'command-inspect':
          rootRotY = -0.22 + Math.sin(t * 0.9) * 0.08;
          headTurnY = 0.32 + Math.sin(t * 1.8) * 0.1;
          lArmX = -0.92 + Math.sin(t * 2.4) * 0.14;
          lArmZ = -0.18;
          rArmX = -1.02 + Math.cos(t * 2.4) * 0.14;
          rArmZ = -0.12;
          break;
        case 'power-turn':
          rootRotY = t * 1.15;
          hoverY = 0.08 + Math.sin(t * 2.5) * 0.06;
          lArmZ = 0.35;
          rArmZ = -0.35;
          break;
        case 'presenter-talk':
        default:
          break;
      }

      // Dialogue-driven 3D character acting reactions (question tilt, exclamation gesture, syllable lip-sync)
      const lowerDlg = (dialogueText || '').toLowerCase();
      const dlgWords = lowerDlg.split(/\s+/).filter(Boolean);
      const curWord = dlgWords[Math.min(Math.max(dlgWords.length - 1, 0), Math.floor(beatProgress * Math.max(dlgWords.length, 1)))] || '';
      const hasQuestion = lowerDlg.includes('?') || /^(what|why|how|who)\b/.test(curWord);
      const hasExclaim = lowerDlg.includes('!') || /\b(roar|boom|wow|stop|amazing|secret|king|laugh|haha)\b/.test(curWord);
      const hasLaugh = /\b(haha|hehe|laugh|funny|joke)\b/.test(lowerDlg);

      if (isPlaying && dialogueText) {
        if (hasQuestion) {
          torsoTiltZ += 0.12;
          headTurnY += 0.16;
          rArmX -= 0.32;
        }
        if (hasExclaim) {
          hoverY += 0.06;
          lArmX -= 0.45;
          rArmX -= 0.52;
          headNodX += Math.sin(t * 9) * 0.11;
        }
        if (hasLaugh) {
          hoverY += Math.abs(Math.sin(t * 9.5)) * 0.09;
          torsoTiltX -= 0.08;
        }
      }

      // Smoothly damp character joints
      bodyPivot.position.y = THREE.MathUtils.damp(bodyPivot.position.y, hoverY, 7, dt);
      bodyPivot.rotation.y = THREE.MathUtils.damp(bodyPivot.rotation.y, rootRotY, 6, dt);
      torso.rotation.x = THREE.MathUtils.damp(torso.rotation.x, torsoTiltX, 7, dt);
      torso.rotation.z = THREE.MathUtils.damp(torso.rotation.z, torsoTiltZ, 7, dt);
      head.rotation.x = THREE.MathUtils.damp(head.rotation.x, headNodX, 8, dt);
      head.rotation.y = THREE.MathUtils.damp(head.rotation.y, headTurnY, 8, dt);
      leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, lArmX, 8, dt);
      leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, lArmZ, 8, dt);
      rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, rArmX, 8, dt);
      rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, rArmZ, 8, dt);
      leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, legSwing, 8, dt);
      rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -legSwing, 8, dt);

      // Dialogue-syllable reactive speech mouth equalizer
      const vowelBoost = /[ao]/i.test(curWord) ? 1.25 : 0.95;
      const mouthScaleY = isPlaying
        ? (0.55 + Math.abs(Math.sin(t * 16.5) * Math.cos(t * 7.2)) * 2.35 * vowelBoost)
        : 0.65 + Math.abs(Math.sin(t * 3.0)) * 0.35;
      mouthBar.scale.y = THREE.MathUtils.damp(mouthBar.scale.y, mouthScaleY, 18, dt);

      // Floating animated topic prop
      propGroup.position.y = 1.52 + Math.sin(t * 2.8) * 0.1;
      propGroup.rotation.y = t * 1.15;
      propGroup.rotation.z = Math.sin(t * 1.6) * 0.12;

      // Holographic ring & 24 instanced orbiting data particles
      haloRing.rotation.z = t * 0.7;
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2 + t * (0.45 + (i % 3) * 0.15);
        const radius = 0.92 + Math.sin(t * 1.4 + i) * 0.16;
        const y = 0.25 + ((i * 0.11 + t * 0.28) % 2.1);
        const sc = 0.65 + (i % 4) * 0.22;
        _dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
        _dummy.rotation.set(t + i, t * 0.8 + i, 0);
        _dummy.scale.setScalar(sc);
        _dummy.updateMatrix();
        orbitNodes.setMatrixAt(i, _dummy.matrix);
      }
      orbitNodes.instanceMatrix.needsUpdate = true;
    }

    // 3D Camera Motion Choreography
    const mode = this.currentConfig.cameraMode;
    if (mode === 'orbit-showcase') {
      const a = Math.sin(t * 0.55) * 0.65;
      _camDesiredPos.set(Math.sin(a) * 4.2, 1.65 + Math.sin(t * 0.7) * 0.15, Math.cos(a) * 4.2);
      _lookAtPos.set(0, 1.15, 0);
    } else if (mode === 'dolly-zoom') {
      const z = 4.65 - Math.sin(t * 0.45) * 0.75;
      _camDesiredPos.set(Math.sin(t * 0.35) * 0.4, 1.62, z);
      _lookAtPos.set(0.08, 1.24, 0);
    } else if (mode === 'hero-low-angle') {
      _camDesiredPos.set(Math.sin(t * 0.5) * 0.9, 0.95, 3.85);
      _lookAtPos.set(0, 1.42, 0);
    } else {
      // dynamic-cuts: distinct cinematic 3D angle for each of the 4 Shorts beats
      const shot = beatIdx % 4;
      if (shot === 0) {
        _camDesiredPos.set(Math.sin(t * 0.5) * 0.45, 1.65, 4.25);
        _lookAtPos.set(0.05, 1.18, 0);
      } else if (shot === 1) {
        _camDesiredPos.set(1.25, 1.82, 3.45);
        _lookAtPos.set(0.18, 1.38, 0);
      } else if (shot === 2) {
        _camDesiredPos.set(-1.35, 1.28, 3.65);
        _lookAtPos.set(0.05, 1.32, 0);
      } else {
        const a = Math.sin(t * 0.7) * 0.75;
        _camDesiredPos.set(Math.sin(a) * 4.0, 1.72, Math.cos(a) * 4.0);
        _lookAtPos.set(0, 1.18, 0);
      }
    }

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesiredPos.x, 4.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesiredPos.y, 4.5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesiredPos.z, 4.5, dt);
    _camTarget.x = THREE.MathUtils.damp(_camTarget.x, _lookAtPos.x, 5, dt);
    _camTarget.y = THREE.MathUtils.damp(_camTarget.y, _lookAtPos.y, 5, dt);
    _camTarget.z = THREE.MathUtils.damp(_camTarget.z, _lookAtPos.z, 5, dt);
    this.camera.lookAt(_camTarget);

    this.renderer.render(this.scene, this.camera);
    return this.canvas;
  }

  public afterSoftwareDraw(cb: () => void): number {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      return window.setTimeout(cb, 80);
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        window.setTimeout(cb, 80);
      }
    };
    return window.setTimeout(poll, 5);
  }

  private disposeObject(obj: THREE.Object3D) {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
  }

  public dispose() {
    if (this.rig) this.disposeObject(this.rig.root);
    this.disposeObject(this.stageGroup);
    this.disposeObject(this.contactShadow);
    this.envTexture.dispose();
    this.renderer.dispose();
  }
}
