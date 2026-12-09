import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Maps named imports from `lucide-react` directly to their individual ESM icon modules
 * using lucide-react's own entry table, avoiding parsing 1,600+ unused icon files during builds.
 */
function optimizeLucideImports(): Plugin {
  let exportMap: Map<string, string> | null = null;

  function getExportMap(): Map<string, string> {
    if (exportMap) return exportMap;
    exportMap = new Map();
    try {
      const entryPath = path.resolve(__dirname, 'node_modules/lucide-react/dist/esm/lucide-react.js');
      const content = fs.readFileSync(entryPath, 'utf8');
      const lineRegex = /export\s*\{([^}]+)\}\s*from\s*['"]\.\/icons\/([^'"]+)['"]/g;
      let match: RegExpExecArray | null;
      while ((match = lineRegex.exec(content)) !== null) {
        const specifiers = match[1].split(',');
        const iconFile = match[2];
        for (const spec of specifiers) {
          const parts = spec.trim().split(/\s+as\s+/);
          const exportedName = (parts[1] ?? parts[0])?.trim();
          if (exportedName) {
            exportMap.set(exportedName, `lucide-react/dist/esm/icons/${iconFile}`);
          }
        }
      }
    } catch {
      // Fallback gracefully to standard barrel resolution if structure changes
    }
    return exportMap;
  }

  return {
    name: 'optimize-lucide-imports',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('/src/') || !code.includes('lucide-react')) return null;
      const map = getExportMap();
      if (map.size === 0) return null;

      const importRegex = /import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]\s*;?/g;
      let changed = false;

      const transformed = code.replace(importRegex, (fullMatch, importsBlock: string) => {
        const lines: string[] = [];
        const specs = importsBlock
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

        for (const spec of specs) {
          if (spec.startsWith('type ')) return fullMatch;
          const [imported, local] = spec.split(/\s+as\s+/).map((s) => s.trim());
          const targetModule = map.get(imported);
          if (!targetModule) return fullMatch;
          lines.push(`import ${local || imported} from '${targetModule}';`);
        }

        changed = true;
        return lines.join('\n');
      });

      return changed ? { code: transformed, map: null } : null;
    },
  };
}

export default defineConfig({
  plugins: [optimizeLucideImports(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      maxParallelFileOps: 4,
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-motion': ['framer-motion', 'gsap'],
          'vendor-data': ['@supabase/supabase-js', '@tanstack/react-query', 'zod', 'react-hook-form'],
          'vendor-charts': ['recharts'],
        },
      },
    },
  },
});
