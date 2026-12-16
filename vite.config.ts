import {defineConfig} from 'vite'
export default defineConfig({
  base:'./',
  server:{host:'127.0.0.1',fs:{deny:['.env','.env.*','**/.git/**','**/*.md','**/*.sql','**/.local/**','**/*.{pem,crt}']}}
})
