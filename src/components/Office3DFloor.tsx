import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type OfficeDeskStatus =
  | 'Idle'
  | 'Working'
  | 'Done'
  | 'Awaiting Approval'
  | 'Approved'
  | 'Rejected'
  | 'Error';

export interface OfficeDeskSpec {
  id: number;
  name: string;
  role: string;
}

interface Office3DFloorProps {
  desks: OfficeDeskSpec[];
  statuses: Record<number, OfficeDeskStatus>;
  channelName: string;
  activeTopic: string;
  videoFormat: 'short' | 'long';
  isRunning: boolean;
  onSelectDesk?: (deskId: number) => void;
}

type CameraPreset = 'overview' | 'active' | 'front' | 'top';

// Reusable vectors outside render loop (zero GC)
const _camGoal = new THREE.Vector3();
const _lookGoal = new THREE.Vector3();
const _currentLook = new THREE.Vector3(0, 1.1, -0.4);
const _rayPointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function statusToHex(st: OfficeDeskStatus): number {
  if (st === 'Working') return 0x38bdf8;
  if (st === 'Done' || st === 'Approved') return 0x10b981;
  if (st === 'Awaiting Approval') return 0xf59e0b;
  if (st === 'Rejected' || st === 'Error') return 0xef4444;
  return 0x64748b;
}

function createFloorGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural tile seams
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
  for (let x = 0; x < 512; x += 128) {
    for (let y = 0; y < 512; y += 128) {
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 5);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createStudioWallTexture(
  channelName: string,
  topic: string,
  videoFormat: 'short' | 'long',
  activeAgentLabel: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 384;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 384);
  grad.addColorStop(0, '#091122');
  grad.addColorStop(0.5, '#0f1e3a');
  grad.addColorStop(1, '#091122');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 384);

  // Subtle top bar accent
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(48, 44, 928, 4);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('KATTA MANIK · 3D AI YOUTUBE STUDIO', 48, 92);

  const cleanChannel = (channelName || 'kattamanik').trim().replace(/^@+/, '');
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 54px system-ui, -apple-system, sans-serif';
  ctx.fillText(`@${cleanChannel}`, 48, 162);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 24px system-ui, -apple-system, sans-serif';
  const topicLine = topic ? `Active Production: ${topic.slice(0, 56)}` : 'Ready for next YouTube production run';
  ctx.fillText(topicLine, 48, 224);

  // Format + Active desk line
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 20px monospace';
  const fmtText = videoFormat === 'long' ? 'FORMAT: 16:9 LONG HD (2-4 MIN)' : 'FORMAT: 9:16 SHORTS (45-60S)';
  ctx.fillText(`${fmtText}   |   ${activeAgentLabel}`, 48, 294);

  // Bottom border line
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, 984, 344);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createDeskLabelTexture(id: number, name: string, role: string, maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fillRect(0, 0, 320, 96);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 316, 92);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 20px monospace';
  ctx.fillText(`0${id}`, 16, 38);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(name, 54, 40);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(role.slice(0, 28), 16, 72);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

interface DeskRig {
  id: number;
  group: THREE.Group;
  position: THREE.Vector3;
  screenMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshStandardMaterial;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  hitProxy: THREE.Mesh;
}

export default function Office3DFloor({
  desks,
  statuses,
  channelName,
  activeTopic,
  videoFormat,
  isRunning,
  onSelectDesk,
}: Office3DFloorProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [focusedDeskId, setFocusedDeskId] = useState<number | null>(null);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  // Store latest props in refs so WebGL scene never tears down on React state changes
  const statusesRef = useRef(statuses);
  const isRunningRef = useRef(isRunning);
  const cameraPresetRef = useRef<CameraPreset>(cameraPreset);
  const focusedDeskRef = useRef<number | null>(focusedDeskId);
  const onSelectDeskRef = useRef(onSelectDesk);
  const wallScreenMeshRef = useRef<THREE.Mesh | null>(null);
  const maxAnisotropyRef = useRef<number>(1);

  statusesRef.current = statuses;
  isRunningRef.current = isRunning;
  cameraPresetRef.current = cameraPreset;
  focusedDeskRef.current = focusedDeskId;
  onSelectDeskRef.current = onSelectDesk;

  // Update the studio wall holographic display whenever topic, channel, format, or active desk changes
  useEffect(() => {
    const wallMesh = wallScreenMeshRef.current;
    if (!wallMesh) return;
    const mat = wallMesh.material as THREE.MeshStandardMaterial;
    const workingDesk = desks.find(
      (d) => statuses[d.id] === 'Working' || statuses[d.id] === 'Awaiting Approval'
    );
    const activeLabel = workingDesk
      ? `ACTIVE: 0${workingDesk.id} ${workingDesk.name.toUpperCase()} (${statuses[workingDesk.id].toUpperCase()})`
      : 'STATUS: ALL 7 AGENTS READY';
    const nextTex = createStudioWallTexture(
      channelName,
      activeTopic,
      videoFormat,
      activeLabel,
      maxAnisotropyRef.current
    );
    const oldMap = mat.map;
    const oldEmissive = mat.emissiveMap;
    mat.map = nextTex;
    mat.emissiveMap = nextTex;
    mat.needsUpdate = true;
    if (oldMap && oldMap !== nextTex) oldMap.dispose();
    if (oldEmissive && oldEmissive !== oldMap && oldEmissive !== nextTex) oldEmissive.dispose();
  }, [channelName, activeTopic, videoFormat, statuses, desks]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 340);
    renderer.setSize(initW, initH);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    maxAnisotropyRef.current = maxAniso;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    scene.fog = new THREE.FogExp2(0x0b1220, 0.022);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(44, initW / initH, 0.1, 100);
    camera.position.set(0, 7.6, 11.4);
    camera.lookAt(0, 1.1, -0.4);

    // 3-point warm/cool studio lighting rig (<= 3 shadow casters)
    const hemiLight = new THREE.HemisphereLight(0xa5c8ff, 0x1e293b, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(6, 11, 7);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.0);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    // Architectural studio floor
    const floorTex = createFloorGridTexture(maxAniso);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.42,
      metalness: 0.25,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(34, 28), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    // Central raised studio stage plinth (y >= 0.02 offset so zero Z-fighting)
    const plinthGroup = new THREE.Group();
    const plinthBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.35, 0.16, 48),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.65 })
    );
    plinthBase.position.y = 0.08;
    plinthBase.receiveShadow = true;
    plinthGroup.add(plinthBase);

    const plinthRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.05, 0.04, 12, 64),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 1.1,
        roughness: 0.2,
        metalness: 0.8,
      })
    );
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = 0.17;
    plinthGroup.add(plinthRing);

    // Floating holographic studio core crystal above central plinth
    const coreGroup = new THREE.Group();
    coreGroup.position.set(0, 1.35, 0);
    const coreOcta = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.85,
        roughness: 0.15,
        metalness: 0.85,
      })
    );
    const coreOrbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.025, 10, 48),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.9,
      })
    );
    coreOrbitRing.rotation.x = Math.PI / 3;
    coreGroup.add(coreOcta, coreOrbitRing);
    plinthGroup.add(coreGroup);
    scene.add(plinthGroup);

    // Studio Back Architectural Wall + Large Live Screen
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(16.5, 4.8, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x111c33, roughness: 0.72, metalness: 0.18 })
    );
    backWall.position.set(0, 2.4, -5.6);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const screenBezel = new THREE.Mesh(
      new THREE.BoxGeometry(8.8, 3.35, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.28, metalness: 0.78 })
    );
    screenBezel.position.set(0, 2.45, -5.36);
    scene.add(screenBezel);

    const initWallTex = createStudioWallTexture(
      channelName,
      activeTopic,
      videoFormat,
      'STATUS: LIVE 3D OFFICE ACTIVE',
      maxAniso
    );
    const wallScreenMat = new THREE.MeshStandardMaterial({
      map: initWallTex,
      emissive: 0xffffff,
      emissiveMap: initWallTex,
      emissiveIntensity: 0.65,
      roughness: 0.22,
      metalness: 0.1,
    });
    const wallScreen = new THREE.Mesh(new THREE.PlaneGeometry(8.45, 3.05), wallScreenMat);
    wallScreen.position.set(0, 2.45, -5.27);
    scene.add(wallScreen);
    wallScreenMeshRef.current = wallScreen;

    // Shared materials for desks & 3D AI agent workers
    const deskTopMat = new THREE.MeshStandardMaterial({ color: 0x263248, roughness: 0.45, metalness: 0.2 });
    const metalFrameMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.22, metalness: 0.85 });
    const chairFabricMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, metalness: 0.05 });
    const agentBodyColors = [0x3b82f6, 0x8b5cf6, 0x10b981, 0x06b6d4, 0xf59e0b, 0xec4899, 0x22c55e];

    // Arrange 7 composite agent workstations in a wide architectural arc facing the central command plinth
    const deskRigs: DeskRig[] = [];
    const hitProxies: THREE.Object3D[] = [];
    const arcRadiusX = 5.6;
    const arcRadiusZ = 3.85;
    const deskCurvePoints: THREE.Vector3[] = [];

    desks.forEach((desk, index) => {
      const t = desks.length > 1 ? index / (desks.length - 1) : 0.5;
      const angle = THREE.MathUtils.lerp(Math.PI * 1.12, -Math.PI * 0.12, t);
      const x = Math.cos(angle) * arcRadiusX;
      const z = -Math.sin(angle) * arcRadiusZ + 1.2;

      const deskGroup = new THREE.Group();
      deskGroup.position.set(x, 0, z);
      deskGroup.lookAt(0, 0, 0.6);

      deskCurvePoints.push(new THREE.Vector3(x, 0.07, z));

      // Ground contact shadow pad
      const pad = new THREE.Mesh(
        new THREE.CircleGeometry(1.15, 24),
        new THREE.MeshBasicMaterial({
          color: 0x020617,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.y = 0.02;
      deskGroup.add(pad);

      // 1. Desk tabletop + 4 aluminum legs + cable tower
      const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 0.82), deskTopMat);
      tableTop.position.set(0, 0.74, 0);
      tableTop.castShadow = !isSoftwareGl;
      tableTop.receiveShadow = true;
      deskGroup.add(tableTop);

      const legGeo = new THREE.BoxGeometry(0.06, 0.72, 0.06);
      [
        [-0.74, 0.36, -0.34],
        [0.74, 0.36, -0.34],
        [-0.74, 0.36, 0.34],
        [0.74, 0.36, 0.34],
      ].forEach(([lx, ly, lz]) => {
        const leg = new THREE.Mesh(legGeo, metalFrameMat);
        leg.position.set(lx, ly, lz);
        deskGroup.add(leg);
      });

      // 2. Dual monitors + stand
      const standPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 12), metalFrameMat);
      standPost.position.set(0, 0.94, 0.16);
      deskGroup.add(standPost);

      const screenMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        roughness: 0.18,
        metalness: 0.3,
      });

      const leftMon = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.4, 0.04), screenMat);
      leftMon.position.set(-0.35, 1.12, 0.16);
      leftMon.rotation.y = -0.18;
      deskGroup.add(leftMon);

      const rightMon = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.4, 0.04), screenMat);
      rightMon.position.set(0.35, 1.12, 0.16);
      rightMon.rotation.y = 0.18;
      deskGroup.add(rightMon);

      // 3. Ergonomic task chair
      const chairStem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.42, 10), metalFrameMat);
      chairStem.position.set(0, 0.21, -0.58);
      deskGroup.add(chairStem);
      const chairBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.06, 16), metalFrameMat);
      chairBase.position.set(0, 0.03, -0.58);
      deskGroup.add(chairBase);
      const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.5), chairFabricMat);
      chairSeat.position.set(0, 0.44, -0.58);
      deskGroup.add(chairSeat);
      const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.56, 0.07), chairFabricMat);
      chairBack.position.set(0, 0.74, -0.8);
      deskGroup.add(chairBack);

      // 4. Articulated 3D AI Agent Worker seated at desk
      const agentSuitMat = new THREE.MeshStandardMaterial({
        color: agentBodyColors[index % agentBodyColors.length],
        roughness: 0.36,
        metalness: 0.42,
      });
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.9,
        roughness: 0.12,
        metalness: 0.85,
      });

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.48, 16), agentSuitMat);
      torso.position.set(0, 0.76, -0.54);
      torso.castShadow = !isSoftwareGl;
      deskGroup.add(torso);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 1.14, -0.54);
      const headShell = new THREE.Mesh(new THREE.SphereGeometry(0.165, 20, 16), metalFrameMat);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.14), visorMat);
      visor.position.set(0, 0.01, 0.09);
      headGroup.add(headShell, visor);
      deskGroup.add(headGroup);

      const leftArm = new THREE.Group();
      leftArm.position.set(-0.23, 0.9, -0.48);
      const leftArmMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.28, 6, 10), agentSuitMat);
      leftArmMesh.rotation.x = Math.PI / 2.3;
      leftArmMesh.position.set(0.04, -0.08, 0.16);
      leftArm.add(leftArmMesh);
      deskGroup.add(leftArm);

      const rightArm = new THREE.Group();
      rightArm.position.set(0.23, 0.9, -0.48);
      const rightArmMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.28, 6, 10), agentSuitMat);
      rightArmMesh.rotation.x = Math.PI / 2.3;
      rightArmMesh.position.set(-0.04, -0.08, 0.16);
      rightArm.add(rightArmMesh);
      deskGroup.add(rightArm);

      // 5. Overhead glowing status halo ring
      const haloMat = new THREE.MeshStandardMaterial({
        color: 0x64748b,
        emissive: 0x64748b,
        emissiveIntensity: 0.7,
        roughness: 0.2,
        metalness: 0.8,
      });
      const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.024, 10, 32), haloMat);
      haloRing.rotation.x = Math.PI / 2;
      haloRing.position.set(0, 1.72, -0.15);
      deskGroup.add(haloRing);

      // 6. Floating desk nameplate sprite
      const labelTex = createDeskLabelTexture(desk.id, desk.name, desk.role, maxAniso);
      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: labelTex, transparent: true })
      );
      labelSprite.scale.set(1.55, 0.47, 1);
      labelSprite.position.set(0, 2.08, -0.1);
      deskGroup.add(labelSprite);

      // 7. Simplified invisible raycast hit proxy (high-performance click selection)
      const hitProxy = new THREE.Mesh(
        new THREE.BoxGeometry(1.85, 2.2, 1.5),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitProxy.position.set(0, 1.1, -0.2);
      hitProxy.userData = { deskId: desk.id };
      deskGroup.add(hitProxy);
      hitProxies.push(hitProxy);

      scene.add(deskGroup);
      deskRigs.push({
        id: desk.id,
        group: deskGroup,
        position: new THREE.Vector3(x, 0, z),
        screenMat,
        haloMat,
        visorMat,
        head: headGroup,
        leftArm,
        rightArm,
        hitProxy,
      });
    });

    // Fiber-optic workflow pipeline connecting Desk 01 -> 07
    const workflowCurve = new THREE.CatmullRomCurve3(deskCurvePoints);
    const tubeGeo = new THREE.TubeGeometry(workflowCurve, 64, 0.032, 8, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.7,
    });
    const workflowTube = new THREE.Mesh(tubeGeo, tubeMat);
    scene.add(workflowTube);

    // 4 animated data packets gliding along the pipeline rail
    const dataPackets: THREE.Mesh[] = [];
    const packetGeo = new THREE.SphereGeometry(0.11, 14, 14);
    const packetMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.6,
      roughness: 0.1,
      metalness: 0.9,
    });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(packetGeo, packetMat);
      scene.add(m);
      dataPackets.push(m);
    }

    // Smooth orbit interaction state (drag to rotate around office)
    let isDragging = false;
    let dragMoved = false;
    let lastX = 0;
    let lastY = 0;
    let orbitYaw = 0;
    let orbitPitch = 0.52;
    let orbitDist = 12.8;
    let targetYaw = 0;
    let targetPitch = 0.52;
    let targetDist = 12.8;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      targetYaw -= dx * 0.0065;
      targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.005, 0.22, 1.22);
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasClick = isDragging && !dragMoved;
      isDragging = false;
      if (wasClick) {
        const rect = renderer.domElement.getBoundingClientRect();
        _rayPointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _rayPointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        _raycaster.setFromCamera(_rayPointer, camera);
        const hits = _raycaster.intersectObjects(hitProxies, false);
        if (hits.length > 0) {
          const id = Number(hits[0].object.userData?.deskId || 0);
          if (id >= 1 && id <= 7) {
            setFocusedDeskId(id);
            setCameraPreset('active');
            onSelectDeskRef.current?.(id);
          }
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetDist = THREE.MathUtils.clamp(targetDist + e.deltaY * 0.008, 6.2, 17.5);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 340);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.08);
      const t = clock.getElapsedTime();

      // Rotate central holographic command crystal
      coreGroup.position.y = 1.32 + Math.sin(t * 2.1) * 0.1;
      coreOcta.rotation.y = t * 0.85;
      coreOcta.rotation.x = Math.sin(t * 0.6) * 0.25;
      coreOrbitRing.rotation.z = -t * 1.1;

      const curStatuses = statusesRef.current;
      let activeRig: DeskRig | null = null;

      // Animate all 7 agent workstations & workers based on real pipeline state
      for (let i = 0; i < deskRigs.length; i++) {
        const rig = deskRigs[i];
        const st: OfficeDeskStatus = curStatuses[rig.id] || 'Idle';
        const colorHex = statusToHex(st);
        const isWorking = st === 'Working';
        const isWaiting = st === 'Awaiting Approval';

        rig.screenMat.emissive.setHex(colorHex);
        rig.screenMat.emissiveIntensity = isWorking
          ? 0.9 + Math.sin(t * 9 + i) * 0.25
          : isWaiting
            ? 0.8
            : st === 'Done' || st === 'Approved'
              ? 0.62
              : 0.28;

        rig.haloMat.color.setHex(colorHex);
        rig.haloMat.emissive.setHex(colorHex);
        rig.haloMat.emissiveIntensity = isWorking ? 1.35 : isWaiting ? 1.1 : 0.55;
        rig.visorMat.emissive.setHex(colorHex);

        // Articulated typing / monitoring motion
        if (isWorking) {
          rig.leftArm.rotation.x = Math.sin(t * 14 + i) * 0.28;
          rig.rightArm.rotation.x = Math.cos(t * 14 + i) * 0.28;
          rig.head.rotation.y = Math.sin(t * 3.2 + i) * 0.26;
          rig.head.rotation.x = 0.08 + Math.sin(t * 6 + i) * 0.06;
          activeRig = rig;
        } else if (isWaiting) {
          rig.leftArm.rotation.x = THREE.MathUtils.damp(rig.leftArm.rotation.x, -0.25, 6, dt);
          rig.rightArm.rotation.x = THREE.MathUtils.damp(rig.rightArm.rotation.x, -0.25, 6, dt);
          rig.head.rotation.y = Math.sin(t * 1.8) * 0.32;
          rig.head.rotation.x = -0.14;
          if (!activeRig) activeRig = rig;
        } else {
          rig.leftArm.rotation.x = Math.sin(t * 2.2 + i * 1.3) * 0.07;
          rig.rightArm.rotation.x = Math.cos(t * 2.2 + i * 1.3) * 0.07;
          rig.head.rotation.y = Math.sin(t * 0.9 + i * 0.8) * 0.14;
          rig.head.rotation.x = 0.03;
        }
      }

      // Glide glowing data packets along workflow curve (faster when pipeline running)
      const packetSpeed = isRunningRef.current ? 0.28 : 0.09;
      for (let i = 0; i < dataPackets.length; i++) {
        const u = (t * packetSpeed + i / dataPackets.length) % 1;
        workflowCurve.getPointAt(u, dataPackets[i].position);
        dataPackets[i].position.y = 0.14 + Math.sin(t * 5 + i) * 0.03;
      }

      // Smooth damped camera preset choreography
      const preset = cameraPresetRef.current;
      const manualFocusId = focusedDeskRef.current;
      const focusTarget =
        (manualFocusId ? deskRigs.find((r) => r.id === manualFocusId) : null) || activeRig;

      if (preset === 'active' && focusTarget) {
        _camGoal.set(
          focusTarget.position.x * 1.48,
          3.4,
          focusTarget.position.z + 4.35
        );
        _lookGoal.set(focusTarget.position.x, 1.25, focusTarget.position.z);
      } else if (preset === 'front') {
        _camGoal.set(Math.sin(t * 0.18) * 1.2, 3.2, 10.6);
        _lookGoal.set(0, 1.85, -3.5);
      } else if (preset === 'top') {
        _camGoal.set(0, 14.2, 3.4);
        _lookGoal.set(0, 0.2, 0.1);
      } else {
        orbitYaw = THREE.MathUtils.damp(orbitYaw, targetYaw, 6, dt);
        orbitPitch = THREE.MathUtils.damp(orbitPitch, targetPitch, 6, dt);
        orbitDist = THREE.MathUtils.damp(orbitDist, targetDist, 6, dt);
        const horiz = Math.cos(orbitPitch) * orbitDist;
        _camGoal.set(
          Math.sin(orbitYaw) * horiz,
          Math.sin(orbitPitch) * orbitDist + 1.1,
          Math.cos(orbitYaw) * horiz
        );
        _lookGoal.set(0, 1.15, -0.45);
      }

      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 5.5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 5.5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 5.5, dt);

      _currentLook.x = THREE.MathUtils.damp(_currentLook.x, _lookGoal.x, 6, dt);
      _currentLook.y = THREE.MathUtils.damp(_currentLook.y, _lookGoal.y, 6, dt);
      _currentLook.z = THREE.MathUtils.damp(_currentLook.z, _lookGoal.z, 6, dt);
      camera.lookAt(_currentLook);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      wallScreenMeshRef.current = null;
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else if (mat) {
          mat.dispose();
        }
      });
      envTex.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (webglFailed) {
    return (
      <div className="p-6 text-center text-xs text-slate-500 bg-slate-900 text-slate-200">
        3D WebGL viewport unavailable in this browser — switch to 2D Desk Grid above.
      </div>
    );
  }

  return (
    <div className="relative w-full h-[360px] md:h-[400px] bg-[#0b1220] overflow-hidden select-none">
      {/* Isolated WebGL canvas mount container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Spec Label (no backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 px-3 py-1.5 rounded-md bg-slate-950/85 border border-slate-700/80 text-[11px] text-slate-200">
        <span className="font-semibold text-white">Katta Manik 3D Office</span>
        <span className="text-slate-400 mx-1.5">·</span>
        <span className="text-sky-300 font-mono">Drag to orbit · Click any desk</span>
      </div>

      {/* Collapsible Unified Bottom Control Dock (solid dark surface, zero backdrop-filter) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setHudCollapsed((c) => !c)}
          className="px-2.5 py-0.5 text-[10px] font-medium text-slate-300 hover:text-white bg-slate-950/90 border border-slate-700/80 border-b-0 rounded-t-md cursor-pointer whitespace-nowrap"
        >
          {hudCollapsed ? 'Show 3D Camera Controls' : 'Hide Controls'}
        </button>

        {!hudCollapsed && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950/92 border border-slate-700/80">
            {(
              [
                ['overview', 'Overview'],
                ['active', 'Focus Active Agent'],
                ['front', 'Studio Wall'],
                ['top', 'Floor Map'],
              ] as const
            ).map(([presetId, label]) => (
              <button
                key={presetId}
                type="button"
                onClick={() => {
                  if (presetId !== 'active') setFocusedDeskId(null);
                  setCameraPreset(presetId);
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  cameraPreset === presetId
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
