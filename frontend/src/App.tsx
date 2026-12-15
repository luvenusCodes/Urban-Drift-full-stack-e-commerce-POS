import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { ProtectedRoute } from "./components/layout/ProtectedRoute";
import { LoginPage } from "./pages/auth/LoginPage";
import { HomePage } from "./pages/storefront/HomePage";
import { AboutUsPage } from "./pages/storefront/AboutUsPage";
import { ProductDetailPage } from "./pages/storefront/ProductDetailPage";
import { CartPage } from "./pages/storefront/CartPage";
import { CheckoutPage } from "./pages/storefront/CheckoutPage";
import { MyOrdersPage } from "./pages/storefront/MyOrdersPage";
import { NotificationsPage } from "./pages/storefront/NotificationsPage";
import { ReturnsPage } from "./pages/storefront/ReturnsPage";
import { OrdersReturnsPage } from "./pages/admin/OrdersReturnsPage";
import { InventoryPage } from "./pages/admin/InventoryPage";
import { PromotionsPage } from "./pages/admin/PromotionsPage";
import { ExpensesPage } from "./pages/admin/ExpensesPage";
import { DashboardPnLPage } from "./pages/admin/DashboardPnLPage";
import { StaffAccountsPage } from "./pages/admin/StaffAccountsPage";
import { PosCheckoutPage } from "./pages/admin/PosCheckoutPage";
import { AiInsightsPage } from "./pages/admin/AiInsightsPage";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <Routes>
            {/* Public Storefront */}
            <Route path="/" element={<HomePage />} />
            <Route path="/about" element={<AboutUsPage />} />
            <Route
              path="/products/:productId"
              element={<ProductDetailPage />}
            />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/returns" element={<ReturnsPage />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Guest & Authenticated Customer Checkout / Order Tracking */}
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/orders" element={<MyOrdersPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />

            {/* Staff & Owner Shared Operations Routes */}
            <Route element={<ProtectedRoute requireStaff />}>
              <Route
                path="/admin"
                element={<Navigate to="/admin/pos" replace />}
              />
              <Route path="/admin/pos" element={<PosCheckoutPage />} />
              <Route path="/admin/orders" element={<OrdersReturnsPage />} />

              {/* Owner-Only Routes */}
              <Route element={<ProtectedRoute requireOwner />}>
                <Route path="/admin/inventory" element={<InventoryPage />} />
                <Route path="/admin/promotions" element={<PromotionsPage />} />
                <Route path="/admin/expenses" element={<ExpensesPage />} />
                <Route path="/admin/pnl" element={<DashboardPnLPage />} />
                <Route path="/admin/ai-insights" element={<AiInsightsPage />} />
                <Route path="/admin/staff" element={<StaffAccountsPage />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}