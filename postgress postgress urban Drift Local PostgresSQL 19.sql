-- 1. Database ownership role
CREATE ROLE urban_drift_owner
	NOLOGIN;

-- 2. Application Runtime Role
CREATE ROLE urban_drift_app
	WITH LOGIN
	NOSUPERUSER
	NOCREATEDB
	NOCREATEROLE
	NOREPLICATION
	PASSWORD 'password';

ALTER ROLE urban_drift_app
	WITH PASSWORD 'UrbandriftStore';

-- 3. Database Migration Role
CREATE ROLE urban_drift_migrator
	WITH LOGIN
	NOSUPERUSER
	NOCREATEDB
	NOCREATEROLE
	NOREPLICATION
	IN ROLE urban_drift_owner
	PASSWORD 'UrbanmitigatoR';
	
-- 4. Read-only Reporting Role
CREATE ROLE urban_drift_readonly
	WITH LOGIN
	NOSUPERUSER
	NOCREATEDB
	NOCREATEROLE
	NOREPLICATION
	PASSWORD 'UrbanReadOnly';

-- 5. Verify Cluster Roles
SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolcreatedb
FROM pg_roles
WHERE rolname LIKE 'urban_drift_%'
ORDER BY rolname;

-- 6. CREATE Urban Drift Database
CREATE DATABASE urban_drift
	WITH
	OWNER = urban_drift_owner
	ENCODING = 'UTF8'
	TEMPLATE = template0;

-- Revoke default public access
REVOKE ALL ON DATABASE urban_drift FROM PUBLIC;

-- Explicitly allow designated roles to connect
GRANT CONNECT ON DATABASE urban_drift TO urban_drift_owner, urban_drift_app, urban_drift_migrator, urban_drift_readonly;