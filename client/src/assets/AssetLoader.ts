import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Central asset loader ready for real .glb models while cleanly falling back
 * to procedural placeholders when no external asset URL is provided.
 */
export class AssetLoader {
  private readonly gltfLoader = new GLTFLoader();
  private readonly modelCache = new Map<string, THREE.Group>();

  async loadModel(url: string): Promise<THREE.Group> {
    const resolvedUrl =
      url.startsWith('/') ? `${import.meta.env.BASE_URL}${url.slice(1)}` : url;
    const cached = this.modelCache.get(resolvedUrl);
    if (cached) {
      return cached.clone(true);
    }

    const gltf = await this.gltfLoader.loadAsync(resolvedUrl);
    const root = gltf.scene;
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    this.modelCache.set(resolvedUrl, root);
    return root.clone(true);
  }
}
