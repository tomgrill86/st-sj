import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => {
  if (command !== 'serve') throw new Error('The Supabase Auth preview is local development only.');

  return {
    plugins: [
      react(),
      {
        name: 'local-supabase-auth-preview',
        transformIndexHtml: {
          order: 'pre',
          handler: () => `<!doctype html>
<html lang="nb">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>STÆSJ Auth</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/auth-preview/main.jsx"></script>
  </body>
</html>`,
        },
      },
    ],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
  };
});
