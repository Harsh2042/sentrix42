/**
 * Tiny compile-time Demo Mode flag so real production builds exclude demoRuntime.js completely.
 */
export const IS_DEMO_MODE =
  typeof import.meta !== 'undefined' &&
  import.meta.env?.VITE_DEMO_MODE === 'true';
