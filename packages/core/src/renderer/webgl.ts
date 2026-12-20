import * as THREE from 'three';

// Only imported once a real WebGL2 context is available.
export function createRenderer(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget | null {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const panelGeo = new THREE.PlaneGeometry(6, 4);
  const topMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  const sideMat = new THREE.MeshBasicMaterial({ color: '#f8f4ec', side: THREE.DoubleSide });
  try {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#d8dde6');
    const topPanel = new THREE.Mesh(panelGeo, topMat);
    topPanel.position.set(0, 4, 0);
    topPanel.rotation.x = Math.PI / 2;

    const leftPanel = new THREE.Mesh(panelGeo, sideMat);
    leftPanel.position.set(-4, 2, 1);
    leftPanel.rotation.y = Math.PI / 2;

    const rightPanel = new THREE.Mesh(panelGeo, sideMat);
    rightPanel.position.set(4, 2, 1);
    rightPanel.rotation.y = -Math.PI / 2;

    envScene.add(topPanel, leftPanel, rightPanel);
    return pmrem.fromScene(envScene, 0.04);
  } catch {
    return null;
  } finally {
    panelGeo.dispose();
    topMat.dispose();
    sideMat.dispose();
    pmrem.dispose();
  }
}
