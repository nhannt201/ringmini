// Assist TypeScript in resolving the @/ alias in the editor/build when using Node16 resolution
declare module '@/api' {
  import api from '@/api/index'
  export default api
}

declare module '@/*'
