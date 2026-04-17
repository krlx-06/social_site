

CREATE TABLE IF NOT EXISTS users (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    first_name  VARCHAR(100)                    NOT NULL,
    last_name   VARCHAR(100)                    NOT NULL,
    age         TINYINT UNSIGNED                NOT NULL,
    gender      ENUM('male','female','other')   DEFAULT 'other',
    username    VARCHAR(100)                    NOT NULL UNIQUE,
    password    VARCHAR(255)                    NOT NULL,
    avatar      VARCHAR(500)                    DEFAULT NULL,
    bio         TEXT                            DEFAULT NULL,
    created_at  DATETIME                        DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS posts (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    author_id   INT                 NOT NULL,
    title       VARCHAR(300)        NOT NULL,
    content     TEXT                NOT NULL,
    image       VARCHAR(500)        DEFAULT NULL,
    edited      TINYINT(1)          DEFAULT 0,
    created_at  DATETIME            DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME            DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS comments (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    author_id   INT                 NOT NULL,
    post_id     INT                 NOT NULL,
    text        TEXT                NOT NULL,
    created_at  DATETIME            DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (post_id)   REFERENCES posts(id)  ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS likes (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    user_id     INT                 NOT NULL,
    post_id     INT                 NOT NULL,
    created_at  DATETIME            DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_like (user_id, post_id),
    FOREIGN KEY (user_id)  REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (post_id)  REFERENCES posts(id)  ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS messages (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    sender_id       INT                 NOT NULL,
    recipient_id    INT                 DEFAULT NULL,
    group_id        INT                 DEFAULT NULL,
    content         TEXT                DEFAULT NULL,
    image           VARCHAR(500)        DEFAULT NULL,
    is_read         TINYINT(1)          DEFAULT 0,
    created_at      DATETIME            DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_conversation (sender_id, recipient_id),
    INDEX idx_recipient    (recipient_id)
);

CREATE TABLE IF NOT EXISTS follows (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    follower_id     INT                 NOT NULL,
    following_id    INT                 NOT NULL,
    created_at      DATETIME            DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_follow (follower_id, following_id),
    FOREIGN KEY (follower_id)  REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS stories (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    author_id   INT                 NOT NULL,
    image       VARCHAR(500)        NOT NULL,
    caption     VARCHAR(300)        DEFAULT NULL,
    expires_at  DATETIME            NOT NULL,
    created_at  DATETIME            DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS story_views (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    story_id    INT                 NOT NULL,
    viewer_id   INT                 NOT NULL,
    viewed_at   DATETIME            DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_view (story_id, viewer_id),
    FOREIGN KEY (story_id)  REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY (viewer_id) REFERENCES users(id)   ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chat_groups (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(200)        NOT NULL,
    avatar      VARCHAR(500)        DEFAULT NULL,
    owner_id    INT                 NOT NULL,
    created_at  DATETIME            DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS group_members (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    group_id    INT                 NOT NULL,
    user_id     INT                 NOT NULL,
    joined_at   DATETIME            DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_member (group_id, user_id),
    FOREIGN KEY (group_id) REFERENCES chat_groups(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id)  REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS group_messages (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    group_id    INT                 NOT NULL,
    sender_id   INT                 NOT NULL,
    content     TEXT                DEFAULT NULL,
    image       VARCHAR(500)        DEFAULT NULL,
    created_at  DATETIME            DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (group_id)  REFERENCES chat_groups(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT INTO users (first_name, last_name, age, gender, username, password) VALUES
('Jan',   'Novák',     22, 'male',   'jan.novak',   '$2b$12$placeholder_hash_1234'),
('Petra', 'Svobodová', 19, 'female', 'petra.s',     '$2b$12$placeholder_hash_1234'),
('Tomáš', 'Beneš',     25, 'male',   'tomas.benes', '$2b$12$placeholder_hash_1234'),
('Anna',  'Dvořáková', 17, 'female', 'anna.d',      '$2b$12$placeholder_hash_1234'),
('Lukáš', 'Procházka', 30, 'male',   'lukas.p',     '$2b$12$placeholder_hash_1234');
