/// <reference types="vitest/config" />
import path from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { presets } from './vite/presets.ts'

export default defineConfig({
    plugins: [vue(), presets(path.resolve(import.meta.dirname, 'presets'))],
    resolve: {
        alias: { '~': path.resolve(import.meta.dirname, 'src') },
    },
    css: {
        preprocessorOptions: {
            scss: {
                additionalData: '@use "~/assets/scss/_resources.scss" as *;',
            },
        },
    },
    test: {
        include: ['test/**/*.test.ts'],
    },
})
