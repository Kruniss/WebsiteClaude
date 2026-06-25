// server.js
const express = require('express');
const sql = require('mssql');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();

// ── MIDDLEWARES ───────────────────────────────────────
app.use(cors({ origin: '*' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ── DB CONFIG ─────────────────────────────────────────
const dbConfig = {
  user:     process.env.DB_USER     || 'sa',
  password: process.env.DB_PASS     || '',
  server:   process.env.DB_HOST     || 'localhost',
  database: process.env.DB_NAME     || 'shopapp',
  port:     parseInt(process.env.DB_PORT) || 1433,
  options: {
    encrypt:                process.env.DB_ENCRYPT === 'true', // true en Azure
    trustServerCertificate: true,  // acepta certificado self-signed (necesario con sa local)
    enableArithAbort:       true,
    cryptoCredentialsDetails: {
      minVersion: 'TLSv1'          // compatibilidad con SQL Server 2014–2017
    }
  },
  pool: {
    max: 10, min: 0, idleTimeoutMillis: 30000,
  },
};

let pool;
async function initDB() {
  try {
    pool = await sql.connect(dbConfig);
    console.log('✅ Conectado a SQL Server correctamente');
  } catch (err) {
    console.error('❌ Error al conectar con SQL Server:', err.message);
    process.exit(1);
  }
}

const JWT_SECRET = process.env.JWT_SECRET || 'shopapp_secret_key_2024';

// ── AUTH MIDDLEWARE ───────────────────────────────────
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer '))
    return res.status(401).json({ message: 'Token requerido' });
  try {
    req.user = jwt.verify(header.split(' ')[1], JWT_SECRET);
    next();
  } catch (err) {
    const msg = err.name === 'TokenExpiredError' ? 'Token expirado' : 'Token inválido';
    res.status(401).json({ message: msg });
  }
}

function adminMiddleware(req, res, next) {
  if (req.user.role !== 'admin')
    return res.status(403).json({ message: 'Acceso denegado: se requiere rol admin' });
  next();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// ══════════════════════════════════════════════════════
//  AUTH ROUTES
// ══════════════════════════════════════════════════════

// POST /api/auth/register
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ message: 'Todos los campos son obligatorios' });
  if (!validateEmail(email))
    return res.status(400).json({ message: 'Correo electrónico inválido' });
  if (password.length < 6)
    return res.status(400).json({ message: 'La contraseña debe tener al menos 6 caracteres' });

  try {
    const existing = await pool.request()
      .input('email', sql.NVarChar, email)
      .query('SELECT id FROM users WHERE email = @email');
    if (existing.recordset.length > 0)
      return res.status(409).json({ message: 'El correo ya está registrado' });

    const hash = await bcrypt.hash(password, 10);
    await pool.request()
      .input('name',     sql.NVarChar, name)
      .input('email',    sql.NVarChar, email)
      .input('password', sql.NVarChar, hash)
      .query('INSERT INTO users (name, email, password) VALUES (@name, @email, @password)');

    res.status(201).json({ message: 'Usuario creado exitosamente' });
  } catch (err) {
    console.error('register error:', err);
    res.status(500).json({ message: 'Error del servidor' });
  }
});

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ message: 'Correo y contraseña son obligatorios' });

  try {
    const result = await pool.request()
      .input('email', sql.NVarChar, email)
      .query('SELECT * FROM users WHERE email = @email');
    if (!result.recordset.length)
      return res.status(401).json({ message: 'Credenciales incorrectas' });

    const user = result.recordset[0];
    const valid = await bcrypt.compare(password, user.password);
    if (!valid)
      return res.status(401).json({ message: 'Credenciales incorrectas' });

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    console.error('login error:', err);
    res.status(500).json({ message: 'Error del servidor' });
  }
});

// GET /api/auth/me
app.get('/api/auth/me', authMiddleware, async (req, res) => {
  try {
    const result = await pool.request()
      .input('id', sql.Int, req.user.id)
      .query('SELECT id, name, email, role, created_at FROM users WHERE id = @id');
    if (!result.recordset.length)
      return res.status(404).json({ message: 'Usuario no encontrado' });
    res.json({ user: result.recordset[0] });
  } catch (err) {
    res.status(500).json({ message: 'Error del servidor' });
  }
});

// ══════════════════════════════════════════════════════
//  PRODUCTS ROUTES
// ══════════════════════════════════════════════════════

// GET /api/products
app.get('/api/products', authMiddleware, async (req, res) => {
  const { category, search } = req.query;
  try {
    const req2 = pool.request();
    let query = 'SELECT * FROM products WHERE active = 1';
    if (category) { query += ' AND category = @category'; req2.input('category', sql.NVarChar, category); }
    if (search)   { query += ' AND name LIKE @search';    req2.input('search',   sql.NVarChar, `%${search}%`); }
    query += ' ORDER BY created_at DESC';
    const result = await req2.query(query);
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ message: 'Error al obtener productos' });
  }
});

// GET /api/products/:id
app.get('/api/products/:id', authMiddleware, async (req, res) => {
  try {
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .query('SELECT * FROM products WHERE id = @id AND active = 1');
    if (!result.recordset.length)
      return res.status(404).json({ message: 'Producto no encontrado' });
    res.json(result.recordset[0]);
  } catch (err) {
    res.status(500).json({ message: 'Error al obtener producto' });
  }
});

// POST /api/products — solo admin
app.post('/api/products', authMiddleware, adminMiddleware, async (req, res) => {
  const { name, description, price, stock, category, emoji } = req.body;
  if (!name || !price) return res.status(400).json({ message: 'Nombre y precio son obligatorios' });
  try {
    const result = await pool.request()
      .input('name',        sql.NVarChar,    name)
      .input('description', sql.NVarChar,    description || '')
      .input('price',       sql.Decimal(10,2), price)
      .input('stock',       sql.Int,          stock || 0)
      .input('category',    sql.NVarChar,    category || 'General')
      .input('emoji',       sql.NVarChar,    emoji || '📦')
      .query(`INSERT INTO products (name, description, price, stock, category, emoji)
              OUTPUT INSERTED.id
              VALUES (@name, @description, @price, @stock, @category, @emoji)`);
    res.status(201).json({ message: 'Producto creado', id: result.recordset[0].id });
  } catch (err) {
    res.status(500).json({ message: 'Error al crear producto' });
  }
});

// PUT /api/products/:id — solo admin
app.put('/api/products/:id', authMiddleware, adminMiddleware, async (req, res) => {
  const { name, description, price, stock, category, emoji, active } = req.body;
  try {
    await pool.request()
      .input('id',          sql.Int,           req.params.id)
      .input('name',        sql.NVarChar,      name)
      .input('description', sql.NVarChar,      description)
      .input('price',       sql.Decimal(10,2), price)
      .input('stock',       sql.Int,           stock)
      .input('category',    sql.NVarChar,      category)
      .input('emoji',       sql.NVarChar,      emoji)
      .input('active',      sql.Bit,           active ?? 1)
      .query(`UPDATE products
              SET name=@name, description=@description, price=@price,
                  stock=@stock, category=@category, emoji=@emoji, active=@active
              WHERE id=@id`);
    res.json({ message: 'Producto actualizado' });
  } catch (err) {
    res.status(500).json({ message: 'Error al actualizar producto' });
  }
});

// DELETE /api/products/:id — soft delete, solo admin
app.delete('/api/products/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .query('UPDATE products SET active = 0 WHERE id = @id');
    res.json({ message: 'Producto desactivado' });
  } catch (err) {
    res.status(500).json({ message: 'Error al eliminar producto' });
  }
});

// ══════════════════════════════════════════════════════
//  ORDERS ROUTES
// ══════════════════════════════════════════════════════

// POST /api/orders
app.post('/api/orders', authMiddleware, async (req, res) => {
  const { items } = req.body;
  if (!items || !items.length)
    return res.status(400).json({ message: 'El carrito está vacío' });

  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin();

    // Verificar stock
    for (const item of items) {
      const r = await new sql.Request(transaction)
        .input('id', sql.Int, item.product_id)
        .query('SELECT stock, name FROM products WHERE id = @id AND active = 1');
      if (!r.recordset.length) throw new Error(`Producto #${item.product_id} no existe`);
      if (r.recordset[0].stock < item.quantity)
        throw new Error(`Stock insuficiente para "${r.recordset[0].name}" (disponible: ${r.recordset[0].stock})`);
    }

    const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);

    const orderResult = await new sql.Request(transaction)
      .input('user_id', sql.Int,           req.user.id)
      .input('total',   sql.Decimal(10,2), total)
      .query('INSERT INTO orders (user_id, total) OUTPUT INSERTED.id VALUES (@user_id, @total)');
    const orderId = orderResult.recordset[0].id;

    for (const item of items) {
      await new sql.Request(transaction)
        .input('order_id',   sql.Int,           orderId)
        .input('product_id', sql.Int,           item.product_id)
        .input('quantity',   sql.Int,           item.quantity)
        .input('price',      sql.Decimal(10,2), item.price)
        .query('INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (@order_id, @product_id, @quantity, @price)');

      await new sql.Request(transaction)
        .input('qty', sql.Int, item.quantity)
        .input('id',  sql.Int, item.product_id)
        .query('UPDATE products SET stock = stock - @qty WHERE id = @id');
    }

    await transaction.commit();
    res.status(201).json({ message: 'Pedido creado exitosamente', order_id: orderId, total });
  } catch (err) {
    await transaction.rollback();
    res.status(400).json({ message: err.message || 'Error al crear pedido' });
  }
});

// GET /api/orders — historial del usuario
app.get('/api/orders', authMiddleware, async (req, res) => {
  try {
    const result = await pool.request()
      .input('user_id', sql.Int, req.user.id)
      .query(`
        SELECT
          o.id, o.total, o.status, o.created_at,
          p.name AS product_name,
          oi.product_id, oi.quantity, oi.price AS item_price
        FROM orders o
        JOIN order_items oi ON o.id = oi.order_id
        JOIN products p     ON oi.product_id = p.id
        WHERE o.user_id = @user_id
        ORDER BY o.created_at DESC
      `);

    // Agrupar items por pedido
    const ordersMap = {};
    for (const row of result.recordset) {
      if (!ordersMap[row.id]) {
        ordersMap[row.id] = { id: row.id, total: row.total, status: row.status, created_at: row.created_at, items: [] };
      }
      ordersMap[row.id].items.push({ product_id: row.product_id, name: row.product_name, quantity: row.quantity, price: row.item_price });
    }
    res.json(Object.values(ordersMap));
  } catch (err) {
    res.status(500).json({ message: 'Error al obtener pedidos' });
  }
});

// GET /api/orders/:id
app.get('/api/orders/:id', authMiddleware, async (req, res) => {
  try {
    const result = await pool.request()
      .input('id',      sql.Int, req.params.id)
      .input('user_id', sql.Int, req.user.id)
      .query(`
        SELECT o.id, o.total, o.status, o.created_at,
          p.name AS product_name,
          oi.product_id, oi.quantity, oi.price AS item_price
        FROM orders o
        JOIN order_items oi ON o.id = oi.order_id
        JOIN products p     ON oi.product_id = p.id
        WHERE o.id = @id AND o.user_id = @user_id
      `);
    if (!result.recordset.length)
      return res.status(404).json({ message: 'Pedido no encontrado' });

    const o = result.recordset[0];
    res.json({
      id: o.id, total: o.total, status: o.status, created_at: o.created_at,
      items: result.recordset.map(r => ({ product_id: r.product_id, name: r.product_name, quantity: r.quantity, price: r.item_price }))
    });
  } catch (err) {
    res.status(500).json({ message: 'Error al obtener pedido' });
  }
});

// PATCH /api/orders/:id/status — solo admin
app.patch('/api/orders/:id/status', authMiddleware, adminMiddleware, async (req, res) => {
  const allowed = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];
  const { status } = req.body;
  if (!allowed.includes(status))
    return res.status(400).json({ message: 'Estado inválido' });
  try {
    await pool.request()
      .input('status', sql.NVarChar, status)
      .input('id',     sql.Int,      req.params.id)
      .query('UPDATE orders SET status = @status WHERE id = @id');
    res.json({ message: 'Estado actualizado' });
  } catch (err) {
    res.status(500).json({ message: 'Error al actualizar estado' });
  }
});

// ── HEALTH CHECK ──────────────────────────────────────
app.get('/api/health', (req, res) => res.json({ status: 'ok', timestamp: new Date() }));

// ── 404 y ERROR HANDLER ───────────────────────────────
app.use('/api/*', (req, res) => res.status(404).json({ message: 'Ruta no encontrada' }));
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Error interno del servidor' });
});

// ── START ─────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
(async () => {
  await initDB();
  app.listen(PORT, () => {
    console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
    console.log(`📦 API disponible en http://localhost:${PORT}/api`);
  });
})();
