/// <reference types="vite/client" />

import type { OrbadeApi } from '../../shared/api'

declare global {
  interface Window {
    api: OrbadeApi
  }
}
