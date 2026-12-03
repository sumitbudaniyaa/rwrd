import React, { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@tiptable/ui';
import { AuthProvider } from './context/AuthContext.js';
import { RealtimeProvider } from './context/RealtimeContext.js';
import { ProtectedRoute } from './components/ProtectedRoute.js';
import { KdsLayout } from './layouts/KdsLayout.js';
import { LoginScreen } from './screens/LoginScreen.js';
import { KdsBoardScreen } from './screens/KdsBoardScreen.js';

export function createKitchenQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export const App: React.FC = () => {
  const [queryClient] = useState(createKitchenQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider position="bottom-right">
        <AuthProvider>
          <RealtimeProvider>
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <Routes>
                <Route path="/login" element={<LoginScreen />} />
                <Route element={<ProtectedRoute />}>
                  <Route path="/" element={<KdsLayout />}>
                    <Route index element={<KdsBoardScreen />} />
                  </Route>
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </RealtimeProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
};

export default App;
