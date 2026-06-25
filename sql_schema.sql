-- schema.sql — SQL Server (T-SQL)
-- Ejecuta este script en SQL Server Management Studio o sqlcmd

-- Crear base de datos si no existe
IF NOT EXISTS (SELECT name FROM sys.databases WHERE name = 'shopapp')
  CREATE DATABASE shopapp;
GO

USE shopapp;
GO

-- ── USUARIOS ─────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='users' AND xtype='U')
CREATE TABLE users (
  id         INT IDENTITY(1,1) PRIMARY KEY,
  name       NVARCHAR(100)  NOT NULL,
  email      NVARCHAR(150)  NOT NULL UNIQUE,
  password   NVARCHAR(255)  NOT NULL,
  role       NVARCHAR(20)   NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at DATETIME2      DEFAULT GETDATE()
);
GO

-- ── PRODUCTOS ─────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='products' AND xtype='U')
CREATE TABLE products (
  id          INT IDENTITY(1,1) PRIMARY KEY,
  name        NVARCHAR(150)    NOT NULL,
  description NVARCHAR(MAX),
  price       DECIMAL(10,2)    NOT NULL,
  stock       INT              DEFAULT 0,
  category    NVARCHAR(80),
  emoji       NVARCHAR(10)     DEFAULT '📦',
  active      BIT              DEFAULT 1,
  created_at  DATETIME2        DEFAULT GETDATE()
);
GO

-- ── PEDIDOS ───────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='orders' AND xtype='U')
CREATE TABLE orders (
  id         INT IDENTITY(1,1) PRIMARY KEY,
  user_id    INT           NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  total      DECIMAL(10,2) NOT NULL,
  status     NVARCHAR(20)  NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending','paid','shipped','delivered','cancelled')),
  created_at DATETIME2     DEFAULT GETDATE()
);
GO

-- ── ITEMS DEL PEDIDO ──────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='order_items' AND xtype='U')
CREATE TABLE order_items (
  id         INT IDENTITY(1,1) PRIMARY KEY,
  order_id   INT           NOT NULL REFERENCES orders(id)   ON DELETE CASCADE,
  product_id INT           NOT NULL REFERENCES products(id),
  quantity   INT           NOT NULL,
  price      DECIMAL(10,2) NOT NULL
);
GO

-- ── DATOS DE EJEMPLO ──────────────────────────────────
IF NOT EXISTS (SELECT TOP 1 1 FROM products)
BEGIN
  INSERT INTO products (name, description, price, stock, category, emoji) VALUES
    (N'Auriculares Bluetooth', N'Sonido premium con cancelación de ruido activa.',    49990, 50,  N'Electrónica', N'🎧'),
    (N'Smartwatch Pro',        N'Monitoreo de salud, GPS y pantalla AMOLED.',         89990, 30,  N'Electrónica', N'⌚'),
    (N'Mochila Urbana',        N'Resistente al agua, compartimento para laptop 15".', 29990, 80,  N'Accesorios',  N'🎒'),
    (N'Zapatillas Running',    N'Amortiguación extra para mayor rendimiento.',         59990, 45,  N'Deportes',    N'👟'),
    (N'Lámpara LED Escritorio',N'3 niveles de brillo, cuello flexible 360°.',          19990, 60,  N'Hogar',       N'💡'),
    (N'Teclado Mecánico',      N'Switches red, retroiluminación RGB configurable.',    79990, 25,  N'Electrónica', N'⌨️'),
    (N'Botella Térmica',       N'Mantiene temperatura 24h, acero inoxidable.',         14990, 100, N'Hogar',       N'🍶'),
    (N'Cargador Inalámbrico',  N'Carga rápida 15W, compatible con Qi.',               24990, 70,  N'Electrónica', N'🔋');
END
GO
