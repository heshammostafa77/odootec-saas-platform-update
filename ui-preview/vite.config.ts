import {defineConfig} from 'vite';
export default defineConfig({base:'/ui-preview/',server:{host:'127.0.0.1'},build:{target:'es2022',sourcemap:false}});
