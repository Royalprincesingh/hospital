import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
 plugins:[react()],
 build:{rollupOptions:{output:{manualChunks(id){if(id.includes('node_modules'))return 'vendor';}}}},
 server:{proxy:{'/api':{target:process.env.HOSPITAL_API_TARGET||'http://127.0.0.1:5000'},'/media':{target:process.env.HOSPITAL_API_TARGET||'http://127.0.0.1:5000'}}}
});
