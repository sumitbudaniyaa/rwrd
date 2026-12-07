import React, { useEffect, useState } from 'react';
import './i18n/index.js';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@tiptable/ui';
import { CartProvider } from './context/CartContext.js';
import { DinerLoyaltyProvider } from './context/DinerLoyaltyContext.js';
import { RestaurantProvider } from './context/RestaurantContext.js';
import { LoyaltyAuthModal } from './components/LoyaltyAuthModal.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { MenuScreen } from './screens/MenuScreen.js';
import { OrderTrackerScreen } from './screens/OrderTrackerScreen.js';
import { StaffScreen } from './screens/StaffScreen.js';
import { AmountScreen } from './screens/AmountScreen.js';
import { PayScreen } from './screens/PayScreen.js';
import { ThanksScreen } from './screens/ThanksScreen.js';
import { NoTokenScreen } from './screens/NoTokenScreen.js';
import { LiquidGlassIntro } from './components/LiquidGlassIntro.js';

function createCustomerQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 60 * 1000,
      },
    },
  });
}

const RedirectQrRoute: React.FC = () => {
  const { token, '*': splat } = useParams<{ token: string; '*': string }>();
  const target = splat ? `/t/${token}/${splat}` : `/t/${token}`;
  return <Navigate to={target} replace />;
};

const RestaurantLayout: React.FC = () => {
  const navigate = useNavigate();
  const { token } = useParams<{ token: string }>();

  // Detect when customer returns to browser tab from UPI app
  useEffect(() => {
    const checkReturnFromUpi = () => {
      try {
        const savedTip = sessionStorage.getItem('tiptable_active_tip');
        if (savedTip && document.visibilityState === 'visible') {
          const parsed = JSON.parse(savedTip);
          // If tip was initiated within the last 15 minutes, advance to thanks screen
          if (Date.now() - parsed.timestamp < 15 * 60 * 1000) {
            navigate(`/t/${token}/thanks`, { state: parsed, replace: true });
          }
        }
      } catch {
        // Ignore
      }
    };

    document.addEventListener('visibilitychange', checkReturnFromUpi);
    window.addEventListener('pageshow', checkReturnFromUpi);

    return () => {
      document.removeEventListener('visibilitychange', checkReturnFromUpi);
      window.removeEventListener('pageshow', checkReturnFromUpi);
    };
  }, [token, navigate]);

  return (
    <RestaurantProvider>
      <DinerLoyaltyProvider>
        <CartProvider token={token || ''}>
          <Outlet />
          <LoyaltyAuthModal />
        </CartProvider>
      </DinerLoyaltyProvider>
    </RestaurantProvider>
  );
};

export const App: React.FC = () => {
  const [queryClient] = useState(createCustomerQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider position="bottom-center">
        <BrowserRouter>
          <LiquidGlassIntro />
          <div className="mx-auto customer-viewport-shell max-w-[420px] bg-[#FAFAF9] text-stone-900 sm:border-x sm:border-stone-200/70 shadow-sm flex flex-col font-sans overflow-x-hidden">
            <Routes>
              {/* Direct QR Link: /r/:token -> /t/:token */}
              <Route path="/r/:token/*" element={<RedirectQrRoute />} />
              <Route path="/r/:token" element={<RedirectQrRoute />} />

              <Route path="/t/:token" element={<RestaurantLayout />}>
                <Route index element={<HomeScreen />} />
                <Route path="menu" element={<MenuScreen />} />
                <Route path="orders" element={<OrderTrackerScreen />} />
                <Route path="staff" element={<StaffScreen />} />
                <Route path="staff/:staffId" element={<AmountScreen />} />
                <Route path="staff/:staffId/pay" element={<PayScreen />} />
                <Route path="thanks" element={<ThanksScreen />} />
              </Route>

              {/* Direct visit without token */}
              <Route path="/" element={<NoTokenScreen />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
};
