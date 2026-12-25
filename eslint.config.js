import js from '@eslint/js'
import globals from 'globals'
import pluginVue from 'eslint-plugin-vue'
import stylistic from '@stylistic/eslint-plugin'
import tseslint from 'typescript-eslint'

// Mirrors the stylistic setup of @nuxt/eslint used in the other projects
export default tseslint.config(
    { ignores: ['dist', 'node_modules', '.agents', '.claude', 'docs/prototype', 'src/vendor'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    ...pluginVue.configs['flat/recommended'],
    stylistic.configs.customize({ indent: 4, quotes: 'single', semi: false }),
    {
        files: ['**/*.vue'],
        languageOptions: { parserOptions: { parser: tseslint.parser } },
    },
    {
        languageOptions: { globals: globals.browser },
        rules: {
            'vue/html-indent': ['error', 4],
            // Replace .editorconfig: LF line endings, no BOM
            '@stylistic/linebreak-style': ['error', 'unix'],
            'unicode-bom': ['error', 'never'],
        },
    },
)
