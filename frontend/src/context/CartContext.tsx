import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";

export interface CartItem {
    variant_id: string;
    product_id: string;
    product_name: string;
    sku: string;
    size?: string | null;
    color: string | null;
    unit_price: number;
    image_url?: string | null;
    quantity: number;
    max_stock: number;
}

interface CartContextValue {
    items: CartItem[];
    totalItems: number;
    subtotal: number;
    addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
    updateQuantity: (variantId: string, qunatity: number) => void;
    removeItem: (variantId: string) => void;
    clearCart: () => void;
}

const CART_STORAGE_KEY = "ud_cart_items";

const CartContext = createContext<CartContextValue | undefined>(undefined);

function loadInitialCart(): CartItem[] {
    try {
        const raw = localStorage.getItem(CART_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function CartProvider({ children }: { children: ReactNode }) {
    const [items, setItems] = useState<CartItem[]>(loadInitialCart);

    useEffect(() => {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    }, [items]);

    const addItem = useCallback(
        (incoming: Omit<CartItem, "quantity">, quantity = 1) => {
            if (incoming.max_stock <= 0 || quantity <= 0) return;

            setItems((prev) => {
                const existingIndex = prev.findIndex(
                    (i) => i.variant_id === incoming.variant_id
                );

                if (existingIndex === -1) {
                    const clampedQty = Math.min(quantity, incoming.max_stock);
                    return [...prev, { ...incoming, quantity: clampedQty }];
                }

                const updated = [...prev];
                const current = updated[existingIndex];
                const nextQty = Math.min(
                    current.quantity + quantity,
                    incoming.max_stock
                );
                updated[existingIndex] = {
                    ...current,
                    ...incoming,
                    quantity: nextQty,
                };
                return updated;
            });
        },
        []
    );

    const updateQuantity = useCallback((variantId: string, quantity: number) => {
        setItems((prev) => {
            if (quantity <= 0) {
                return prev.filter((i) => i.variant_id !== variantId);
            }
            return prev.map((item) =>
                item.variant_id === variantId
                    ? { ...item, quantity: Math.min(quantity, item.max_stock) }
                    : item
            );
        });
    }, []);

    const removeItem = useCallback((variantId: string) => {
        setItems((prev) => prev.filter((i) => i.variant_id !== variantId));
    }, []);

    const clearCart = useCallback(() => {
        setItems([]);
    }, []);

    const totalItems = useMemo(
        () => items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
        [items]
    );

    const subtotal = useMemo(
        () => items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
        [items]
    );

    const value = useMemo<CartContextValue>(
        () => ({
            items,
            totalItems,
            subtotal,
            addItem,
            updateQuantity,
            removeItem,
            clearCart,
        }),
        [items, totalItems, subtotal, addItem, updateQuantity, removeItem, clearCart]
    );

    return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
    const ctx = useContext(CartContext);
    if (!ctx) {
        throw new Error("useCart must be used within a CartProvider");
    }
    return ctx;
}