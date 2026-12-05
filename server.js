import express from 'express';
import mysql from 'mysql2/promise';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Configuración de conexión MySQL compatible con Railway y entorno local
function getDbConfig() {
  const rawUrl =
    process.env.DATABASE_URL ||
    process.env.MYSQL_URL ||
    process.env.DATABASE_PUBLIC_URL ||
    process.env.MYSQL_PUBLIC_URL;

  if (rawUrl && typeof rawUrl === 'string' && rawUrl.startsWith('mysql')) {
    return rawUrl;
  }

  return {
    host: process.env.MYSQLHOST || process.env.DB_HOST || 'localhost',
    user: process.env.MYSQLUSER || process.env.DB_USER || 'root',
    password: process.env.MYSQLPASSWORD || process.env.DB_PASSWORD || '',
    database: process.env.MYSQLDATABASE || process.env.DB_NAME || 'railway',
    port: Number(process.env.MYSQLPORT || process.env.DB_PORT || 3306),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: 'utf8mb4',
  };
}

const dbConfig = getDbConfig();
console.log('🔍 Configuración de base de datos:', typeof dbConfig === 'string' ? 'URI Detectada' : dbConfig.host);

let pool = null;
try {
  pool = typeof dbConfig === 'string' ? mysql.createPool(dbConfig) : mysql.createPool(dbConfig);
  console.log('✅ Pool de conexiones MySQL inicializado');
} catch (e) {
  console.error('❌ Error configurando pool MySQL:', e.message);
}

// Inicialización automática de tablas en MySQL
async function initDatabase() {
  if (!pool) {
    console.warn('⚠️ No hay pool de base de datos disponible.');
    return;
  }
  try {
    const conn = await pool.getConnection();
    console.log('🚀 Conectado con éxito a MySQL. Creando tablas si no existen...');

    // 1. Zonas y Rutas
    await conn.query(`
      CREATE TABLE IF NOT EXISTS zonas_rutas (
        id VARCHAR(50) NOT NULL PRIMARY KEY,
        codigo VARCHAR(30) NOT NULL,
        nombre_hoja_excel VARCHAR(120) NOT NULL,
        nombre_consolidado VARCHAR(120) NOT NULL,
        vendedor_titular VARCHAR(120) NOT NULL,
        tipo_canal ENUM('RUTA_VENDEDOR', 'CLIENTE_ESPECIAL_Z14', 'PUNTO_DE_VENTA') NOT NULL DEFAULT 'RUTA_VENDEDOR',
        ventas_mes_cop DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
        activa TINYINT(1) NOT NULL DEFAULT 1,
        creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Usuarios
    await conn.query(`
      CREATE TABLE IF NOT EXISTS usuarios (
        id VARCHAR(50) NOT NULL PRIMARY KEY,
        nombre_completo VARCHAR(120) NOT NULL,
        email VARCHAR(150) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        rol ENUM('ADMIN', 'CALIDAD', 'RECEPCION', 'VENDEDOR', 'PDV') NOT NULL DEFAULT 'VENDEDOR',
        etiqueta_rol VARCHAR(100) NOT NULL,
        zona_asignada_id VARCHAR(50) DEFAULT NULL,
        iniciales_avatar VARCHAR(5) NOT NULL DEFAULT 'US',
        estado ENUM('ACTIVO', 'PENDIENTE_APROBACION') NOT NULL DEFAULT 'ACTIVO',
        creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Catálogo de Productos
    await conn.query(`
      CREATE TABLE IF NOT EXISTS catalogo_productos (
        id VARCHAR(50) NOT NULL PRIMARY KEY,
        sku VARCHAR(40) NOT NULL,
        nombre VARCHAR(160) NOT NULL,
        categoria VARCHAR(80) NOT NULL,
        precio_2024_cop DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        precio_hasta_15_cop DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        activo TINYINT(1) NOT NULL DEFAULT 1,
        creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Devoluciones Detalle
    await conn.query(`
      CREATE TABLE IF NOT EXISTS devoluciones_detalle (
        id VARCHAR(80) NOT NULL PRIMARY KEY,
        fecha_recepcion DATE NOT NULL,
        zona_id VARCHAR(50) NOT NULL,
        zona_nombre VARCHAR(120) NOT NULL,
        cliente_nombre VARCHAR(160) NOT NULL,
        producto_id VARCHAR(50) NOT NULL,
        producto_nombre VARCHAR(160) NOT NULL,
        cantidad_a_recibir INT NOT NULL DEFAULT 1,
        numero_lote VARCHAR(40) NOT NULL,
        fecha_vencimiento DATE NOT NULL,
        causa_a_cobrar INT NOT NULL DEFAULT 0,
        causa_x_fecha INT NOT NULL DEFAULT 0,
        causa_vacio INT NOT NULL DEFAULT 0,
        causa_prox_vencer INT NOT NULL DEFAULT 0,
        causa_vencido INT NOT NULL DEFAULT 0,
        causa_abomba INT NOT NULL DEFAULT 0,
        causa_lechozo INT NOT NULL DEFAULT 0,
        costo_unitario_cop DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        valor_comercial_cop DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
        valor_calidad_cop DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
        valor_total_cop DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
        tipo_movimiento VARCHAR(40) NOT NULL DEFAULT 'AVERIA_DEVOLUCION',
        estado_cuadre VARCHAR(40) NOT NULL DEFAULT 'CUADRADO',
        referencia_factura VARCHAR(60) DEFAULT NULL,
        observaciones TEXT DEFAULT NULL,
        foto_evidencia_url LONGTEXT DEFAULT NULL,
        diagnostico_tecnico TEXT DEFAULT NULL,
        temperatura_recepcion_c DECIMAL(4, 1) DEFAULT 4.0,
        revisado_ingenieria TINYINT(1) NOT NULL DEFAULT 0,
        nota_ingeniera_produccion TEXT DEFAULT NULL,
        creado_por VARCHAR(120) NOT NULL,
        creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Asegurar que columnas existentes soporten IDs de Excel y fotos Base64 largas
    try {
      await conn.query('ALTER TABLE devoluciones_detalle MODIFY COLUMN id VARCHAR(80) NOT NULL;');
      await conn.query('ALTER TABLE devoluciones_detalle MODIFY COLUMN foto_evidencia_url LONGTEXT DEFAULT NULL;');
    } catch {}

    console.log('✅ Las 4 tablas están verificadas y listas en MySQL.');
    conn.release();
  } catch (err) {
    console.error('❌ Error en initDatabase():', err.message);
  }
}

// -------------------------------------------------------------
// API Endpoints (/api/mysql/*)
// -------------------------------------------------------------

// Diagnóstico en vivo de conexión MySQL
app.get('/api/mysql/debug', async (req, res) => {
  const envVars = {
    DATABASE_URL: process.env.DATABASE_URL ? 'DEFINIDA' : 'NO DEFINIDA',
    MYSQL_URL: process.env.MYSQL_URL ? 'DEFINIDA' : 'NO DEFINIDA',
    MYSQLHOST: process.env.MYSQLHOST || 'NO DEFINIDO',
    MYSQLPORT: process.env.MYSQLPORT || 'NO DEFINIDO',
    MYSQLUSER: process.env.MYSQLUSER || 'NO DEFINIDO',
    MYSQLDATABASE: process.env.MYSQLDATABASE || 'NO DEFINIDO',
  };

  if (!pool) {
    return res.status(500).json({ ok: false, error: 'Pool nulo', envVars });
  }

  try {
    const conn = await pool.getConnection();
    const [tables] = await conn.query('SHOW TABLES;');
    conn.release();
    res.json({ ok: true, status: 'CONECTADO_A_MYSQL', tables, envVars });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, envVars });
  }
});

// Health check para Railway
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    status: 'online',
    hasPool: Boolean(pool),
    timestamp: new Date().toISOString(),
  });
});

// 1. GET /api/mysql/state -> Listar devoluciones
app.get('/api/mysql/state', async (req, res) => {
  if (!pool) {
    return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  }
  try {
    const [rows] = await pool.query(`
      SELECT 
        id,
        DATE_FORMAT(fecha_recepcion, '%Y-%m-%d') AS date,
        zona_id AS zoneId,
        zona_nombre AS zoneName,
        cliente_nombre AS clientName,
        producto_id AS productId,
        producto_nombre AS productName,
        cantidad_a_recibir AS qtyToReceive,
        numero_lote AS lotNumber,
        DATE_FORMAT(fecha_vencimiento, '%Y-%m-%d') AS productExpiryDate,
        costo_unitario_cop AS unitCost,
        tipo_movimiento AS movementType,
        referencia_factura AS invoiceRef,
        IFNULL(observaciones, '') AS observations,
        creado_por AS createdBy,
        foto_evidencia_url AS evidencePhotoUrl,
        diagnostico_tecnico AS technicalDiagnosis,
        temperatura_recepcion_c AS storageTempC,
        causa_a_cobrar, causa_x_fecha, causa_vacio, causa_prox_vencer, causa_vencido, causa_abomba, causa_lechozo
      FROM devoluciones_detalle
      ORDER BY creado_en DESC, fecha_recepcion DESC;
    `);

    const returnItems = (rows || []).map((r) => ({
      id: r.id,
      date: r.date,
      zoneId: r.zoneId,
      zoneName: r.zoneName,
      clientName: r.clientName,
      productId: r.productId,
      productName: r.productName,
      qtyToReceive: Number(r.qtyToReceive) || 0,
      lotNumber: r.lotNumber,
      productExpiryDate: r.productExpiryDate,
      unitCost: Number(r.unitCost) || 0,
      movementType: r.movementType,
      invoiceRef: r.invoiceRef,
      observations: r.observations,
      createdBy: r.createdBy,
      evidencePhotoUrl: r.evidencePhotoUrl,
      technicalDiagnosis: r.technicalDiagnosis,
      storageTempC: Number(r.storageTempC) || 4.0,
      causes: {
        aCobrar: Number(r.causa_a_cobrar) || 0,
        xFecha: Number(r.causa_x_fecha) || 0,
        vacio: Number(r.causa_vacio) || 0,
        proxVencer: Number(r.causa_prox_vencer) || 0,
        vencido: Number(r.causa_vencido) || 0,
        abomba: Number(r.causa_abomba) || 0,
        lechozo: Number(r.causa_lechozo) || 0,
      },
    }));

    res.json({ ok: true, returnItems });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 2. POST /api/mysql/returns -> Registrar devolución
app.post('/api/mysql/returns', async (req, res) => {
  if (!pool) {
    return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  }
  try {
    const item = req.body;
    const c = item.causes || {};
    const unitCost = Number(item.unitCost) || 0;
    const commUnits =
      (Number(c.aCobrar) || 0) +
      (Number(c.proxVencer) || 0) +
      (Number(c.vencido) || 0);
    const qualUnits =
      (Number(c.vacio) || 0) +
      (Number(c.xFecha) || 0) +
      (Number(c.abomba) || 0) +
      (Number(c.lechozo) || 0);
    const totalUnits = commUnits + qualUnits;
    const status = Number(item.qtyToReceive) === totalUnits ? 'CUADRADO' : 'REVISAR';

    await pool.query(
      `REPLACE INTO devoluciones_detalle (
        id, fecha_recepcion, zona_id, zona_nombre, cliente_nombre,
        producto_id, producto_nombre, cantidad_a_recibir, numero_lote, fecha_vencimiento,
        causa_a_cobrar, causa_x_fecha, causa_vacio, causa_prox_vencer, causa_vencido, causa_abomba, causa_lechozo,
        costo_unitario_cop, valor_comercial_cop, valor_calidad_cop, valor_total_cop,
        tipo_movimiento, estado_cuadre, referencia_factura, observaciones,
        foto_evidencia_url, diagnostico_tecnico, temperatura_recepcion_c, creado_por
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.date,
        item.zoneId,
        item.zoneName,
        item.clientName,
        item.productId,
        item.productName,
        Number(item.qtyToReceive) || 1,
        item.lotNumber,
        item.productExpiryDate,
        Number(c.aCobrar) || 0,
        Number(c.xFecha) || 0,
        Number(c.vacio) || 0,
        Number(c.proxVencer) || 0,
        Number(c.vencido) || 0,
        Number(c.abomba) || 0,
        Number(c.lechozo) || 0,
        unitCost,
        commUnits * unitCost,
        qualUnits * unitCost,
        totalUnits * unitCost,
        item.movementType || 'AVERIA_DEVOLUCION',
        status,
        item.invoiceRef || null,
        item.observations || '',
        item.evidencePhotoUrl || '',
        item.technicalDiagnosis || '',
        Number(item.storageTempC) || 4.0,
        item.createdBy || 'Sistema',
      ]
    );

    res.json({ ok: true, id: item.id });
  } catch (err) {
    console.error('❌ Error en POST /api/mysql/returns:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 2B. POST /api/mysql/returns/bulk -> Sincronización masiva desde Excel HGI (.xlsx)
app.post('/api/mysql/returns/bulk', async (req, res) => {
  if (!pool) {
    return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  }
  try {
    const { items, sheetScopes = [], clearDemo = true, replaceAll = false } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ ok: false, error: 'No se recibieron filas válidas del Excel' });
    }

    const conn = await pool.getConnection();
    try {
      if (replaceAll) {
        await conn.query('DELETE FROM devoluciones_detalle');
      } else if (clearDemo) {
        // Solo elimina filas demo iniciales (ret-001..ret-020), nunca registros manuales con timestamp (ret-17...)
        await conn.query("DELETE FROM devoluciones_detalle WHERE id LIKE 'ret-%' AND CHAR_LENGTH(id) <= 8");
      }

      const chunkSize = 100;
      for (let i = 0; i < items.length; i += chunkSize) {
        const chunk = items.slice(i, i + chunkSize);
        const values = [];
        const placeholders = [];

        for (const item of chunk) {
          const c = item.causes || {};
          const unitCost = Number(item.unitCost) || 0;
          const commUnits =
            (Number(c.aCobrar) || 0) +
            (Number(c.proxVencer) || 0) +
            (Number(c.vencido) || 0);
          const qualUnits =
            (Number(c.vacio) || 0) +
            (Number(c.xFecha) || 0) +
            (Number(c.abomba) || 0) +
            (Number(c.lechozo) || 0);
          const totalUnits = commUnits + qualUnits;
          const status =
            Number(item.qtyToReceive) === totalUnits ? 'CUADRADO' : 'REVISAR';

          placeholders.push(
            '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          );
          values.push(
            item.id,
            item.date,
            item.zoneId,
            item.zoneName,
            item.clientName,
            item.productId,
            item.productName,
            Number(item.qtyToReceive) || 1,
            item.lotNumber || 'S/L',
            item.productExpiryDate || item.date,
            Number(c.aCobrar) || 0,
            Number(c.xFecha) || 0,
            Number(c.vacio) || 0,
            Number(c.proxVencer) || 0,
            Number(c.vencido) || 0,
            Number(c.abomba) || 0,
            Number(c.lechozo) || 0,
            unitCost,
            commUnits * unitCost,
            qualUnits * unitCost,
            totalUnits * unitCost,
            item.movementType || 'AVERIA_DEVOLUCION',
            status,
            item.invoiceRef || null,
            item.observations || '',
            item.evidencePhotoUrl || '',
            item.technicalDiagnosis || '',
            Number(item.storageTempC) || 4.0,
            item.createdBy || 'Excel HGI'
          );
        }

        const sql = `
          INSERT INTO devoluciones_detalle (
            id, fecha_recepcion, zona_id, zona_nombre, cliente_nombre,
            producto_id, producto_nombre, cantidad_a_recibir, numero_lote, fecha_vencimiento,
            causa_a_cobrar, causa_x_fecha, causa_vacio, causa_prox_vencer, causa_vencido, causa_abomba, causa_lechozo,
            costo_unitario_cop, valor_comercial_cop, valor_calidad_cop, valor_total_cop,
            tipo_movimiento, estado_cuadre, referencia_factura, observaciones,
            foto_evidencia_url, diagnostico_tecnico, temperatura_recepcion_c, creado_por
          ) VALUES ${placeholders.join(', ')}
          ON DUPLICATE KEY UPDATE
            fecha_recepcion = VALUES(fecha_recepcion),
            zona_id = VALUES(zona_id),
            zona_nombre = VALUES(zona_nombre),
            cliente_nombre = VALUES(cliente_nombre),
            producto_id = VALUES(producto_id),
            producto_nombre = VALUES(producto_nombre),
            cantidad_a_recibir = VALUES(cantidad_a_recibir),
            numero_lote = VALUES(numero_lote),
            fecha_vencimiento = VALUES(fecha_vencimiento),
            causa_a_cobrar = VALUES(causa_a_cobrar),
            causa_x_fecha = VALUES(causa_x_fecha),
            causa_vacio = VALUES(causa_vacio),
            causa_prox_vencer = VALUES(causa_prox_vencer),
            causa_vencido = VALUES(causa_vencido),
            causa_abomba = VALUES(causa_abomba),
            causa_lechozo = VALUES(causa_lechozo),
            costo_unitario_cop = VALUES(costo_unitario_cop),
            valor_comercial_cop = VALUES(valor_comercial_cop),
            valor_calidad_cop = VALUES(valor_calidad_cop),
            valor_total_cop = VALUES(valor_total_cop),
            tipo_movimiento = VALUES(tipo_movimiento),
            estado_cuadre = VALUES(estado_cuadre),
            referencia_factura = VALUES(referencia_factura),
            observaciones = VALUES(observaciones),
            diagnostico_tecnico = VALUES(diagnostico_tecnico)
        `;
        await conn.query(sql, values);
      }

      // Limpieza inteligente por (Zona, Rango de Fechas del Mes) en Modo Acumulado:
      // 1) Elimina filas obsoletas SOLO dentro del rango de fechas subido (minDate..maxDate) del mismo mes
      // 2) Migra/elimina filas antiguas sin mes en el ID (xl-Z08-r2) SOLO en ese rango de fechas para evitar duplicados
      // 3) NUNCA toca días fuera del rango subido (permite restaurar Nov 02-04 sin tocar Nov 05-30 ni Diciembre)
      if (!replaceAll) {
        const effectiveScopes =
          Array.isArray(sheetScopes) && sheetScopes.length > 0
            ? sheetScopes
            : (() => {
                const derived = new Map();
                for (const it of items) {
                  const m = String(it.id || '').match(/^xl-(.+)-(\d{6})-r\d+$/);
                  if (m) {
                    const zId = m[1];
                    const mk = m[2];
                    const ym = `${mk.slice(0, 4)}-${mk.slice(4, 6)}`;
                    const k = `${zId}::${mk}`;
                    const prev = derived.get(k) || {
                      zoneId: zId,
                      monthKey: mk,
                      yearMonth: ym,
                      minDate: it.date,
                      maxDate: it.date,
                    };
                    if (it.date && it.date < prev.minDate) prev.minDate = it.date;
                    if (it.date && it.date > prev.maxDate) prev.maxDate = it.date;
                    derived.set(k, prev);
                  }
                }
                return Array.from(derived.values());
              })();

        for (const scope of effectiveScopes) {
          const { zoneId, monthKey, yearMonth, minDate, maxDate } = scope || {};
          if (!zoneId || !monthKey || !yearMonth) continue;
          const prefixNew = `xl-${zoneId}-${monthKey}-r`;
          const prefixLegacy = `xl-${zoneId}-r`;
          const scopeItems = items.filter(
            (it) => it.zoneId === zoneId && String(it.id || '').startsWith(prefixNew)
          );
          if (scopeItems.length === 0) continue;

          const newIds = scopeItems.map((it) => it.id);
          const rangeMin =
            minDate ||
            scopeItems.reduce((acc, it) => (it.date < acc ? it.date : acc), scopeItems[0].date);
          const rangeMax =
            maxDate ||
            scopeItems.reduce((acc, it) => (it.date > acc ? it.date : acc), scopeItems[0].date);

          const notInPlaceholders = newIds.map(() => '?').join(', ');
          await conn.query(
            `DELETE FROM devoluciones_detalle
             WHERE zona_id = ?
               AND fecha_recepcion BETWEEN ? AND ?
               AND (id LIKE ? OR id LIKE ?)
               AND id NOT IN (${notInPlaceholders})`,
            [zoneId, rangeMin, rangeMax, `${prefixNew}%`, `${prefixLegacy}%`, ...newIds]
          );
        }
      }

      conn.release();
      res.json({ ok: true, totalSynced: items.length, count: items.length });
    } catch (innerErr) {
      conn.release();
      throw innerErr;
    }
  } catch (err) {
    console.error('❌ Error en POST /api/mysql/returns/bulk:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 3. PUT /api/mysql/returns/evidence -> Actualizar evidencia fotográfica
app.put('/api/mysql/returns/evidence', async (req, res) => {
  if (!pool) return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  try {
    const { rowId, photoUrl, technicalDiagnosis, storageTempC } = req.body;
    await pool.query(
      `UPDATE devoluciones_detalle
       SET foto_evidencia_url = ?, diagnostico_tecnico = ?, temperatura_recepcion_c = ?, revisado_ingenieria = 1
       WHERE id = ?`,
      [photoUrl || '', technicalDiagnosis || '', Number(storageTempC) || 4.0, rowId]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 4. PUT /api/mysql/returns/autofix -> Auto cuadrar fila
app.put('/api/mysql/returns/autofix', async (req, res) => {
  if (!pool) return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  try {
    const { rowId } = req.body;
    await pool.query(
      `UPDATE devoluciones_detalle
       SET causa_prox_vencer = GREATEST(0, cantidad_a_recibir - (causa_a_cobrar + causa_x_fecha + causa_vacio + causa_vencido + causa_abomba + causa_lechozo)),
           estado_cuadre = 'CUADRADO'
       WHERE id = ?`,
      [rowId]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 5. DELETE /api/mysql/returns -> Eliminar devolución
app.delete('/api/mysql/returns', async (req, res) => {
  if (!pool) return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  try {
    const { rowId } = req.body;
    await pool.query('DELETE FROM devoluciones_detalle WHERE id = ?', [rowId]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 6. PUT /api/mysql/zones/sales -> Actualizar ventas mes
app.put('/api/mysql/zones/sales', async (req, res) => {
  if (!pool) return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  try {
    const { zoneId, newSalesCOP } = req.body;
    await pool.query('UPDATE zonas_rutas SET ventas_mes_cop = ? WHERE id = ?', [
      Number(newSalesCOP) || 0,
      zoneId,
    ]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 7. PUT /api/mysql/products/price -> Actualizar precio catálogo
app.put('/api/mysql/products/price', async (req, res) => {
  if (!pool) return res.status(500).json({ ok: false, error: 'Sin conexión a base de datos' });
  try {
    const { productId, newPrice2024 } = req.body;
    await pool.query('UPDATE catalogo_productos SET precio_2024_cop = ? WHERE id = ?', [
      Number(newPrice2024) || 0,
      productId,
    ]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Servir frontend compilado en producción (dist)
const distPath = path.join(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.use((req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Iniciar servidor
app.listen(PORT, async () => {
  console.log(`🌐 Servidor de RetornaOS activo en puerto ${PORT}`);
  await initDatabase();
});
