import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './contexts/AuthContext';
import { WalletManagerProvider } from './contexts/WalletManagerContext';
import { ActiveWalletProvider } from './contexts/ActiveWalletContext';
import { ToastProvider } from './components/ui/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import App from './App';
import { installLocalWallet } from './lib/blockchain/localWallet';
import './index.css';

// En Docker, activa la wallet local de demo si no hay MetaMask instalada.
installLocalWallet();

/**
 * Cliente de React Query configurado con opciones por defecto para toda la aplicación.
 * Desactiva la revalidación al enfocar la ventana, limita los reintentos a 1
 * y establece un tiempo de frescura de 5 minutos.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000, // 5 minutes
    },
  },
});

/**
 * Punto de entrada de la aplicación React.
 *
 * Monta el árbol de componentes dentro del DOM, envolviendo la aplicación con los
 * proveedores de rutas, estado de servidor, autenticación, gestión de wallets y notificaciones.
 */
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <WalletManagerProvider>
              <ActiveWalletProvider>
                <ToastProvider>
                  <App />
                </ToastProvider>
              </ActiveWalletProvider>
            </WalletManagerProvider>
          </AuthProvider>
        </QueryClientProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
