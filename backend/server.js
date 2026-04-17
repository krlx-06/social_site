
'use strict';

const express    = require('express');
const mysql      = require('mysql2/promise');
const bcrypt     = require('bcrypt');
const bodyParser = require('body-parser');
const path       = require('path');
const multer     = require('multer');
const fs         = require('fs');
const session    = require('express-session');
const cors       = require('cors');

const app        = express();
const SALT_ROUNDS = 12;


app.use(cors({ origin: true, credentials: true }));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use('/pictures', express.static(path.join(__dirname, 'pictures')));
app.use(express.static(path.join(__dirname, '../frontend')));

app.use(session({
    secret: process.env.SESSION_SECRET || 'socialnet-secret-change-in-production',
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24 * 7, // 7 dní
        httpOnly: true,
        sameSite: 'lax'
    }
}));


const db = mysql.createPool({
    host:             'mysqlstudenti.litv.sssvt.cz',
    port:             3306,
    user:             'rihakarel',
    password:         '123456',
    database:         '4a2_rihakarel_db1',
    waitForConnections: true,
    connectionLimit:  10,
    charset:          'utf8mb4'
});

(async () => {
    try {
        const conn = await db.getConnection();
        console.log('✅ Připojeno k databázi!');
        conn.release();
    } catch (err) {
        console.error('❌ Chyba databáze:', err.message);
    }
})();


const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = path.join(__dirname, 'pictures');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) cb(null, true);
        else cb(new Error('Pouze obrázky jsou povoleny!'));
    }
});


const requireAuth = (req, res, next) => {
    if (!req.session.user) {
        return res.status(401).json({ success: false, message: 'Nepřihlášen' });
    }
    next();
};


app.post('/api/register', upload.single('avatar'), async (req, res) => {
    try {
        const { firstName, lastName, age, gender, username, password } = req.body;
        if (parseInt(age) < 13) return res.status(400).json({ success: false, message: 'Věk musí být alespoň 13 let.' });
        if (!password || password.length < 6) return res.status(400).json({ success: false, message: 'Heslo musí mít alespoň 6 znaků.' });

        const [existing] = await db.query('SELECT id FROM users WHERE username = ?', [username]);
        if (existing.length > 0) return res.status(409).json({ success: false, message: 'Uživatelské jméno je již obsazeno.' });

        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
        const avatar = req.file ? `/pictures/${req.file.filename}` : null;

        await db.query(
            'INSERT INTO users (first_name, last_name, age, gender, username, password, avatar) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [firstName, lastName, parseInt(age), gender, username, passwordHash, avatar]
        );
        res.json({ success: true });
    } catch (err) {
        console.error('[register]', err);
        res.status(500).json({ success: false, message: 'Chyba serveru.' });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const [rows] = await db.query(
            'SELECT id, first_name, last_name, avatar, password FROM users WHERE username = ?',
            [username]
        );
        if (rows.length === 0) return res.status(401).json({ success: false, message: 'Špatné přihlašovací údaje.' });

        const user = rows[0];
        const match = await bcrypt.compare(password, user.password);
        if (!match) return res.status(401).json({ success: false, message: 'Špatné přihlašovací údaje.' });

        req.session.user = { id: user.id, first_name: user.first_name, last_name: user.last_name, avatar: user.avatar };
        res.json({ success: true, user: req.session.user });
    } catch (err) {
        console.error('[login]', err);
        res.status(500).json({ success: false, message: 'Chyba serveru.' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy(() => res.json({ success: true }));
});

app.get('/api/me', (req, res) => {
    if (req.session.user) res.json({ loggedIn: true, user: req.session.user });
    else res.json({ loggedIn: false });
});



app.put('/api/profile', requireAuth, upload.single('avatar'), async (req, res) => {
    try {
        const { firstName, lastName, bio, age, gender, newPassword, currentPassword } = req.body;
        const userId = req.session.user.id;
        const [rows] = await db.query('SELECT * FROM users WHERE id = ?', [userId]);
        const user = rows[0];

        let passwordHash = user.password;
        if (newPassword && newPassword.length > 0) {
            if (!currentPassword) return res.status(400).json({ success: false, message: 'Zadej aktuální heslo pro změnu.' });
            const match = await bcrypt.compare(currentPassword, user.password);
            if (!match) return res.status(401).json({ success: false, message: 'Aktuální heslo není správné.' });
            if (newPassword.length < 6) return res.status(400).json({ success: false, message: 'Nové heslo musí mít alespoň 6 znaků.' });
            passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
        }

        const avatar = req.file ? `/pictures/${req.file.filename}` : user.avatar;
        await db.query(
            'UPDATE users SET first_name=?, last_name=?, age=?, gender=?, bio=?, avatar=?, password=? WHERE id=?',
            [firstName || user.first_name, lastName || user.last_name,
             parseInt(age) || user.age, gender || user.gender,
             bio !== undefined ? bio : user.bio, avatar, passwordHash, userId]
        );

        req.session.user.first_name = firstName || user.first_name;
        req.session.user.last_name  = lastName  || user.last_name;
        req.session.user.avatar     = avatar;

        res.json({ success: true, user: req.session.user });
    } catch (err) {
        console.error('[profile update]', err);
        res.status(500).json({ success: false, message: 'Chyba serveru.' });
    }
});


app.get('/api/posts', requireAuth, async (req, res) => {
    try {
        const [posts] = await db.query(`
            SELECT p.*,
                   u.first_name, u.last_name, u.avatar,
                   (SELECT COUNT(*) FROM likes    WHERE post_id = p.id) AS like_count,
                   (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comment_count,
                   (SELECT COUNT(*) FROM likes    WHERE post_id = p.id AND user_id = ?) AS user_liked
            FROM posts p
            JOIN users u ON p.author_id = u.id
            ORDER BY p.created_at DESC
        `, [req.session.user.id]);
        res.json(posts);
    } catch (err) {
        console.error('[posts GET]', err);
        res.status(500).json([]);
    }
});

app.post('/api/posts', requireAuth, upload.single('image'), async (req, res) => {
    try {
        const { title, content } = req.body;
        if (!title || !content) return res.status(400).json({ success: false, message: 'Vyplň nadpis i text.' });
        const image = req.file ? `/pictures/${req.file.filename}` : null;
        const [result] = await db.query(
            'INSERT INTO posts (author_id, title, content, image) VALUES (?, ?, ?, ?)',
            [req.session.user.id, title, content, image]
        );
        res.json({ success: true, id: result.insertId });
    } catch (err) {
        console.error('[posts POST]', err);
        res.status(500).json({ success: false });
    }
});

app.put('/api/posts/:id', requireAuth, upload.single('image'), async (req, res) => {
    try {
        const postId = req.params.id;
        const userId = req.session.user.id;
        const [rows] = await db.query('SELECT * FROM posts WHERE id = ?', [postId]);
        if (!rows.length) return res.status(404).json({ success: false, message: 'Příspěvek nenalezen.' });
        if (rows[0].author_id !== userId) return res.status(403).json({ success: false, message: 'Nemáš oprávnění.' });

        const { title, content, removeImage } = req.body;
        let image = rows[0].image;
        if (removeImage === '1') image = null;
        if (req.file) image = `/pictures/${req.file.filename}`;

        await db.query(
            'UPDATE posts SET title=?, content=?, image=?, edited=1 WHERE id=?',
            [title || rows[0].title, content || rows[0].content, image, postId]
        );
        res.json({ success: true });
    } catch (err) {
        console.error('[posts PUT]', err);
        res.status(500).json({ success: false });
    }
});

app.delete('/api/posts/:id', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query('SELECT author_id FROM posts WHERE id = ?', [req.params.id]);
        if (!rows.length) return res.status(404).json({ success: false });
        if (rows[0].author_id !== req.session.user.id) return res.status(403).json({ success: false });
        await db.query('DELETE FROM posts WHERE id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});



app.get('/api/posts/:id/comments', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT c.*, u.first_name, u.last_name, u.avatar
            FROM comments c
            JOIN users u ON c.author_id = u.id
            WHERE c.post_id = ?
            ORDER BY c.created_at ASC
        `, [req.params.id]);
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

app.post('/api/posts/:id/comments', requireAuth, async (req, res) => {
    try {
        const { text } = req.body;
        if (!text || !text.trim()) return res.status(400).json({ success: false });
        await db.query(
            'INSERT INTO comments (author_id, post_id, text) VALUES (?, ?, ?)',
            [req.session.user.id, req.params.id, text.trim()]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});


app.post('/api/posts/:id/like', requireAuth, async (req, res) => {
    try {
        const postId = req.params.id;
        const userId = req.session.user.id;
        const [existing] = await db.query('SELECT id FROM likes WHERE user_id = ? AND post_id = ?', [userId, postId]);
        if (existing.length > 0) {
            await db.query('DELETE FROM likes WHERE user_id = ? AND post_id = ?', [userId, postId]);
            const [[{ count }]] = await db.query('SELECT COUNT(*) count FROM likes WHERE post_id = ?', [postId]);
            res.json({ success: true, liked: false, count });
        } else {
            await db.query('INSERT INTO likes (user_id, post_id) VALUES (?, ?)', [userId, postId]);
            const [[{ count }]] = await db.query('SELECT COUNT(*) count FROM likes WHERE post_id = ?', [postId]);
            res.json({ success: true, liked: true, count });
        }
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

app.get('/api/posts/:id/likes', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT l.created_at, u.id, u.first_name, u.last_name, u.avatar
            FROM likes l JOIN users u ON l.user_id = u.id
            WHERE l.post_id = ?
            ORDER BY l.created_at DESC
        `, [req.params.id]);
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});



app.get('/api/users', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query(
            'SELECT id, first_name, last_name, age, gender, avatar, bio FROM users ORDER BY last_name, first_name'
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

app.get('/api/users/:id', requireAuth, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const [rows] = await db.query(
            'SELECT id, first_name, last_name, age, gender, avatar, bio, created_at FROM users WHERE id = ?',
            [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ message: 'Uživatel nenalezen.' });

        // Počty followers/following
        const [[{ followers }]] = await db.query('SELECT COUNT(*) followers FROM follows WHERE following_id = ?', [req.params.id]);
        const [[{ following }]] = await db.query('SELECT COUNT(*) following FROM follows WHERE follower_id = ?', [req.params.id]);
        const [[{ is_following }]] = await db.query(
            'SELECT COUNT(*) is_following FROM follows WHERE follower_id = ? AND following_id = ?',
            [userId, req.params.id]
        );

        res.json({ ...rows[0], followers, following, is_following: is_following > 0 });
    } catch (err) {
        res.status(500).json({});
    }
});

app.get('/api/users/:id/posts', requireAuth, async (req, res) => {
    try {
        const [posts] = await db.query(`
            SELECT p.*,
                   u.first_name, u.last_name, u.avatar,
                   (SELECT COUNT(*) FROM likes    WHERE post_id = p.id) AS like_count,
                   (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comment_count,
                   (SELECT COUNT(*) FROM likes    WHERE post_id = p.id AND user_id = ?) AS user_liked
            FROM posts p JOIN users u ON p.author_id = u.id
            WHERE p.author_id = ?
            ORDER BY p.created_at DESC
        `, [req.session.user.id, req.params.id]);
        res.json(posts);
    } catch (err) {
        res.status(500).json([]);
    }
});



app.post('/api/users/:id/follow', requireAuth, async (req, res) => {
    try {
        const followerId  = req.session.user.id;
        const followingId = parseInt(req.params.id);
        if (followerId === followingId) return res.status(400).json({ success: false });

        const [existing] = await db.query(
            'SELECT id FROM follows WHERE follower_id = ? AND following_id = ?',
            [followerId, followingId]
        );

        if (existing.length > 0) {
            await db.query('DELETE FROM follows WHERE follower_id = ? AND following_id = ?', [followerId, followingId]);
            res.json({ success: true, following: false });
        } else {
            await db.query('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)', [followerId, followingId]);
            res.json({ success: true, following: true });
        }
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

app.get('/api/users/:id/followers', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT u.id, u.first_name, u.last_name, u.avatar, f.created_at
            FROM follows f JOIN users u ON f.follower_id = u.id
            WHERE f.following_id = ?
            ORDER BY f.created_at DESC
        `, [req.params.id]);
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

app.get('/api/users/:id/following', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT u.id, u.first_name, u.last_name, u.avatar, f.created_at
            FROM follows f JOIN users u ON f.following_id = u.id
            WHERE f.follower_id = ?
            ORDER BY f.created_at DESC
        `, [req.params.id]);
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

app.get('/api/stories', requireAuth, async (req, res) => {
    try {
        const userId = req.session.user.id;
        // Smaž expirované stories
        await db.query('DELETE FROM stories WHERE expires_at < NOW()');

        const [rows] = await db.query(`
            SELECT s.*, u.first_name, u.last_name, u.avatar,
                   (SELECT COUNT(*) FROM story_views WHERE story_id = s.id) AS view_count,
                   (SELECT COUNT(*) FROM story_views WHERE story_id = s.id AND viewer_id = ?) AS viewed_by_me
            FROM stories s
            JOIN users u ON s.author_id = u.id
            WHERE s.expires_at > NOW()
            ORDER BY s.author_id = ? DESC, s.created_at DESC
        `, [userId, userId]);

        // Seskup podle autora
        const byAuthor = {};
        rows.forEach(s => {
            if (!byAuthor[s.author_id]) {
                byAuthor[s.author_id] = {
                    author_id: s.author_id,
                    first_name: s.first_name,
                    last_name: s.last_name,
                    avatar: s.avatar,
                    stories: []
                };
            }
            byAuthor[s.author_id].stories.push(s);
        });

        res.json(Object.values(byAuthor));
    } catch (err) {
        console.error('[stories GET]', err);
        res.status(500).json([]);
    }
});

app.post('/api/stories', requireAuth, upload.single('image'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, message: 'Obrázek je povinný.' });
        const { caption } = req.body;
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // +24h

        await db.query(
            'INSERT INTO stories (author_id, image, caption, expires_at) VALUES (?, ?, ?, ?)',
            [req.session.user.id, `/pictures/${req.file.filename}`, caption || null, expiresAt]
        );
        res.json({ success: true });
    } catch (err) {
        console.error('[stories POST]', err);
        res.status(500).json({ success: false });
    }
});

app.post('/api/stories/:id/view', requireAuth, async (req, res) => {
    try {
        await db.query(
            'INSERT IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)',
            [req.params.id, req.session.user.id]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

app.delete('/api/stories/:id', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query('SELECT author_id FROM stories WHERE id = ?', [req.params.id]);
        if (!rows.length) return res.status(404).json({ success: false });
        if (rows[0].author_id !== req.session.user.id) return res.status(403).json({ success: false });
        await db.query('DELETE FROM stories WHERE id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});


app.get('/api/conversations', requireAuth, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const [rows] = await db.query(`
            SELECT
                u.id, u.first_name, u.last_name, u.avatar,
                m.content AS last_message,
                m.image AS last_image,
                m.created_at AS last_at,
                m.sender_id AS last_sender_id,
                (SELECT COUNT(*) FROM messages
                 WHERE recipient_id = ? AND sender_id = u.id AND is_read = 0 AND group_id IS NULL) AS unread
            FROM users u
            INNER JOIN messages m ON m.id = (
                SELECT id FROM messages
                WHERE ((sender_id = ? AND recipient_id = u.id)
                   OR (sender_id = u.id AND recipient_id = ?))
                AND group_id IS NULL
                ORDER BY created_at DESC
                LIMIT 1
            )
            WHERE u.id != ?
            ORDER BY m.created_at DESC
        `, [userId, userId, userId, userId]);
        res.json(rows);
    } catch (err) {
        console.error('[conversations]', err);
        res.status(500).json([]);
    }
});

app.get('/api/messages/unread/count', requireAuth, async (req, res) => {
    try {
        const [[{ count }]] = await db.query(
            'SELECT COUNT(*) count FROM messages WHERE recipient_id = ? AND is_read = 0 AND group_id IS NULL',
            [req.session.user.id]
        );
        res.json({ count });
    } catch (err) {
        res.status(500).json({ count: 0 });
    }
});


app.get('/api/messages/:userId', requireAuth, async (req, res) => {
    try {
        const me    = req.session.user.id;
        const other = parseInt(req.params.userId);
        if (isNaN(other)) return res.status(400).json([]);

        const [rows] = await db.query(`
            SELECT m.id, m.sender_id, m.recipient_id, m.content, m.image, m.is_read, m.created_at,
                   u.first_name, u.last_name, u.avatar
            FROM messages m
            JOIN users u ON u.id = m.sender_id
            WHERE ((m.sender_id = ? AND m.recipient_id = ?)
               OR (m.sender_id = ? AND m.recipient_id = ?))
            AND m.group_id IS NULL
            ORDER BY m.created_at ASC
        `, [me, other, other, me]);

        await db.query(
            'UPDATE messages SET is_read = 1 WHERE recipient_id = ? AND sender_id = ? AND group_id IS NULL',
            [me, other]
        );

        res.json(rows);
    } catch (err) {
        console.error('[messages GET]', err);
        res.status(500).json([]);
    }
});

app.post('/api/messages/:userId', requireAuth, upload.single('image'), async (req, res) => {
    try {
        const me        = req.session.user.id;
        const recipient = parseInt(req.params.userId);
        const { content } = req.body;
        const image = req.file ? `/pictures/${req.file.filename}` : null;

        if (!content?.trim() && !image) return res.status(400).json({ success: false, message: 'Prázdná zpráva.' });
        if (me === recipient) return res.status(400).json({ success: false, message: 'Nemůžeš psát sám sobě.' });

        const [users] = await db.query('SELECT id FROM users WHERE id = ?', [recipient]);
        if (!users.length) return res.status(404).json({ success: false });

        const [result] = await db.query(
            'INSERT INTO messages (sender_id, recipient_id, content, image) VALUES (?, ?, ?, ?)',
            [me, recipient, content?.trim() || null, image]
        );

        res.json({ success: true, id: result.insertId });
    } catch (err) {
        console.error('[messages POST]', err);
        res.status(500).json({ success: false });
    }
});



app.get('/api/groups', requireAuth, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const [rows] = await db.query(`
            SELECT g.*, u.first_name AS owner_first, u.last_name AS owner_last,
                   (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) AS member_count,
                   (SELECT COUNT(*) FROM group_messages WHERE group_id = g.id) AS msg_count
            FROM chat_groups g
            JOIN users u ON g.owner_id = u.id
            JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
            ORDER BY g.created_at DESC
        `, [userId]);
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

app.post('/api/groups', requireAuth, upload.single('avatar'), async (req, res) => {
    try {
        const { name, members } = req.body;
        if (!name?.trim()) return res.status(400).json({ success: false, message: 'Název skupiny je povinný.' });
        const avatar = req.file ? `/pictures/${req.file.filename}` : null;
        const userId = req.session.user.id;

        const [result] = await db.query(
            'INSERT INTO chat_groups (name, avatar, owner_id) VALUES (?, ?, ?)',
            [name.trim(), avatar, userId]
        );
        const groupId = result.insertId;

        // Přidej tvůrce
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [groupId, userId]);

        // Přidej ostatní členy
        if (members) {
            const memberIds = JSON.parse(members);
            for (const memberId of memberIds) {
                if (memberId !== userId) {
                    await db.query(
                        'INSERT IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)',
                        [groupId, memberId]
                    );
                }
            }
        }

        res.json({ success: true, id: groupId });
    } catch (err) {
        console.error('[groups POST]', err);
        res.status(500).json({ success: false });
    }
});

app.get('/api/groups/:id/messages', requireAuth, async (req, res) => {
    try {
        const userId  = req.session.user.id;
        const groupId = req.params.id;

        // Ověř členství
        const [isMember] = await db.query(
            'SELECT id FROM group_members WHERE group_id = ? AND user_id = ?',
            [groupId, userId]
        );
        if (!isMember.length) return res.status(403).json([]);

        const [rows] = await db.query(`
            SELECT gm.*, u.first_name, u.last_name, u.avatar
            FROM group_messages gm
            JOIN users u ON u.id = gm.sender_id
            WHERE gm.group_id = ?
            ORDER BY gm.created_at ASC
        `, [groupId]);
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

app.post('/api/groups/:id/messages', requireAuth, upload.single('image'), async (req, res) => {
    try {
        const userId  = req.session.user.id;
        const groupId = req.params.id;
        const { content } = req.body;
        const image = req.file ? `/pictures/${req.file.filename}` : null;

        if (!content?.trim() && !image) return res.status(400).json({ success: false });

        const [isMember] = await db.query(
            'SELECT id FROM group_members WHERE group_id = ? AND user_id = ?',
            [groupId, userId]
        );
        if (!isMember.length) return res.status(403).json({ success: false });

        await db.query(
            'INSERT INTO group_messages (group_id, sender_id, content, image) VALUES (?, ?, ?, ?)',
            [groupId, userId, content?.trim() || null, image]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

app.get('/api/groups/:id/members', requireAuth, async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT u.id, u.first_name, u.last_name, u.avatar, gm.joined_at
            FROM group_members gm
            JOIN users u ON gm.user_id = u.id
            WHERE gm.group_id = ?
            ORDER BY gm.joined_at ASC
        `, [req.params.id]);
        res.json(rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

app.post('/api/groups/:id/members', requireAuth, async (req, res) => {
    try {
        const groupId = req.params.id;
        const userId  = req.session.user.id;
        const { userId: newMemberId } = req.body;

        // Pouze owner může přidávat
        const [group] = await db.query('SELECT owner_id FROM chat_groups WHERE id = ?', [groupId]);
        if (!group.length || group[0].owner_id !== userId) return res.status(403).json({ success: false });

        await db.query('INSERT IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)', [groupId, newMemberId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

app.delete('/api/groups/:id/leave', requireAuth, async (req, res) => {
    try {
        const userId  = req.session.user.id;
        const groupId = req.params.id;
        await db.query('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', [groupId, userId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`SocialNet v2 běží na http://localhost:${PORT}`);
});
