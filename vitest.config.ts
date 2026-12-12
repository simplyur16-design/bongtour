import { defineConfig } from 'vitest/config'
import path from 'node:path'

// REGRESSION-FREEZE[simplyur-mobile-inapp-eximbay-checkout]: vitest include apps/simplyur-mobile — manifest
// REGRESSION-FREEZE[simplyur-mobile-vitest-tsconfig]: apps/simplyur-mobile tsconfig standalone (no expo extend) — manifest
export default defineConfig({
  oxc: {
    jsx: {
      runtime: "automatic",
    },
  },
  test: {
    include: [
      'lib/**/*.test.ts',
      'app/**/*.test.ts',
      'apps/simplyur-mobile/src/**/*.test.ts',
    ],
    exclude: ['node_modules', 'tests/**', '.next', 'dist', '_bundle3i_tmp', '_files_zip_tmp'],
    // REGRESSION-FREEZE[supplier-request-gate-1212]: 테스트에서 공급사 실제 요청 차단 — manifest
    setupFiles: ['lib/supplier-request-gate.vitest-setup.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
})
