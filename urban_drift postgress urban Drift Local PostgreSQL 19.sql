-- 1. Lock down public schema
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- 2. Grant schema access
GRANT USAGE ON SCHEMA public TO urban_drift_app, urban_drift_readonly;
GRANT USAGE, CREATE ON SCHEMA public TO urban_drift_owner;

-- 3. Default privileges on future tables
ALTER DEFAULT PRIVILEGES FOR ROLE urban_drift_migrator IN SCHEMA public
	GRANT SELECT, INSERT, UPDATE ON TABLES TO urban_drift_app;

ALTER DEFAULT PRIVILEGES FOR ROLE urban_drift_migrator IN SCHEMA public
	GRANT SELECT ON TABLES TO urban_drift_readonly;

ALTER DEFAULT PRIVILEGES FOR ROLE urban_drift_owner IN SCHEMA public
	GRANT SELECT, INSERT, UPDATE ON TABLES TO urban_drift_app;

ALTER DEFAULT PRIVILEGES FOR ROLE urban_drift_owner IN SCHEMA public
	GRANT SELECT ON TABLES TO urban_drift_readonly;

SELECT defaclrole::regrole, defaclnamespace::regnamespace, defaclobjtype, defaclacl
FROM pg_default_acl;

-- Domain 1: Identity and Access Management 
	--users
CREATE TABLE users (
	user_id UUID PRIMARY KEY DEFAULT uuidv7(),
	email VARCHAR(255) NOT NULL UNIQUE
	CHECK (email = LOWER(email)),
	password_hash TEXT NOT NULL,
	full_name VARCHAR(150) NOT NULL
	CHECK (LENGTH(TRIM(full_name)) > 0),
	phone_number VARCHAR(20) NULL UNIQUE,
	status VARCHAR(20) NOT NULL DEFAULT 'active'
	CHECK (status IN ('active', 'suspended', 'deactivated')),
	is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
	two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
	two_factor_secret TEXT NULL,
	created_by UUID NULL,
	CHECK (created_by IS NULL OR created_by <> user_id),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	deleted_at TIMESTAMPTZ NULL DEFAULT NULL,
	FOREIGN KEY (created_by) REFERENCES users(user_id) 
);
ALTER TABLE users OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE users TO urban_drift_app;
GRANT SELECT ON TABLE users TO urban_drift_readonly;

-- Reusable trigger function for automatic updated_at timestamps
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
	NEW.updated_at = NOW();
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION set_updated_at() OWNER TO urban_drift_owner;
-- Attach trigger to users table
CREATE TRIGGER trg_users_set_updated_at
	BEFORE UPDATE ON users
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();

	--roles
CREATE TABLE roles (
	role_id UUID PRIMARY KEY DEFAULT uuidv7(),
	name VARCHAR(50) NOT NULL UNIQUE
	CHECK (name = LOWER(TRIM(name)) AND LENGTH(name) > 0),
	display_name VARCHAR(100) NOT NULL
	CHECK (LENGTH(TRIM(display_name)) > 0),
	description TEXT NULL,
	is_system_role BOOLEAN NOT NULL DEFAULT FALSE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE roles OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE roles TO urban_drift_app;
GRANT SELECT ON TABLE roles TO urban_drift_readonly;
CREATE TRIGGER trg_roles_set_updated_at
	BEFORE UPDATE ON roles
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();

	--permissions
CREATE TABLE permissions (
	permission_id UUID PRIMARY KEY DEFAULT uuidv7(),
	code VARCHAR(100) NOT NULL UNIQUE
	CHECK (code = LOWER(TRIM(code)) AND LENGTH(code) > 0),
	resource VARCHAR(50) NOT NULL
	CHECK (resource = LOWER(TRIM(resource)) AND LENGTH(resource) > 0),
	action VARCHAR(50) NOT NULL
	CHECK (action = LOWER(TRIM(action)) AND LENGTH(action) > 0),
	description TEXT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	CONSTRAINT uq_permissions_resource_action UNIQUE (resource, action)
);
ALTER TABLE permissions OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE permissions TO urban_drift_app;
GRANT SELECT ON TABLE permissions TO urban_drift_readonly;

	--user_roles
CREATE TABLE user_roles (
	user_role_id UUID PRIMARY KEY DEFAULT uuidv7(),
	user_id UUID NOT NULL,
	role_id UUID NOT NULL,
	assigned_by UUID NULL,
	assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	revoked_by UUID NULL,
	revoked_at TIMESTAMPTZ NULL
	CHECK (revoked_at IS NULL OR revoked_at >= assigned_at),	
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE RESTRICT,
	FOREIGN KEY (assigned_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (revoked_by) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_user_roles_active
		ON user_roles (user_id, role_id)
		WHERE revoked_at IS NULL;
ALTER TABLE user_roles OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE user_roles TO urban_drift_app;
GRANT SELECT ON TABLE user_roles TO urban_drift_readonly;

	--role_permissions
CREATE TABLE role_permissions (
	role_permission_id UUID PRIMARY KEY DEFAULT uuidv7(),
	role_id UUID NOT NULL,
	permission_id UUID NOT NULL,
	granted_by UUID NULL,
	granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	revoked_by UUID NULL,
	revoked_at TIMESTAMPTZ NULL
	CHECK (revoked_at IS NULL OR revoked_at >= granted_at),
	FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE RESTRICT,
	FOREIGN KEY (permission_id) REFERENCES permissions(permission_id) ON DELETE RESTRICT,
	FOREIGN KEY (granted_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (revoked_by) REFERENCES users(user_id) ON DELETE RESTRICT 
);
CREATE UNIQUE INDEX uq_role_permissions_active
	ON role_permissions (role_id, permission_id)
	WHERE revoked_at IS NULL;
ALTER TABLE role_permissions OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE role_permissions TO urban_drift_app;
GRANT SELECT ON TABLE role_permissions TO urban_drift_readonly;

	--login_history
CREATE TABLE login_history (
	login_id UUID PRIMARY KEY DEFAULT uuidv7(),
	user_id UUID NULL,
	attempted_email VARCHAR(255) NOT NULL
	CHECK (attempted_email = LOWER(attempted_email)),
	outcome VARCHAR(30) NOT NULL
	CHECK (outcome IN ('success', 'invalid_credentials', 'account_suspended',
		'account_deactivated', 'mfa_failed')),
	failure_reason VARCHAR(100) NULL,
	ip_address INET NULL,
	user_agent TEXT NULL,
	logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE INDEX idx_login_history_user_logged_at
	ON login_history (user_id, logged_at DESC);
ALTER TABLE login_history OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE login_history TO urban_drift_app;
GRANT SELECT ON TABLE login_history TO urban_drift_readonly;

-- Seed core system roles
INSERT INTO roles (name, display_name, description, is_system_role)
VALUES 
	('owner', 'Owner', 'Full administrative and financial authority over Urban Drift.', TRUE),
    ('staff', 'Store Staff', 'Operational access controlled by owner-assigned permissions.', TRUE),
    ('customer', 'Customer', 'Registered online and physical storefront shopper.', TRUE);
SELECT role_id, name, display_name, is_system_role FROM roles;

-- Domain 2: Customer Profiles and Addresses
 -- customer_profiles
CREATE TABLE customer_profiles (
	customer_profile_id UUID PRIMARY KEY DEFAULT uuidv7(),
	user_id UUID NOT NULL UNIQUE,
	preferred_size VARCHAR(20) NULL,
	preferred_communication VARCHAR(20) NOT NULL DEFAULT 'email'
	CHECK (preferred_communication IN ('email', 'sms', 'whatsapp')),
	marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
	notes TEXT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_customer_profiles_set_updated_at
	BEFORE UPDATE ON customer_profiles
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE customer_profiles OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE customer_profiles TO urban_drift_app;
GRANT SELECT ON TABLE customer_profiles TO urban_drift_readonly;

	--customer_addresses
CREATE TABLE customer_addresses (
	address_id UUID PRIMARY KEY DEFAULT uuidv7(),
	user_id UUID NOT NULL,
	label VARCHAR(50) NOT NULL DEFAULT 'Default',
	recipient_name VARCHAR(150) NOT NULL 
	CHECK (LENGTH(TRIM(recipient_name)) > 0),
	recipient_phone VARCHAR(20) NOT NULL
	CHECK (LENGTH(TRIM(recipient_phone)) > 0),
	town_or_county VARCHAR(100) NOT NULL
	CHECK (LENGTH(TRIM(town_or_county)) > 0),
	delivery_notes TEXT NULL,
	is_default BOOLEAN NOT NULL DEFAULT FALSE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	deleted_at TIMESTAMPTZ NULL DEFAULT NULL,
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE INDEX idx_customer_addresses_user_id
	ON customer_addresses (user_id)
	WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_customer_address_default 
	ON customer_addresses (user_id)
	WHERE is_default = TRUE 
	AND deleted_at IS NULL;
CREATE TRIGGER trg_customer_addresses_set_updated_at
	BEFORE UPDATE ON customer_addresses
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE customer_addresses OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE customer_addresses TO urban_drift_app;
GRANT SELECT ON TABLE customer_addresses TO urban_drift_readonly;

--Domain 3: Product Catalogue and Variants
 -- categories
CREATE TABLE categories (
	category_id UUID PRIMARY KEY DEFAULT uuidv7(),
	parent_category_id UUID NULL
	CHECK (parent_category_id IS NULL
		OR
		(parent_category_id <> category_id)),
	name VARCHAR(100) NOT NULL
	CHECK (LENGTH(TRIM(name)) > 0),
	slug VARCHAR(120) NOT NULL UNIQUE
	CHECK (slug = LOWER(TRIM(slug)) AND LENGTH(slug) > 0),
	description TEXT NULL,
	display_order INTEGER NOT NULL DEFAULT 0,
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	deleted_at TIMESTAMPTZ NULL,
	FOREIGN KEY (parent_category_id) REFERENCES categories(category_id)
);
CREATE TRIGGER trg_categories_set_updated_at 
	BEFORE UPDATE ON categories
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE categories OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE categories TO urban_drift_app;
GRANT SELECT ON TABLE categories TO urban_drift_readonly;

	-- products
CREATE TABLE products (
	product_id UUID PRIMARY KEY DEFAULT uuidv7(),
	category_id UUID NOT NULL,
	name VARCHAR(200) NOT NULL
	CHECK (LENGTH(TRIM(name)) > 0),
	slug VARCHAR(220) NOT NULL UNIQUE
	CHECK (slug = LOWER(TRIM(slug)) AND LENGTH(slug) > 0),
	description TEXT NULL,
	base_price NUMERIC(12,2) NOT NULL
	CHECK (base_price >= 0 AND base_price = TRUNC(base_price)),
	status VARCHAR(20) NOT NULL DEFAULT 'draft'
	CHECK (status IN ('draft', 'active', 'archived')),
	is_featured BOOLEAN NOT NULL DEFAULT FALSE,
	created_by UUID NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	deleted_at TIMESTAMPTZ NULL DEFAULT NULL,
	FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_products_set_updated_at
	BEFORE UPDATE ON products
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE products OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE products TO urban_drift_app;
GRANT SELECT ON TABLE products TO urban_drift_readonly;

	--product_variants
CREATE TABLE product_variants (
	variant_id UUID PRIMARY KEY DEFAULT uuidv7(),
	product_id UUID NOT NULL,
	sku VARCHAR(80) NOT NULL UNIQUE
	CHECK (sku = UPPER(TRIM(sku)) AND LENGTH(sku) > 0),
	variant_name VARCHAR(150) NOT NULL 
	CHECK (LENGTH(TRIM(variant_name)) > 0),
	price_override NUMERIC(12,2) NULL
	CHECK (price_override IS NULL OR (price_override >= 0  
		AND price_override = TRUNC(price_override))),
	barcode VARCHAR(100) NULL UNIQUE,
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	deleted_at TIMESTAMPTZ NULL,
	FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_product_variants_set_updated_at
	BEFORE UPDATE ON product_variants
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
CREATE INDEX idx_product_variants_product_id
	ON product_variants(product_id)
	WHERE deleted_at IS NULL;
ALTER TABLE product_variants OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE product_variants TO urban_drift_app;
GRANT SELECT ON TABLE product_variants TO urban_drift_readonly;

-- Domain 4: Inventory and Stock Ledger (FIFO Costing)
	--inventory_batches
CREATE TABLE inventory_batches (
	batch_id UUID PRIMARY KEY DEFAULT uuidv7(),
	variant_id UUID NOT NULL,
	batch_code VARCHAR(80) NOT NULL UNIQUE
	CHECK (LENGTH(TRIM(batch_code)) >0),
	unit_cost NUMERIC(12,2) NOT NULL
	CHECK (unit_cost >= 0 AND unit_cost = TRUNC(unit_cost)),
	initial_quantity INTEGER NOT NULL
	CHECK (initial_quantity > 0),
	remaining_quantity INTEGER NOT NULL
	CHECK (remaining_quantity >= 0 AND remaining_quantity <= initial_quantity),
	supplier_name VARCHAR(150) NULL,
	received_by UUID NOT NULL,
	received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (received_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_inventory_batches_set_updated_at
	BEFORE UPDATE ON inventory_batches
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
CREATE INDEX idx_inventory_batches_variant_received
	ON inventory_batches(variant_id, received_at ASC);
ALTER TABLE inventory_batches OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE inventory_batches TO urban_drift_app;
GRANT SELECT ON TABLE inventory_batches TO urban_drift_readonly;

	--inventory_movements
CREATE TABLE inventory_movements (
	movement_id UUID PRIMARY KEY DEFAULT uuidv7(),
	variant_id UUID NOT NULL,
	batch_id UUID NOT NULL,
	movement_type VARCHAR(30) NOT NULL
	CHECK (movement_type IN('purchase_in', 'sale_out', 'return_in', 'adjustment', 'damage_loss')),
	quantity_delta INTEGER NOT NULL
	CHECK (quantity_delta <> 0),
	unit_cost_snapshot NUMERIC(12,2) NOT NULL
	CHECK (unit_cost_snapshot >= 0),
	reference_type VARCHAR(50) NULL,
	reference_id UUID NULL,
	notes TEXT NULL,
	created_by UUID NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (batch_id) REFERENCES inventory_batches(batch_id) ON DELETE RESTRICT,
	FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE RESTRICT
);
CREATE INDEX idx_inventory_movements_variant_received
	ON inventory_movements(variant_id, created_at DESC);
ALTER TABLE inventory_movements OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE inventory_movements TO urban_drift_app;
GRANT SELECT ON TABLE inventory_movements TO urban_drift_readonly;

-- Domain 5: Shopping Carts and Checkout Staging
	--carts
CREATE TABLE carts (
	cart_id UUID PRIMARY KEY DEFAULT uuidv7(),
	user_id UUID NULL,
	session_token VARCHAR(128) NULL
	CHECK ((user_id IS NOT NULL)
		OR
		(session_token IS NOT NULL AND LENGTH(TRIM(session_token)) > 0)),
	status VARCHAR(20) NOT NULL DEFAULT 'active'
	CHECK (status IN ('active', 'converted', 'abandoned')),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_carts_set_updated_at
	BEFORE UPDATE ON carts
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
CREATE UNIQUE INDEX uq_carts_active_user
	ON carts(user_id)
	WHERE status = 'active' AND user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_carts_active_session 
	ON carts (session_token)
	WHERE status = 'active' AND session_token IS NOT NULL;
ALTER TABLE carts  OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE carts TO urban_drift_app;
GRANT SELECT ON TABLE carts TO urban_drift_readonly;

	--cart_items
CREATE TABLE cart_items (
	cart_item_id UUID PRIMARY KEY DEFAULT uuidv7(),
	cart_id UUID NOT NULL,
	variant_id UUID NOT NULL,
	quantity INTEGER NOT NULL
	CHECK (quantity > 0),
	added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE RESTRICT,
	FOREIGN KEY (cart_id) REFERENCES carts(cart_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_cart_items_set_updated_at
	BEFORE UPDATE ON cart_items
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
CREATE UNIQUE INDEX uq_cart_items_cart_variant
	ON cart_items(cart_id, variant_id);
ALTER TABLE cart_items OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cart_items TO urban_drift_app;
GRANT SELECT ON TABLE cart_items TO urban_drift_readonly;

-- Domain 6: Orders, Order Items and Order Status History
	--orders
CREATE TABLE orders (
	order_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_number VARCHAR(30) NOT NULL UNIQUE
	CHECK (LENGTH(TRIM(order_number)) > 0),
	user_id UUID NULL,
	channel VARCHAR(20) NOT NULL
	CHECK (channel IN ('online', 'in_store')),
	customer_name VARCHAR(150) NOT NULL
	CHECK (LENGTH(TRIM(customer_name)) > 0),
	customer_email VARCHAR(255) NULL
	CHECK (customer_email IS NULL
		OR
		customer_email = LOWER(customer_email)),
	customer_phone VARCHAR(20) NULL,
	delivery_town_or_county VARCHAR(100) NULL,
	delivery_notes TEXT NULL,
	status VARCHAR(30) NOT NULL DEFAULT 'pending_payment'
	CHECK (status IN ('pending_payment', 'paid', 'processing', 'ready_for_pickup', 'out_for_delivery', 'completed', 'cancelled', 'refunded')),
	subtotal_amount NUMERIC(12,2) NOT NULL 
	CHECK (subtotal_amount >= 0 AND subtotal_amount = TRUNC(subtotal_amount)),
	discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0
	CHECK (discount_amount >= 0 AND discount_amount = TRUNC(discount_amount)),
	delivery_fee NUMERIC (12,2) NOT NULL DEFAULT 0
	CHECK (delivery_fee >= 0 AND delivery_fee = TRUNC(delivery_fee)),
	total_amount NUMERIC(12,2) NOT NULL
	CHECK (total_amount >= 0 AND total_amount = TRUNC(total_amount)
		AND total_amount = subtotal_amount - discount_amount + delivery_fee),
	notes TEXT NULL,
	created_by UUID NULL,
	placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE INDEX idx_orders_user_placed
	ON orders (user_id, placed_at DESC);
CREATE INDEX idx_orders_status_placed
	ON orders(status, placed_at DESC);
CREATE TRIGGER trg_orders_set_updated_at
	BEFORE UPDATE ON orders
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE orders OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE orders TO urban_drift_app;
GRANT SELECT ON TABLE orders TO urban_drift_readonly;

	--order_items
CREATE TABLE order_items (
	order_item_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_id UUID NOT NULL,
	variant_id UUID NOT NULL,
	product_name_snapshot VARCHAR(200) NOT NULL,
	variant_name_snapshot VARCHAR(150) NOT NULL,
	sku_snapshot VARCHAR(80) NOT NULL,
	quantity INTEGER NOT NULL
	CHECK (quantity > 0),
	unit_price_snapshot NUMERIC(12,2) NOT NULL
	CHECK (unit_price_snapshot >= 0 AND unit_price_snapshot =
		TRUNC(unit_price_snapshot)),
	line_total NUMERIC(12,2) NOT NULL
	CHECK (line_total = quantity * unit_price_snapshot),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE RESTRICT,
	FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
);
CREATE INDEX idx_order_items_order_id
	ON order_items (order_id);
ALTER TABLE order_items OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE order_items TO urban_drift_app;
GRANT SELECT ON TABLE order_items TO urban_drift_readonly;

	--order_status_history
CREATE TABLE order_status_history (
	status_history_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_id UUID NOT NULL,
	old_status VARCHAR(30) NULL,
	new_status VARCHAR(30) NOT NULL
	CHECK (new_status IN ('pending_payment', 'paid', 'processing', 'ready_for_pickup', 
		'out_for_delivery', 'completed', 'cancelled', 'refunded')),
	changed_by UUID NULL,
	reason TEXT NULL,
	changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (changed_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
);
CREATE INDEX idx_order_status_history_order_changed
	ON order_status_history (order_id, changed_at ASC);
ALTER TABLE order_status_history OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE order_status_history TO urban_drift_app;
GRANT SELECT ON TABLE order_status_history TO urban_drift_readonly;

--Domain 7: Payments and M-pesa Transactions
	--payments
CREATE TABLE payments (
	payment_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_id UUID NOT NULL,
	payment_method VARCHAR(30) NOT NULL
	CHECK (payment_method IN ('mpesa_stk', 'mpesa_till', 'cash', 'bank_transfer')),
	amount NUMERIC(12,2) NOT NULL
	CHECK (amount > 0 AND amount = TRUNC(amount)),
	status VARCHAR(20) NOT NULL DEFAULT 'pending'
	CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
	external_reference VARCHAR(100) NULL,
	recorded_by UUID NULL,
	paid_at TIMESTAMPTZ NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (recorded_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_payments_external_ref
	ON payments (external_reference)
	WHERE external_reference IS NOT NULL;
CREATE INDEX idx_payments_order_id 
	ON payments (order_id);
CREATE TRIGGER trg_payments_set_updated_at
	BEFORE UPDATE ON payments
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE payments OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE payments TO urban_drift_app;
GRANT SELECT ON TABLE payments TO urban_drift_readonly;

	--mpesa_transactions (Daraja STK Push &Callback Log)
CREATE TABLE mpesa_transactions(
	mpesa_tx_id UUID PRIMARY KEY DEFAULT uuidv7(),
	payment_id UUID NOT NULL,
	merchant_request_id VARCHAR(100) NOT NULL,
	checkout_request_id VARCHAR(100) NOT NULL UNIQUE,
	phone_number VARCHAR(20) NOT NULL,
	amount NUMERIC(12,2) NOT NULL
	CHECK (amount > 0 AND
		amount = TRUNC(amount)),
	mpesa_receipt_number VARCHAR(50) NULL UNIQUE,
	result_code INTEGER NULL,
	result_desc TEXT NULL,
	raw_callback_payload JSONB NULL,
	transaction_date TIMESTAMPTZ NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (payment_id) REFERENCES payments(payment_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_mpesa_transactions_set_updated_at
	BEFORE UPDATE ON mpesa_transactions
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE mpesa_transactions OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE mpesa_transactions TO urban_drift_app;
GRANT SELECT ON TABLE mpesa_transactions TO urban_drift_readonly;

--Domain 8: Business Expenses and Operational Costs
	--expense_categories
CREATE TABLE expense_categories (
	expense_category_id UUID PRIMARY KEY DEFAULT uuidv7(),
	name VARCHAR(100) NOT NULL UNIQUE
	CHECK (LENGTH(TRIM(name)) > 0),
	description TEXT NULL,
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TRIGGER trg_expense_categories_set_updated_at
	BEFORE UPDATE ON expense_categories
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE expense_categories OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE expense_categories TO urban_drift_app;
GRANT SELECT ON TABLE expense_categories TO urban_drift_readonly;

	--expenses
CREATE TABLE expenses (
	expense_id UUID PRIMARY KEY DEFAULT uuidv7(),
	expense_category_id UUID NOT NULL,
	title VARCHAR(200) NOT NULL
	CHECK (LENGTH(TRIM(title)) > 0),
	amount NUMERIC(12,2) NOT NULL
	CHECK (amount > 0 AND amount = TRUNC(amount)),
	payment_method VARCHAR(30) NOT NULL
	CHECK (payment_method IN ('mpesa', 'cash', 'bank_transfer', 'card')),
	receipt_reference VARCHAR(100) NULL,
	incurred_date DATE NOT NULL DEFAULT CURRENT_DATE,
	notes TEXT NULL,
	status VARCHAR(20) NOT NULL DEFAULT 'recorded'
	CHECK (status IN('recorded', 'voided')),
	void_reason TEXT NULL
	CHECK ((status = 'recorded' AND void_reason IS NULL)
		OR (status = 'voided' AND void_reason IS NOT NULL AND
		LENGTH(TRIM(void_reason)) > 0)),
	voided_by UUID NULL,
	voided_at TIMESTAMPTZ NULL,
	CHECK ((status = 'recorded' AND void_reason IS NULL AND voided_by IS NULL AND
		voided_at IS NULL) OR (status = 'voided' AND void_reason IS NOT NULL AND
		LENGTH(TRIM(void_reason)) > 0 AND voided_by IS NOT NULL AND voided_at IS NOT NULL)),
	recorded_by UUID NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (recorded_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (voided_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (expense_category_id) REFERENCES expense_categories(expense_category_id) ON DELETE RESTRICT
);
CREATE INDEX idx_expenses_incurred_date
	ON expenses (incurred_date DESC);
CREATE TRIGGER trg_expenses_set_updated_at
	BEFORE UPDATE ON expenses
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE expenses OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE expenses TO urban_drift_app;
GRANT SELECT ON TABLE expenses TO urban_drift_readonly;

-- Domain 9: Promotions, Discounts and Vouchers
	--promotions
CREATE TABLE promotions (
	promotion_id UUID PRIMARY KEY DEFAULT uuidv7(),
	code VARCHAR(50) NOT NULL UNIQUE
	CHECK (code = UPPER(TRIM(code)) AND LENGTH(code) > 0),
	description TEXT NULL,
	discount_type VARCHAR(20) NOT NULL
	CHECK (discount_type IN('percentage', 'fixed_amount')),
	discount_value NUMERIC(12,2) NOT NULL
	CHECK (discount_value > 0 AND
		((discount_type = 'percentage' AND
		discount_value <= 100) OR (discount_type =
		'fixed_amount' AND discount_value =
		TRUNC(discount_value)))),
	min_order_amount NUMERIC(12,2) NOT NULL DEFAULT 0
	CHECK (min_order_amount >= 0 AND
		min_order_amount =
		TRUNC(min_order_amount)),
	max_uses_total INTEGER NULL
	CHECK (max_uses_total IS NULL OR max_uses_total > 0),
	max_uses_per_user INTEGER NULL
	CHECK (max_uses_per_user IS NULL OR max_uses_per_user > 0),
	current_uses INTEGER NOT NULL DEFAULT 0
	CHECK (current_uses >= 0 AND
		(max_uses_total IS NULL OR current_uses <= max_uses_total)),
	starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	expires_at TIMESTAMPTZ NULL
	CHECK (expires_at IS NULL OR expires_at > starts_at),
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_by UUID NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE TRIGGER trg_promotions_set_updated_at
	BEFORE UPDATE ON promotions
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE promotions OWNER TO urban_drift_owner;
GRANT SELECT, UPDATE, INSERT ON TABLE promotions TO urban_drift_app;
GRANT SELECT ON TABLE promotions TO urban_drift_readonly;

	--order_promotions
CREATE TABLE order_promotions (
	order_promotion_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_id UUID NOT NULL,
	promotion_id UUID NOT NULL,
	code_snapshot VARCHAR(50) NOT NULL,
	discount_applied NUMERIC(12,2) NOT NULL
	CHECK (discount_applied > 0 AND
		discount_applied =
		TRUNC(discount_applied)),
	applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (promotion_id) REFERENCES promotions(promotion_id) ON DELETE RESTRICT,
	FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_order_promotions_order_promotion
	ON order_promotions(order_id, promotion_id);
ALTER TABLE order_promotions OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE order_promotions TO urban_drift_app;
GRANT SELECT ON TABLE order_promotions TO urban_drift_readonly;

--Domain 10: Returns, Refunds and Restocking
	--return_requests
CREATE TABLE return_requests (
	return_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_id UUID NOT NULL,
	requested_by UUID NULL,
	status VARCHAR(20) NOT NULL DEFAULT 'requested'
	CHECK (status IN ('requested', 'approved', 'rejected', 'completed')),
	reason TEXT NOT NULL
	CHECK (LENGTH(TRIM(reason)) > 0),
	resolution_notes TEXT NULL,
	reviewed_by UUID NULL,
	reviewed_at TIMESTAMPTZ NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (reviewed_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (requested_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
);
CREATE INDEX idx_return_requests_order_id
	ON return_requests (order_id);
CREATE TRIGGER trg_return_requests_set_updated_at
	BEFORE UPDATE ON return_requests
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE return_requests OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE return_requests TO urban_drift_app;
GRANT SELECT ON TABLE return_requests TO urban_drift_readonly;

	--return_items
CREATE TABLE return_items (
	return_item_id UUID PRIMARY KEY DEFAULT uuidv7(),
	return_id UUID NOT NULL,
	order_item_id UUID NOT NULL,
	quantity INTEGER NOT NULL
	CHECK (quantity > 0),
	item_condition VARCHAR(20) NOT NULL
	CHECK (item_condition IN ('sellable', 'damaged')),
	restocked BOOLEAN NOT NULL DEFAULT FALSE
	CHECK (item_condition = 'sellable' OR restocked = FALSE),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (order_item_id) REFERENCES order_items(order_item_id) ON DELETE RESTRICT,
	FOREIGN KEY (return_id) REFERENCES return_requests(return_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_return_item_return_order_item
	ON return_items(return_id, order_item_id);
ALTER TABLE return_items OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE return_items TO urban_drift_app;
GRANT SELECT ON TABLE return_items TO urban_drift_readonly;

	--refunds
CREATE TABLE refunds (
	refund_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_id UUID NOT NULL,
	payment_id UUID NOT NULL,
	return_id UUID NULL,
	amount NUMERIC(12,2) NOT NULL
	CHECK (amount > 0 AND amount = TRUNC(amount)),
	refund_method VARCHAR(30) NOT NULL
	CHECK (refund_method IN ('mpesa', 'cash', 'bank_transfer')),
	external_reference VARCHAR(100) NULL,
	reason TEXT NOT NULL 
	CHECK (LENGTH(TRIM(reason)) > 0),
	processed_by UUID NOT NULL,
	refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (processed_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (return_id) REFERENCES return_requests(return_id) ON DELETE RESTRICT,
	FOREIGN KEY (payment_id) REFERENCES payments(payment_id) ON DELETE RESTRICT,
	FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
);
CREATE INDEX idx_refunds_order_id
	ON refunds (order_id);
ALTER TABLE refunds OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE refunds TO urban_drift_app;
GRANT SELECT ON TABLE refunds TO urban_drift_readonly;

-- Domain 11: Lightweight Delivery and Outreach Tracking
	--deliveries
CREATE TABLE deliveries (
	delivery_id UUID PRIMARY KEY DEFAULT uuidv7(),
	order_id UUID NOT NULL UNIQUE,
	status VARCHAR(30) NOT NULL DEFAULT 'pending_outreach'
	CHECK (status IN('pending_outreach', 'contacted', 'arranged', 'dispatched', 'delivered', 'failed_delivery')),
	handoff_method VARCHAR(30) NULL
	CHECK (handoff_method IS NULL OR handoff_method IN ('shop_pickup',
		'local_rider', 'parcel_courier', 'matatu_sac_courier')),
	courier_or_rider_details TEXT NULL,
	agreed_fee NUMERIC(12,2) NOT NULL DEFAULT 0
	CHECK (agreed_fee >= 0 AND agreed_fee = TRUNC(agreed_fee)),
	outreach_notes TEXT NULL,
	managed_by UUID NULL,
	dispatched_at TIMESTAMPTZ NULL,
	delivered_at TIMESTAMPTZ NULL
	CHECK (delivered_at IS NULL OR
		dispatched_at IS NULL OR delivered_at >= dispatched_at),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (managed_by) REFERENCES users(user_id) ON DELETE RESTRICT,
	FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
);
CREATE INDEX idx_deliveries_status_created
	ON deliveries (status, created_at DESC);
CREATE TRIGGER trg_deliveries_set_updated_at
	BEFORE UPDATE ON deliveries
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at();
ALTER TABLE deliveries OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE deliveries TO urban_drift_app;
GRANT SELECT ON TABLE deliveries TO urban_drift_readonly;

-- Domain 12: System Audit Logs and Notification Outbox
	--audit_logs
CREATE TABLE audit_logs (
	audit_id UUID PRIMARY KEY DEFAULT uuidv7(),
	actor_user_id UUID NULL,
	action VARCHAR(80) NOT NULL
	CHECK (LENGTH(TRIM(action)) > 0),
	entity_type VARCHAR(50) NOT NULL
	CHECK (LENGTH(TRIM(entity_type)) > 0),
	entity_id UUID NOT NULL,
	old_values JSONB NULL,
	new_values JSONB NULL,
	ip_address INET NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (actor_user_id) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE INDEX idx_audit_logs_entity
	ON audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_logs_actor_created
	ON audit_logs(actor_user_id, created_at DESC);
ALTER TABLE audit_logs OWNER TO urban_drift_owner;
GRANT SELECT, INSERT ON TABLE audit_logs TO urban_drift_app;
GRANT SELECT ON TABLE audit_logs TO urban_drift_readonly;

	--notifications
CREATE TABLE notifications (
	notification_id UUID PRIMARY KEY DEFAULT uuidv7(),
	user_id UUID NULL,
	channel VARCHAR(20) NOT NULL
	CHECK (channel IN ('email', 'sms')),
	recipient VARCHAR(255) NOT NULL
	CHECK (LENGTH(TRIM(recipient)) > 0),
	template_key VARCHAR(80) NOT NULL,
	subject VARCHAR(200) NULL,
	payload JSONB NOT NULL DEFAULT '{}'::jsonb,
	status VARCHAR(20) NOT NULL DEFAULT 'pending'
	CHECK (status IN ('pending', 'sent', 'failed')),
	attempt_count INTEGER NOT NULL DEFAULT 0
	CHECK (attempt_count >= 0),
	provider_message_id VARCHAR(150) NULL,
	error_message TEXT NULL,
	sent_at TIMESTAMPTZ NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE RESTRICT
);
CREATE INDEX idx_notifications_status_created
	ON notifications(status, created_at ASC)
	WHERE status = 'pending';
CREATE TRIGGER trg_notifications_set_updated_at
	BEFORE UPDATE ON notifications
	FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*)
	EXECUTE FUNCTION set_updated_at ();
ALTER TABLE notifications OWNER TO urban_drift_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE notifications TO urban_drift_app;
GRANT SELECT ON TABLE notifications TO urban_drift_readonly;

--1: Seed granular RBAC permissions
INSERT INTO permissions (code, resource, action, description)
VALUES
	-- Catalogue & Inventory
	('products:read', 'products', 'read', 'View products and variants'),
	('products:write', 'products', 'write', 'Create and edit products and variants'),
	('inventory:read', 'inventory', 'read', 'View stock levels and batches'),
	('inventory:receive', 'inventory', 'receive', 'Record new inventory restock batches'),
	('inventory:adjust', 'inventory', 'adjust', 'Log manual stock adjustments or damage'),
	-- Orders, Payments & Delivery
	('orders:read', 'orders', 'read', 'View customer and in-store orders'),
	('orders:create_in_store', 'orders', 'create_in_store', 'Ring up walk-in POS orders'),
	('orders:update_status', 'orders', 'update_status', 'Advance order lifecycle statuses'),
	('payments:record_manual', 'payments', 'record_manual', 'Record cash or manual till payments'),
	('deliveries:manage', 'deliveries', 'manage', 'Update delivery outreach and handoff status'),
	-- Returns & Refunds
	('returns:manage', 'returns', 'manage', 'Review and approve/reject return requests'),
	('refunds:process', 'refunds', 'process', 'Authorize and record customer refunds'),
	-- Promotions & Expenses (Owner-restricted)
	('promotions:manage', 'promotions', 'manage', 'Create, edit, and toggle promo codes'),
	('expenses:read', 'expenses', 'read', 'View business expense records'),
	('expenses:create', 'expenses', 'create', 'Record new business expenses'),
	('expenses:void', 'expenses', 'void', 'Void erroneous business expenses'),
	-- Reporting & IAM
	('reports:financial', 'reports', 'financial', 'View revenue, COGS, and net profit reports'),
	('iam:manage', 'iam', 'manage', 'Assign or revoke staff roles and permissions');

-- 2: Grant ALL permissions to the 'owner' role
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'owner';

-- 3: Grant operational day-to-day permissions to 'staff' (excluding expenses, refunds, promos, reports, IAM)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'staff'
	AND p.code IN (
		'products:read',
		'inventory:read',
		'inventory:receive',
		'orders:read',
		'orders:create_in_store',
		'orders:update_status',
		'payments:record_manual',
		'deliveries:manage'
	);
-- 4: Seed starter Kenayn retail expense categories
INSERT INTO expense_categories (name, description)
VALUES
	('Shop Rent & Service Charge', 'Physical storefront lease and premises fees'),
	('Packaging & Branding', 'Carrier bags, tags, stickers, and parcel wrapping'),
	('Delivery & Rider Dispatch', 'Local rider fees and upcountry courier parcels paid by Urban Drift'),
	('Marketing & Social Ads', 'Instagram/TikTok sponsored posts and content shoots'),
	('Utilities & Internet', 'Electricity, shop WI-FI, and airtime/SMS bundles'),
	('Software & Hosting', 'Domain renewal, cloud server, and database hosting');


-----
WITH new_owner AS (
	INSERT INTO users (
		email,
		phone_number,
		password_hash,
		full_name,
		status,
		is_email_verified
	)
	VALUES (
		'mutindamoses886@gmail.com',
		'+254768139800',
		'TEMP_PLACEHOLDER_HASH_REPLACE_IN_FASTAPI',
		'Urban Drift Owner',
		'active',
		TRUE
	)
	RETURNING user_id
)
INSERT INTO user_roles (user_id, role_id)
SELECT no.user_id, r.role_id
FROM new_owner no
CROSS JOIN roles r
WHERE r.name = 'owner';

-- Verify owner user and active role assignment
SELECT u.user_id, u.email, u.full_name, r.name AS role_name
FROM users u
JOIN user_roles ur ON ur.user_id = u.user_id AND ur.revoked_at IS NULL
JOIN roles r ON r.role_id = ur.role_id;


-- V_variant_stock_levels
CREATE OR REPLACE VIEW v_variant_stock_levels AS
SELECT
	p.product_id,
	p.name AS product_name,
	p.status AS product_status,
	pv.variant_id,
	pv.sku,
	pv.variant_name,
	COALESCE(pv.price_override, p.base_price) AS effective_retail_price,
	pv.is_active AS variant_is_active,
	COALESCE(SUM(ib.remaining_quantity), 0)::INTEGER AS available_stock,
	COUNT(ib.batch_id) FILTER (WHERE ib.remaining_quantity > 0)::INTEGER AS active_batch_count
FROM product_variants pv
JOIN products p ON p.product_id = pv.product_id
LEFT JOIN inventory_batches ib ON ib.variant_id = pv.variant_id
WHERE p.deleted_at IS NULL
	AND pv.deleted_at IS NULL
GROUP BY
	p.product_id,
	p.name,
	p.status,
	pv.variant_id,
	pv.sku,
	pv.variant_name,
	pv.price_override,
	p.base_price,
	pv.is_active;

ALTER VIEW v_variant_stock_levels OWNER TO urban_drift_owner;
GRANT SELECT ON v_variant_stock_levels TO urban_drift_app;
GRANT SELECT ON v_variant_stock_levels TO urban_drift_readonly;

--v_monthly_pnl
CREATE OR REPLACE VIEW v_monthly_pnl AS
WITH all_months AS (
	SELECT DATE_TRUNC('month', placed_at)::DATE AS month_start FROM orders
	UNION
	SELECT DATE_TRUNC('month', refunded_at)::DATE FROM refunds
	UNION
	SELECT DATE_TRUNC('month', created_at)::DATE FROM inventory_movements
	UNION
	SELECT DATE_TRUNC('month', incurred_date)::DATE FROM expenses
),
monthly_revenue AS (
	SELECT
		DATE_TRUNC('month', placed_at)::DATE AS month_start,
		COUNT(*)::INTEGER AS order_count,
		COALESCE(SUM(total_amount), 0)::NUMERIC(12,2) AS gross_revenue
	FROM orders
	WHERE status IN ('paid', 'processing', 'ready_for_pickup', 'out_for_delivery', 'completed')
	GROUP BY 1
),
monthly_refunds AS (
	SELECT
		DATE_TRUNC('month', refunded_at)::DATE AS month_start,
		COALESCE(SUM(amount), 0)::NUMERIC(12, 2) AS total_refunds
	FROM refunds
	GROUP BY 1
),
monthly_cogs AS (
	SELECT
		DATE_TRUNC('month', created_at)::DATE AS month_start,
		COALESCE(SUM(
			CASE
				WHEN movement_type = 'sale_out' THEN (-quantity_delta) * unit_cost_snapshot
				WHEN movement_type = 'return_in' THEN -(quantity_delta * unit_cost_snapshot)
				ELSE 0
			END
		), 0)::NUMERIC(12, 2) AS net_cogs
	FROM inventory_movements
	GROUP BY 1
),
monthly_expenses AS (
	SELECT
		DATE_TRUNC('month', incurred_date)::DATE AS month_start,
		COALESCE(SUM(amount), 0)::NUMERIC(12, 2) AS operating_expenses
	FROM expenses
	WHERE status = 'recorded'
	GROUP BY 1
)
SELECT
	m.month_start,
	COALESCE(r.order_count, 0) AS order_count,
	COALESCE(r.gross_revenue, 0)::NUMERIC(12, 2) AS gross_revenue,
	COALESCE(rf.total_refunds, 0)::NUMERIC(12, 2) AS total_refunds,
	(COALESCE(r.gross_revenue, 0) - COALESCE(rf.total_refunds, 0))::NUMERIC(12, 2) AS net_revenue,
	COALESCE(c.net_cogs, 0)::NUMERIC(12, 2) AS net_cogs,
	(
		COALESCE(r.gross_revenue, 0)
		- COALESCE(rf.total_refunds, 0)
		- COALESCE(c.net_cogs, 0)
	)::NUMERIC(12, 2) AS gross_profit,
	COALESCE(e.operating_expenses, 0)::NUMERIC(12, 2) AS operating_expenses,
	(
		COALESCE(r.gross_revenue, 0)
		- COALESCE(rf.total_refunds, 0)
		- COALESCE(c.net_cogs, 0)
		- COALESCE(e.operating_expenses, 0)
	)::NUMERIC(12, 2) AS net_profit
FROM all_months m
LEFT JOIN monthly_revenue r ON r.month_start = m.month_start
LEFT JOIN monthly_refunds rf ON rf.month_start = m.month_start
LEFT JOIN monthly_cogs c ON c.month_start = m.month_start
LEFT JOIN monthly_expenses e ON e.month_start = m.month_start
ORDER BY m.month_start DESC;

ALTER VIEW v_monthly_pnl OWNER TO urban_drift_owner;
GRANT SELECT ON v_monthly_pnl TO urban_drift_app;
GRANT SELECT ON v_monthly_pnl TO urban_drift_readonly;

UPDATE users
SET password_hash = '$argon2id$v=19$m=65536,t=3,p=4$vRFmLE/WGabSTmEf+87cMQ$knMbwOGx6oAlzmGR2NgQ5qkhSemjb/m76Khbiaq7go8'
WHERE email = 'mutindamoses886@gmail.com';
--

SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
	AND table_name IN ('returns', 'return_items', 'refunds', 'expenses')
ORDER BY table_name, ordinal_position;

---
GRANT SELECT, INSERT, UPDATE ON TABLE
	categories,
	products,
	product_variants,
	inventory_batches
TO urban_drift_app;

--
GRANT SELECT, INSERT, UPDATE ON TABLE
	orders,
	order_items,
	payments,
	deliveries
TO urban_drift_app;
--
-- 1. Columns for return_requests, expense_categories, and v_monthly_pnl
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('return_requests', 'expense_categories', 'v_monthly_pnl')
ORDER BY table_name, ordinal_position;

-- 2. Grant runtime privileges to urban_drift_app
GRANT SELECT, INSERT, UPDATE ON TABLE
    return_requests,
    return_items,
    refunds,
    expense_categories,
    expenses
TO urban_drift_app;

GRANT SELECT ON TABLE v_monthly_pnl TO urban_drift_app;

INSERT INTO role_permissions (role_id, permission_id)
SELECT ur.role_id, p.permis

WITH owner_user AS (
    SELECT user_id FROM users LIMIT 1
),
target_cat AS (
    INSERT INTO categories (name, slug, is_active)
    VALUES ('Apparel', 'apparel', TRUE)
    ON CONFLICT (slug) DO UPDATE SET is_active = TRUE
    RETURNING category_id
),
new_prod AS (
    INSERT INTO products (category_id, name, slug, description, base_price, status, created_by)
    SELECT tc.category_id, 'Urban Drift Essential Tee', 'urban-drift-essential-tee', 'Heavyweight cotton tee', 1500, 'active', ou.user_id
    FROM target_cat tc
    CROSS JOIN owner_user ou
    ON CONFLICT (slug) DO UPDATE SET status = 'active'
    RETURNING product_id
),
new_var AS (
    INSERT INTO product_variants (product_id, sku, variant_name, is_active)
    SELECT product_id, 'UD-TEE-BLK-L', 'Black / L', TRUE
    FROM new_prod
    ON CONFLICT (sku) DO UPDATE SET is_active = TRUE
    RETURNING variant_id
)
INSERT INTO inventory_batches (
    variant_id, batch_code, unit_cost, initial_quantity, remaining_quantity, received_by
)
SELECT
    nv.variant_id,
    'BATCH-QA-001',
    700,
    20,
    20,
    ou.user_id
FROM new_var nv
CROSS JOIN owner_user ou
ON CONFLICT DO NOTHING;

WITH target_perms AS (
    INSERT INTO permissions (code, resource, action, description)
    VALUES
        ('expenses:read', 'expenses', 'read', 'View operating expenses'),
        ('expenses:create', 'expenses', 'create', 'Record new operating expenses'),
        ('expenses:update', 'expenses', 'update', 'Update operating expenses'),
        ('expenses:void', 'expenses', 'void', 'Void operating expenses'),
        ('expenses:delete', 'expenses', 'delete', 'Delete or void operating expenses'),
        ('expenses:manage', 'expenses', 'manage', 'Manage operating expenses'),
        ('reports:financial', 'reports', 'financial', 'View financial and P&L reports')
    ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code
    RETURNING permission_id
)
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT ur.role_id, p.permission_id
FROM user_roles ur
CROSS JOIN target_perms p
WHERE ur.user_id = '01a23a47-92cb-797a-9a7e-39996c369414'
  AND ur.revoked_at IS NULL
ON CONFLICT DO NOTHING;

WITH target_perms AS (
    INSERT INTO permissions (code, resource, action, description)
    VALUES
        ('expense:void', 'expense', 'void', 'Void operating expenses'),
        ('report:financial', 'report', 'financial', 'View financial and P&L reports')
    ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code
    RETURNING permission_id
)
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT ur.role_id, p.permission_id
FROM user_roles ur
CROSS JOIN target_perms p
WHERE ur.user_id = '01a23a47-92cb-797a-9a7e-39996c369414'
  AND ur.revoked_at IS NULL
ON CONFLICT DO NOTHING;

BEGIN;
	---
SELECT order_id, COUNT(*)
FROM public.return_requests
WHERE status IN ('requested', 'approved', 'rejected', 'completed')
GROUP BY order_id
HAVING COUNT(*) > 1;
	---
ALTER TABLE public.return_requests
DROP CONSTRAINT IF EXISTS return_requests_status_check;

ALTER TABLE public.return_requests
ADD CONSTRAINT return_requests_stack_check
CHECK (
	(status)::text = ANY (
		(ARRAY[
			'requested'::character varying,
			'approved'::character varying,
			'rejected'::character varying,
			'completed'::character varying,
			'cancelled'::character varying
		])::text[]
	)
);

	---
ALTER TABLE public.return_requests
DROP CONSTRAINT IF EXISTS uq_return_requests_order_id;

	---
CREATE UNIQUE INDEX IF NOT EXISTS uq_return_requests_active_or_decided_order
ON public.return_requests (order_id)
WHERE status IN ('requested', 'approved', 'rejected', 'completed');

COMMIT;

ALTER TABLE login_history
DROP CONSTRAINT IF EXISTS login_history_outcome_check;

ALTER TABLE login_history
ADD CONSTRAINT login_history_outcome_check
CHECK (outcome IN ('success', 'failure', 'failed', 'blocked', 'locked'));

CREATE TABLE IF NOT EXISTS password_reset_codes (
	reset_id UUID PRIMARY KEY DEFAULT uuidv7(),
	user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
	code_hash VARCHAR(64) NOT NULL,
	expires_at TIMESTAMPTZ NOT NULL,
	used_at TIMESTAMPTZ NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_codes_user_expires
	ON password_reset_codes (user_id, expires_at DESC);