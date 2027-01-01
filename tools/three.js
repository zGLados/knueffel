// The parts of three.js that public/dice3d.js needs. Makes public/vendor/three.js, only needed for a new version of three.js:
//   npm install --no-save three@0.188.0 esbuild
//   npx esbuild tools/three.js --bundle --minify --format=esm --legal-comments=inline --outfile=public/vendor/three.js
export {
  BufferGeometry, CanvasTexture, CircleGeometry, DirectionalLight, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, NeutralToneMapping, PCFShadowMap,
  PMREMGenerator, PerspectiveCamera, PlaneGeometry, Quaternion, SRGBColorSpace, Scene, ShadowMaterial, Vector3, WebGLRenderer,
} from 'three';
export { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
