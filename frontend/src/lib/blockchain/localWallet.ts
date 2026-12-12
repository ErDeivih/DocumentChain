/**
 * @fileoverview Wallet local de demostración.
 *
 * Cuando se compila con VITE_LOCAL_WALLET=true y el navegador no tiene una
 * wallet instalada, se inyecta un proveedor EIP-1193 mínimo que reenvía las
 * peticiones al nodo Hardhat local. Hardhat tiene las cuentas de prueba
 * desbloqueadas, así que puede firmar mensajes y transacciones sin MetaMask.
 *
 * Las claves de esas cuentas son públicas y solo sirven para una red local.
 */

const RPC_URL = import.meta.env.VITE_BLOCKCHAIN_RPC_URL || 'http://localhost:8545';
const CHAIN_ID = parseInt(import.meta.env.VITE_CHAIN_ID || '31337', 10);
const ACCOUNT_INDEX = parseInt(import.meta.env.VITE_LOCAL_WALLET_INDEX || '1', 10);

type Listener = (...args: unknown[]) => void;

interface JsonRpcResponse {
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

async function rpcRequest(method: string, params: unknown[] = []): Promise<unknown> {
  const response = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
  });

  const payload = (await response.json()) as JsonRpcResponse;

  if (payload.error) {
    const error = new Error(payload.error.message || `Error RPC en ${method}`) as Error & { code?: number };
    error.code = payload.error.code;
    throw error;
  }

  return payload.result;
}

class LocalWalletProvider {
  readonly isMetaMask = true;
  readonly isDocumentChainLocalWallet = true;

  private selectedAccount: string | null = null;
  private accountsPromise: Promise<string[]> | null = null;
  private listeners = new Map<string, Set<Listener>>();

  private async loadAccounts(): Promise<string[]> {
    if (this.selectedAccount) {
      return [this.selectedAccount];
    }

    if (!this.accountsPromise) {
      this.accountsPromise = rpcRequest('eth_accounts')
        .then((result) => {
          const accounts = Array.isArray(result) ? (result as string[]) : [];
          if (accounts.length === 0) {
            throw new Error('El nodo Hardhat local no tiene cuentas disponibles');
          }
          const index = Math.min(Math.max(ACCOUNT_INDEX, 0), accounts.length - 1);
          this.selectedAccount = accounts[index];
          return [this.selectedAccount];
        })
        .catch((error) => {
          this.accountsPromise = null;
          throw error;
        });
    }

    return this.accountsPromise;
  }

  async request({ method, params }: { method: string; params?: unknown[] }): Promise<unknown> {
    switch (method) {
      case 'eth_requestAccounts':
      case 'eth_accounts':
        return this.loadAccounts();

      case 'wallet_switchEthereumChain':
        return null;

      case 'wallet_addEthereumChain':
        return null;

      case 'eth_chainId':
        return `0x${CHAIN_ID.toString(16)}`;

      case 'net_version':
        return String(CHAIN_ID);

      default:
        return rpcRequest(method, params || []);
    }
  }

  on(event: string, listener: Listener): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
  }

  addListener(event: string, listener: Listener): void {
    this.on(event, listener);
  }

  removeListener(event: string, listener: Listener): void {
    this.listeners.get(event)?.delete(listener);
  }

  off(event: string, listener: Listener): void {
    this.removeListener(event, listener);
  }
}

export function installLocalWallet(): void {
  if (typeof window === 'undefined') {
    return;
  }

  if (import.meta.env.VITE_LOCAL_WALLET !== 'true') {
    return;
  }

  // Si hay una wallet real instalada, se respeta.
  if (window.ethereum) {
    return;
  }

  window.ethereum = new LocalWalletProvider() as unknown as Window['ethereum'];
  console.info('[DocumentChain] Wallet local de demo activada (cuenta desbloqueada del nodo Hardhat).');
}

export default installLocalWallet;
