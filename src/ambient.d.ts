// Ambient declaration for standalone .msxt bundle compilation (@mscode/api).
declare module '@mscode/api' {
  import type { MSCodeAPILike } from './util/api';
  export const mscode: MSCodeAPILike;
}
