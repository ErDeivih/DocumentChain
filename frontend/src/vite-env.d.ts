/// <reference types="vite/client" />

/**
 * Variables de entorno disponibles en tiempo de compilación para Vite.
 *
 * @see {@link https://vitejs.dev/guide/env-and-mode.html}
 */
interface ImportMetaEnv {
    /** URL base de la API del backend. */
    readonly VITE_API_URL: string
    /** Nombre de la aplicación expuesto al cliente. */
    readonly VITE_APP_NAME: string
    /** URL del nodo blockchain local. */
    readonly VITE_BLOCKCHAIN_RPC_URL: string
    /** Identificador de la cadena. */
    readonly VITE_CHAIN_ID: string
    /** Dirección del contrato DocumentRegistry. */
    readonly VITE_CONTRACT_REGISTRY: string
    /** Activa la wallet local de demostración (sin MetaMask). */
    readonly VITE_LOCAL_WALLET: string
    /** Índice de la cuenta del nodo local que usa la wallet de demo. */
    readonly VITE_LOCAL_WALLET_INDEX: string
    // more env variables...
}

/**
 * Extensión del objeto `ImportMeta` para incluir las variables de entorno tipadas.
 */
interface ImportMeta {
    /** Conjunto de variables de entorno definidas en archivos `.env`. */
    readonly env: ImportMetaEnv
}
