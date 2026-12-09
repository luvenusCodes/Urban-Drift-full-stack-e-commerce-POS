import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { ProtectedRoute } from "./components/layout/ProtectedRoute";
import { LoginPage } from "./pages/auth/LoginPage";
import { HomePage } from "./pages/storefront/HomePage";
import { ProductDetailPage } from "./pages/storefront/ProductDetailPage";
import { CartPage } from "./pages/storefront/CartPage";
import { CheckoutPage } from "./pages/storefront/CheckoutPage";
import { MyOrdersPage } from "./pages/storefront/MyOrdersPage";
import { OrdersReturnsPage } from "./pages/admin/OrdersReturnsPage";
import { InventoryPage } from "./pages/admin/InventoryPage";
import { PromotionsPage } from "./pages/admin/PromotionsPage";
import { ExpensesPage } from "./pages/admin/ExpensesPage";
import { DashboardPnLPage } from "./pages/admin/DashboardPnLPage";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <Routes>
            {/* Public Storefront */}
            <Route path="/" element={<HomePage />} />
            <Route
              path="/products/:productId"
              element={<ProductDetailPage />}
            />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Authenticated Customer Routes */}
            <Route element={<ProtectedRoute />}>
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/orders" element={<MyOrdersPage />} />
            </Route>

            {/* Staff & Admin Operations Routes */}
            <Route element={<ProtectedRoute requireStaff />}>
              <Route
                path="/admin"
                element={<Navigate to="/admin/orders" replace />}
              />
              <Route path="/admin/orders" element={<OrdersReturnsPage />} />
              <Route path="/admin/inventory" element={<InventoryPage />} />
              <Route path="/admin/promotions" element={<PromotionsPage />} />
              <Route path="/admin/expenses" element={<ExpensesPage />} />

              {/* Financial Reporting RBAC Gate */}
              <Route
                element={
                  <ProtectedRoute requiredPermission="report:financial" />
                }
              >
                <Route path="/admin/pnl" element={<DashboardPnLPage />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}