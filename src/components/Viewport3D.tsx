import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  CameraPreset,
  GeneratedMouldResult,
  MouldConfig,
  VinylSwatchId,
} from '../types/mould';

interface Viewport3DProps {
  result: GeneratedMouldResult | null;
  config: MouldConfig;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  isBuilding: boolean;
  buildStatus: string;
  onDropSTLFile: (file: File) => void;
}

const VINYL_SWATCHES: Record<VinylSwatchId, number> = {
  cream: 0xeae2d3,
  charcoal: 0x262a33,
  vermilion: 0xe04f26,
  mint: 0x74c7b0,
  cobalt: 0x2b5ec7,
};

function createMicroGrainNormalTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  // Deterministic fine isotropic stipple normal map (linear space)
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };

  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = nextRand();
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = (heights[y * size + xp] - heights[y * size + xm]) * 1.15;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * 1.15;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 3.5);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export default function Viewport3D({
  result,
  config,
  cameraPreset,
  cameraTrigger,
  isBuilding,
  buildStatus,
  onDropSTLFile,
}: Viewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Refs holding mutable Three.js objects so React re-renders never recreate WebGL context
  const sceneCtxRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    assemblyGroup: THREE.Group;
    halfAMesh: THREE.Mesh;
    halfBMesh: THREE.Mesh;
    plugMesh: THREE.Mesh;
    figureMesh: THREE.Mesh;
    wireEdgesGroup: THREE.Group;
    printBedGroup: THREE.Group;
    contactShadow: THREE.Mesh;
    grainNormalMap: THREE.DataTexture;
    requestRender: () => void;
    animState: {
      sepCurrent: number;
      sepTarget: number;
      plugCurrent: number;
      plugTarget: number;
      camActive: boolean;
      camPosTarget: THREE.Vector3;
      camLookTarget: THREE.Vector3;
    };
  } | null>(null);

  const configRef = useRef(config);
  configRef.current = config;

  // 1. Initialize WebGL Scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x101318);
    scene.fog = new THREE.FogExp2(0x101318, 0.00085);

    const camera = new THREE.PerspectiveCamera(40, width / height, 1, 3500);
    camera.position.set(220, 175, 255);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Procedural Studio Environment Map (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.55);
    keyLight.position.set(180, 280, 190);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 800;
    const d = 220;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.85);
    rimLight.position.set(-200, 150, -180);
    scene.add(rimLight);

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 70;
    controls.maxDistance = 900;
    controls.target.set(0, 60, 0);
    controls.update();

    // Procedural grain normal map
    const grainNormalMap = createMicroGrainNormalTexture();
    grainNormalMap.anisotropy = renderer.capabilities.getMaxAnisotropy();

    // Studio floor grid & contact shadow
    const studioGrid = new THREE.GridHelper(600, 30, 0x2d3542, 0x1a1f27);
    studioGrid.position.y = -32;
    scene.add(studioGrid);

    // 3D Printer Build Plate (256x256mm) shown in Print Plate mode
    const printBedGroup = new THREE.Group();
    const plateGeo = new THREE.BoxGeometry(256, 4, 256);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x1c212b,
      roughness: 0.72,
      metalness: 0.15,
    });
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.position.y = -2.02;
    plateMesh.receiveShadow = true;
    printBedGroup.add(plateMesh);

    const plateGrid = new THREE.GridHelper(256, 25, 0x475569, 0x28303d);
    plateGrid.position.y = 0.02;
    (plateGrid.material as THREE.Material).polygonOffset = true;
    (plateGrid.material as THREE.Material).polygonOffsetFactor = -1;
    (plateGrid.material as THREE.Material).polygonOffsetUnits = -1;
    printBedGroup.add(plateGrid);
    printBedGroup.visible = false;
    scene.add(printBedGroup);

    const shadowTex = createContactShadowTexture();
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(280, 280),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -31.8;
    scene.add(contactShadow);

    // Assembly meshes
    const assemblyGroup = new THREE.Group();
    scene.add(assemblyGroup);

    const halfAMat = new THREE.MeshPhysicalMaterial({
      color: 0xd6d3cb,
      roughness: 0.45,
      metalness: 0.04,
      clearcoat: 0.15,
    });
    const halfBMat = new THREE.MeshPhysicalMaterial({
      color: 0x7a8596,
      roughness: 0.45,
      metalness: 0.08,
      clearcoat: 0.15,
    });
    const plugMat = new THREE.MeshPhysicalMaterial({
      color: 0xd97706,
      roughness: 0.32,
      metalness: 0.18,
      clearcoat: 0.35,
    });
    const figureMat = new THREE.MeshPhysicalMaterial({
      color: VINYL_SWATCHES.cream,
      roughness: 0.75,
      metalness: 0.0,
      clearcoat: 0.0,
    });

    const placeholderGeo = new THREE.BufferGeometry();
    const halfAMesh = new THREE.Mesh(placeholderGeo, halfAMat);
    const halfBMesh = new THREE.Mesh(placeholderGeo, halfBMat);
    const plugMesh = new THREE.Mesh(placeholderGeo, plugMat);
    const figureMesh = new THREE.Mesh(placeholderGeo, figureMat);
    const wireEdgesGroup = new THREE.Group();

    halfAMesh.castShadow = !isSoftwareGl;
    halfAMesh.receiveShadow = !isSoftwareGl;
    halfBMesh.castShadow = !isSoftwareGl;
    halfBMesh.receiveShadow = !isSoftwareGl;
    plugMesh.castShadow = !isSoftwareGl;
    plugMesh.receiveShadow = !isSoftwareGl;
    figureMesh.castShadow = !isSoftwareGl;
    figureMesh.receiveShadow = !isSoftwareGl;

    assemblyGroup.add(halfAMesh, halfBMesh, plugMesh, figureMesh, wireEdgesGroup);

    const animState = {
      sepCurrent: 0,
      sepTarget: 0,
      plugCurrent: 0,
      plugTarget: 0,
      camActive: false,
      camPosTarget: new THREE.Vector3(220, 175, 255),
      camLookTarget: new THREE.Vector3(0, 60, 0),
    };

    // On-demand coalesced rendering with Software WebGL guard
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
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

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const delta = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        let needsMoreFrames = false;

        // Smooth exponential damping for exploded separation & plug extraction
        if (Math.abs(animState.sepCurrent - animState.sepTarget) > 0.08) {
          animState.sepCurrent = THREE.MathUtils.damp(
            animState.sepCurrent,
            animState.sepTarget,
            10,
            delta,
          );
          needsMoreFrames = true;
        } else {
          animState.sepCurrent = animState.sepTarget;
        }

        if (Math.abs(animState.plugCurrent - animState.plugTarget) > 0.08) {
          animState.plugCurrent = THREE.MathUtils.damp(
            animState.plugCurrent,
            animState.plugTarget,
            10,
            delta,
          );
          needsMoreFrames = true;
        } else {
          animState.plugCurrent = animState.plugTarget;
        }

        // Apply separation transforms when not in print_plate mode
        const cfg = configRef.current;
        if (cfg.viewMode !== 'print_plate') {
          if (cfg.partingAxis === 'z') {
            halfAMesh.position.set(0, 0, animState.sepCurrent);
            halfBMesh.position.set(0, 0, -animState.sepCurrent);
          } else {
            halfAMesh.position.set(animState.sepCurrent, 0, 0);
            halfBMesh.position.set(-animState.sepCurrent, 0, 0);
          }
          plugMesh.position.set(0, -animState.plugCurrent, 0);
        }

        // Smooth camera preset transition (cancelled on user interaction)
        if (animState.camActive) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, animState.camPosTarget.x, 8, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, animState.camPosTarget.y, 8, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, animState.camPosTarget.z, 8, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, animState.camLookTarget.x, 8, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, animState.camLookTarget.y, 8, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, animState.camLookTarget.z, 8, delta);

          if (
            camera.position.distanceTo(animState.camPosTarget) < 0.6 &&
            controls.target.distanceTo(animState.camLookTarget) < 0.6
          ) {
            animState.camActive = false;
          } else {
            needsMoreFrames = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMoreFrames) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const handleControlStart = () => {
      animState.camActive = false;
    };
    const handleControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    sceneCtxRef.current = {
      scene,
      camera,
      renderer,
      controls,
      assemblyGroup,
      halfAMesh,
      halfBMesh,
      plugMesh,
      figureMesh,
      wireEdgesGroup,
      printBedGroup,
      contactShadow,
      grainNormalMap,
      requestRender,
      animState,
    };

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      envTex.dispose();
      grainNormalMap.dispose();
      shadowTex.dispose();
      plateGeo.dispose();
      plateMat.dispose();
      halfAMat.dispose();
      halfBMat.dispose();
      plugMat.dispose();
      figureMat.dispose();
      placeholderGeo.dispose();

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneCtxRef.current = null;
    };
  }, []);

  // 2. Sync generated geometries onto scene meshes
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx || !result) return;

    ctx.halfAMesh.geometry = result.halfAGeometry;
    ctx.halfBMesh.geometry = result.halfBGeometry;
    ctx.plugMesh.geometry = result.plugGeometry;
    ctx.figureMesh.geometry = result.figurePreviewGeometry;

    ctx.requestRender();
  }, [result]);

  // 3. Sync viewMode, materials (Matte vs Gloss), exploded separation, and print-plate layout
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    const {
      halfAMesh,
      halfBMesh,
      plugMesh,
      figureMesh,
      printBedGroup,
      contactShadow,
      grainNormalMap,
      animState,
    } = ctx;

    const halfAMat = halfAMesh.material as THREE.MeshPhysicalMaterial;
    const halfBMat = halfBMesh.material as THREE.MeshPhysicalMaterial;
    const figureMat = figureMesh.material as THREE.MeshPhysicalMaterial;

    // Configure Matte vs. Gloss surface PBR response on both inner cavity & cast vinyl toy
    const isMatte = config.surfaceMode === 'matte';
    const figColor = VINYL_SWATCHES[config.vinylSwatch];

    if (isMatte) {
      grainNormalMap.repeat.set(
        config.matteGrainFrequency * 1.4,
        config.matteGrainFrequency * 1.4,
      );
      figureMat.color.setHex(figColor);
      figureMat.roughness = 0.82;
      figureMat.metalness = 0.0;
      figureMat.clearcoat = 0.0;
      figureMat.clearcoatRoughness = 0.8;
      figureMat.normalMap = grainNormalMap;
      figureMat.normalScale.set(0.35, 0.35);

      halfAMat.roughness = 0.62;
      halfAMat.clearcoat = 0.05;
      halfAMat.normalMap = grainNormalMap;
      halfAMat.normalScale.set(0.18, 0.18);

      halfBMat.roughness = 0.62;
      halfBMat.clearcoat = 0.05;
      halfBMat.normalMap = grainNormalMap;
      halfBMat.normalScale.set(0.18, 0.18);
    } else {
      figureMat.color.setHex(figColor);
      figureMat.roughness = 0.08;
      figureMat.metalness = 0.04;
      figureMat.clearcoat = config.glossClearcoatLevel;
      figureMat.clearcoatRoughness = 0.04;
      figureMat.normalMap = null;

      halfAMat.roughness = 0.16;
      halfAMat.clearcoat = config.glossClearcoatLevel * 0.85;
      halfAMat.clearcoatRoughness = 0.06;
      halfAMat.normalMap = null;

      halfBMat.roughness = 0.16;
      halfBMat.clearcoat = config.glossClearcoatLevel * 0.85;
      halfBMat.clearcoatRoughness = 0.06;
      halfBMat.normalMap = null;
    }

    figureMat.needsUpdate = true;
    halfAMat.needsUpdate = true;
    halfBMat.needsUpdate = true;

    // Reset rotations before applying mode layout
    halfAMesh.rotation.set(0, 0, 0);
    halfBMesh.rotation.set(0, 0, 0);
    plugMesh.rotation.set(0, 0, 0);
    figureMesh.rotation.set(0, 0, 0);

    const blockW = result?.stats.blockBoundsMm[0] ?? 100;
    const blockD = result?.stats.blockBoundsMm[2] ?? 100;
    const figH = result?.stats.figureBoundsMm[1] ?? config.figureHeightMm;

    if (config.viewMode === 'assembly') {
      printBedGroup.visible = false;
      contactShadow.visible = true;
      contactShadow.position.y = -config.baseThicknessMm - 32;

      halfAMesh.visible = true;
      halfBMesh.visible = true;
      plugMesh.visible = true;

      if (config.showGhostFigure) {
        figureMesh.visible = true;
        figureMat.transparent = true;
        figureMat.opacity = 0.42;
        figureMat.depthWrite = false;
      } else {
        figureMesh.visible = false;
      }

      halfAMat.transparent = false;
      halfAMat.opacity = 1;
      halfBMat.transparent = false;
      halfBMat.opacity = 1;

      animState.sepTarget = config.explodedFactor * 68;
      animState.plugTarget = config.explodedFactor * 48;
    } else if (config.viewMode === 'cutaway') {
      // Hide Half A so inner cavity, registration sockets, and pour bore are directly exposed
      printBedGroup.visible = false;
      contactShadow.visible = true;
      contactShadow.position.y = -config.baseThicknessMm - 32;

      halfAMesh.visible = false;
      halfBMesh.visible = true;
      plugMesh.visible = true;
      figureMesh.visible = config.showGhostFigure;
      if (config.showGhostFigure) {
        figureMat.transparent = true;
        figureMat.opacity = 0.28;
        figureMat.depthWrite = false;
      }

      animState.sepTarget = 0;
      animState.plugTarget = 22 + config.explodedFactor * 32;
    } else if (config.viewMode === 'cast_preview') {
      // Showcase the resulting rotocast vinyl toy with Matte vs Gloss finish
      printBedGroup.visible = false;
      contactShadow.visible = true;
      contactShadow.position.y = -0.2;

      halfAMesh.visible = false;
      halfBMesh.visible = false;
      plugMesh.visible = false;
      figureMesh.visible = true;
      figureMat.transparent = false;
      figureMat.opacity = 1.0;
      figureMat.depthWrite = true;

      animState.sepTarget = 0;
      animState.plugTarget = 0;
    } else {
      // 'print_plate': Lay Half A, Half B, and Plug flat on Y = 0 virtual build plate
      printBedGroup.visible = true;
      contactShadow.visible = false;
      figureMesh.visible = false;
      halfAMesh.visible = true;
      halfBMesh.visible = true;
      plugMesh.visible = true;

      animState.sepTarget = 0;
      animState.sepCurrent = 0;
      animState.plugTarget = 0;
      animState.plugCurrent = 0;

      // Orient each half so flat outer back sits at Y = 0 and parting face + keys point UP (+Y)
      if (config.partingAxis === 'z') {
        halfAMesh.rotation.set(-Math.PI / 2, 0, 0);
        halfBMesh.rotation.set(Math.PI / 2, 0, 0);
      } else {
        halfAMesh.rotation.set(0, 0, Math.PI / 2);
        halfBMesh.rotation.set(0, 0, -Math.PI / 2);
      }
      plugMesh.rotation.set(0, 0, 0);

      // Compute bounding boxes after rotation to rest flush at Y = 0
      halfAMesh.updateMatrixWorld(true);
      halfBMesh.updateMatrixWorld(true);
      plugMesh.updateMatrixWorld(true);

      const boxA = new THREE.Box3().setFromObject(halfAMesh);
      const boxB = new THREE.Box3().setFromObject(halfBMesh);
      const boxP = new THREE.Box3().setFromObject(plugMesh);

      const spanA = boxA.max.x - boxA.min.x;
      const spanB = boxB.max.x - boxB.min.x;
      const centerA = new THREE.Vector3();
      const centerB = new THREE.Vector3();
      const centerP = new THREE.Vector3();
      boxA.getCenter(centerA);
      boxB.getCenter(centerB);
      boxP.getCenter(centerP);

      const spacing = 14;
      halfAMesh.position.set(-(spanA * 0.5 + spacing * 0.5) - centerA.x, -boxA.min.y, -centerA.z);
      halfBMesh.position.set(spanB * 0.5 + spacing * 0.5 - centerB.x, -boxB.min.y, -centerB.z);
      plugMesh.position.set(-centerP.x, -boxP.min.y, Math.max(blockW, blockD, figH) * 0.5 + 34 - centerP.z);
    }

    ctx.requestRender();
  }, [config, result]);

  // 4. Camera preset transitions
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    const figH = result?.stats.figureBoundsMm[1] ?? config.figureHeightMm;
    const midY = config.viewMode === 'print_plate' ? 12 : figH * 0.45;
    const dist = Math.max(190, figH * 2.1);

    const { animState } = ctx;
    animState.camLookTarget.set(0, midY, 0);

    if (cameraPreset === 'iso') {
      animState.camPosTarget.set(dist * 0.88, midY + dist * 0.55, dist * 0.96);
    } else if (cameraPreset === 'front') {
      animState.camPosTarget.set(0, midY + 12, dist * 1.15);
    } else if (cameraPreset === 'top') {
      animState.camPosTarget.set(0, midY + dist * 1.25, 22);
    } else {
      // 'pour_bottom': look up from underneath to inspect open pour opening & plug seal
      animState.camLookTarget.set(0, -config.baseThicknessMm * 0.5, 0);
      animState.camPosTarget.set(dist * 0.58, -dist * 0.65, dist * 0.72);
    }

    animState.camActive = true;
    ctx.requestRender();
  }, [cameraPreset, cameraTrigger, config.viewMode, config.figureHeightMm, config.baseThicknessMm, result]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.name.toLowerCase().endsWith('.stl')) {
      onDropSTLFile(file);
    }
  };

  return (
    <div
      className="relative w-full h-full select-none"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Dedicated isolated WebGL mount node */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Quiet CAD processing indicator */}
      {isBuilding && (
        <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-10 px-3.5 py-1.5 rounded-md bg-[#181c23]/95 border border-white/10 text-xs text-slate-200 font-mono-cad tracking-tight shadow-lg">
          {buildStatus}
        </div>
      )}

      {/* Drag-and-drop STL target overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none absolute inset-4 z-20 rounded-xl border-2 border-dashed border-amber-400/80 bg-[#101318]/80 flex items-center justify-center">
          <div className="text-center">
            <p className="font-display text-xl font-semibold text-amber-300">
              Drop STL Figure to Generate Rotocast Mould
            </p>
            <p className="mt-1 text-xs text-slate-300">
              Binary or ASCII .stl meshes are automatically welded, scaled, and shelled
            </p>
          </div>
        </div>
      )}

      {/* WebGL context lost fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#101318] text-slate-200">
          <div className="text-center max-w-sm px-6">
            <p className="font-display text-lg font-semibold">3D Viewport Suspended</p>
            <p className="mt-2 text-sm text-slate-400">
              WebGL context was temporarily interrupted. Reload or restore graphics context to continue inspecting the mould.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
