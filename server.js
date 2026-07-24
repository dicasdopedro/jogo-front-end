const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// Servir arquivos estáticos
app.use(express.static(path.join(__dirname)));

// ============================================================
//  BANCO DE DADOS EM JSON (persistente, sem dependências)
// ============================================================
const DB_PATH = path.join(__dirname, 'jornada.json');

function loadDB() {
    try {
        if (fs.existsSync(DB_PATH)) {
            const data = fs.readFileSync(DB_PATH, 'utf8');
            return JSON.parse(data);
        }
    } catch(e) {
        console.error('Erro ao carregar banco:', e.message);
    }
    return { players: [], scores: [], nextPlayerId: 1, nextScoreId: 1 };
}

function saveDB(db) {
    try {
        fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
    } catch(e) {
        console.error('Erro ao salvar banco:', e.message);
    }
}

// ============================================================
//  ROTAS DA API
// ============================================================

// Registrar ou obter jogador
app.post('/api/players', (req, res) => {
    try {
        const { name } = req.body;
        if (!name || name.trim().length < 1 || name.trim().length > 30) {
            return res.status(400).json({ error: 'Nome inválido (1-30 caracteres)' });
        }

        const cleanName = name.trim();
        const db = loadDB();

        // Verificar se já existe
        const existing = db.players.find(p => p.name.toLowerCase() === cleanName.toLowerCase());
        if (existing) {
            return res.json({ id: existing.id, name: existing.name });
        }

        // Criar novo
        const player = { id: db.nextPlayerId++, name: cleanName, created_at: new Date().toISOString() };
        db.players.push(player);
        saveDB(db);

        res.json({ id: player.id, name: player.name });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// Buscar jogador por ID
app.get('/api/players/:id', (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const db = loadDB();
        const player = db.players.find(p => p.id === id);

        if (!player) {
            return res.status(404).json({ error: 'Jogador não encontrado' });
        }

        // Buscar melhores pontuações do jogador
        const scores = db.scores
            .filter(s => s.player_id === id)
            .sort((a, b) => b.score - a.score)
            .slice(0, 5);

        res.json({
            id: player.id,
            name: player.name,
            created_at: player.created_at,
            scores: scores.map(s => ({
                score: s.score,
                acertos: s.acertos,
                erros: s.erros,
                gems: s.gems,
                played_at: s.played_at
            }))
        });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// Salvar pontuação
app.post('/api/players/:id/score', (req, res) => {
    try {
        const playerId = parseInt(req.params.id);
        const { score, acertos, erros, gems } = req.body;

        const db = loadDB();

        // Verificar se jogador existe
        const player = db.players.find(p => p.id === playerId);
        if (!player) {
            return res.status(404).json({ error: 'Jogador não encontrado' });
        }

        const newScore = {
            id: db.nextScoreId++,
            player_id: playerId,
            score: score || 0,
            acertos: acertos || 0,
            erros: erros || 0,
            gems: gems || 0,
            played_at: new Date().toISOString()
        };
        db.scores.push(newScore);
        saveDB(db);

        // Atualizar melhor pontuação do jogador no cache
        player.best_score = Math.max(player.best_score || 0, newScore.score);

        res.json({ success: true, message: 'Pontuação salva!' });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// Leaderboard (ranking)
app.get('/api/leaderboard', (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit) || 20, 100);
        const db = loadDB();

        // Calcular ranking agregado
        const playerStats = {};
        db.players.forEach(p => {
            playerStats[p.id] = {
                id: p.id,
                name: p.name,
                best_score: 0,
                total_acertos: 0,
                total_erros: 0,
                partidas: 0,
                last_play: p.created_at
            };
        });

        db.scores.forEach(s => {
            const stats = playerStats[s.player_id];
            if (stats) {
                stats.best_score = Math.max(stats.best_score, s.score);
                stats.total_acertos += s.acertos;
                stats.total_erros += s.erros;
                stats.partidas++;
                if (s.played_at > stats.last_play) {
                    stats.last_play = s.played_at;
                }
            }
        });

        // Ordenar e limitar
        const ranking = Object.values(playerStats)
            .sort((a, b) => b.best_score - a.best_score || b.total_acertos - a.total_acertos)
            .slice(0, limit)
            .map((p, i) => ({
                rank: i + 1,
                id: p.id,
                name: p.name,
                best_score: p.best_score,
                total_acertos: p.total_acertos,
                total_erros: p.total_erros,
                partidas: p.partidas,
                last_play: p.last_play
            }));

        res.json(ranking);
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// Health check
app.get('/api/health', (req, res) => {
    const db = loadDB();
    res.json({
        status: 'ok',
        db_type: 'JSON',
        players: db.players.length,
        scores: db.scores.length
    });
});

// ============================================================
//  INICIAR SERVIDOR
// ============================================================
app.listen(PORT, '0.0.0.0', () => {
    // Inicializar banco
    loadDB();
    console.log(`
╔══════════════════════════════════════════════════════╗
║  🎮 Jornada Front-End - Servidor Online              ║
║  🌐 http://localhost:${PORT}                         ║
║  🗄️  Banco JSON: ${DB_PATH}        ║
║  📡 API: http://localhost:${PORT}/api                ║
╚══════════════════════════════════════════════════════╝
    `);
});