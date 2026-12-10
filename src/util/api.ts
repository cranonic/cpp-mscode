// src/util/api.ts
// Bridges both built-in extension injection (activate(ctx, api)) and standalone @mscode/api bundles.

export interface Disposable {
  dispose(): void;
}

export interface SecretStorage {
  get(key: string): Promise<string | undefined>;
  store(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface ExtensionContextLike {
  subscriptions: Disposable[];
  extensionId: string;
  extensionPath: string;
  secrets?: SecretStorage;
}

// Loose structural contract matching Mono Studio's runtime createMSCodeAPI return shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MSCodeAPILike = Record<string, any>;

let runtimeApi: MSCodeAPILike | null = null;
let runtimeContext: ExtensionContextLike | null = null;

export function setRuntimeApi(api: MSCodeAPILike, context?: ExtensionContextLike): void {
  runtimeApi = api;
  if (context) {
    runtimeContext = context;
  }
}

export function getRuntimeApi(): MSCodeAPILike {
  if (!runtimeApi) {
    throw new Error('[cpp_mscode] MS Code runtime API not initialized.');
  }
  return runtimeApi;
}

export function hasRuntimeApi(): boolean {
  return runtimeApi !== null;
}

export function getExtensionContext(): ExtensionContextLike | null {
  return runtimeContext;
}

export function getSecretStorage(): SecretStorage | null {
  if (runtimeContext?.secrets) return runtimeContext.secrets;
  if (runtimeApi?.secrets) return runtimeApi.secrets as SecretStorage;
  return null;
}
