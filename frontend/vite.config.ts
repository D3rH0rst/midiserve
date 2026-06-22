import { defineConfig } from 'vite';

// SharedArrayBuffer (required by Emscripten pthreads) is only available in
// cross-origin isolated contexts, so we must send COOP/COEP headers.
const crossOriginHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  server:  { headers: crossOriginHeaders },
  preview: { headers: crossOriginHeaders },
});
