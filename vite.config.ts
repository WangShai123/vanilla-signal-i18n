import { defineConfig } from 'vite-plus';
import type { OxfmtConfig } from 'oxfmt';
import fmtConfig from './.oxfmtrc.json' with { type: 'json' };

export default defineConfig({
  pack: {
    entry: 'src/index.ts',
    outDir: 'dist',
    format: ['esm', 'umd'],
    globalName: 'vanillaSignalI18n',
    target: 'es2020',
    platform: 'browser',
    minify: true,
    clean: true,
    outputOptions: {
      globals: {
        'vanilla-signal': 'vanillaSignal',
      },
    },
    outExtensions({ format }) {
      return {
        js: format === 'es' ? '.js' : '.js',
      };
    },
    dts: true,
    exports: false,
  },

  lint: {
    ignorePatterns: ['dist/**'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      'no-console': ['error', { allow: ['error', 'warn'] }],
    },
  },

  fmt: fmtConfig as OxfmtConfig,
});
