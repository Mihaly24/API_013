const express = require('express');
const crypto = require('crypto');
const path = require('path');
const mysql = require('mysql2/promise');

const app = express();

// MySQL Connection Configuration
const dbConfig = {
    host: 'localhost',
    port: 3308,
    user: 'root',
    password: 'Invaders_24',
    database: 'apikey'
};

// Create MySQL connection pool
const pool = mysql.createPool(dbConfig);

// Test database connection
(async () => {
    try {
        const conn = await pool.getConnection();
        console.log('Successfully connected to MySQL database');
        
        // Test if table exists, create if it doesn't
        await conn.execute(`
            CREATE TABLE IF NOT EXISTS apikeys (
                id INT AUTO_INCREMENT PRIMARY KEY,
                api_key VARCHAR(255) NOT NULL UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_used_at TIMESTAMP NULL DEFAULT NULL
            )
        `);
        console.log('API keys table is ready');
        
        conn.release();
    } catch (err) {
        console.error('Database connection error:', err);
        process.exit(1);
    }
})();

// Middleware to parse JSON bodies
app.use(express.json());

// Simple request logger to help debugging
app.use((req, res, next) => {
    console.log(new Date().toISOString(), req.method, req.originalUrl);
    next();
});

// Serve static files from the public directory
app.use(express.static(path.join(__dirname, 'public')));

// Route to serve the API key generation script
app.get('/generate-key', (req, res) => {
    const script = `
        // Generate API Key and display it in the textarea
        document.getElementById('generateBtn').addEventListener('click', function() {
            fetch('/api/generate-key')
                .then(response => response.json())
                .then(data => {
                    document.getElementById('apiKeyDisplay').value = data.apiKey;
                })
                .catch(error => {
                    console.error('Error:', error);
                    alert('Error generating API key');
                });
        });
    `;
    res.set('Content-Type', 'application/javascript');
    res.send(script);
});

// API endpoint to generate a new API key
app.get('/api/generate-key', async (req, res) => {
    let conn;
    try {
        // Generate a random API key using crypto and add prefix
        const apiKey = 'RuzzPWS-' + crypto.randomBytes(24).toString('base64url');
        console.log('Generated API Key:', apiKey); // Debug log
        
        // Get connection from pool
        conn = await pool.getConnection();
        console.log('Got database connection'); // Debug log
        
        // Store the generated API key in MySQL
        const [result] = await conn.execute(
            'INSERT INTO apikeys (api_key, created_at) VALUES (?, NOW())',
            [apiKey]
        );
        
        console.log('MySQL insert result:', result); // Debug log
        
        // Send the generated key in the response
        return res.json({ 
            apiKey: apiKey,
            success: true
        });
    } catch (error) {
        console.error('Error generating API key:', error);
        return res.status(500).json({ 
            error: 'Failed to generate API key',
            details: error.message 
        });
    } finally {
        if (conn) conn.release(); // Release connection if it was acquired
    }
});

// API endpoint to validate an API key
app.post('/api/validate-key', async (req, res) => {
    const { apiKey } = req.body || {};
    if (!apiKey) {
        // return 400 for missing apiKey with a message in Indonesian
        return res.status(400).json({ valid: false, message: 'apiKey diperlukan.' });
    }

    try {
        // Get connection from pool
        const conn = await pool.getConnection();
        
        try {
            // Check if API key exists and update last_used_at in one transaction
            await conn.beginTransaction();
            
            // Check if API key exists in database
            const [rows] = await conn.execute(
                'SELECT id, api_key FROM apikeys WHERE api_key = ?',
                [apiKey]
            );
            
            const isValid = rows.length > 0;
            
            if (isValid) {
                // Update last_used_at timestamp
                await conn.execute(
                    'UPDATE apikeys SET last_used_at = NOW() WHERE api_key = ?',
                    [apiKey]
                );
                await conn.commit();
            }
            
            const message = isValid ? 'Token Anda valid.' : 'Token Anda tidak valid.';
            res.json({ valid: isValid, message });
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            // Always release the connection back to the pool
            conn.release();
        }
    } catch (error) {
        console.error('Error validating API key:', error);
        res.status(500).json({ valid: false, message: 'Gagal memvalidasi API key.' });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});

// 404 handler (will also log unmatched requests)
app.use((req, res) => {
    console.warn('No route matched for', req.method, req.originalUrl);
    res.status(404).send(`Cannot ${req.method} ${req.originalUrl}`);
});
