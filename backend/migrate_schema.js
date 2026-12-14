const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('vymera.db');

console.log('Starting database migration...');

db.serialize(() => {
  // Drop old messages table
  db.run('DROP TABLE IF EXISTS messages', (err) => {
    if (err) {
      console.error('Error dropping messages table:', err);
    } else {
      console.log('Old messages table dropped');
    }
  });

  // Create new messages table with chatId
  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      chatId TEXT NOT NULL,
      senderId TEXT NOT NULL,
      content TEXT NOT NULL,
      messageType TEXT DEFAULT 'text',
      mediaUrl TEXT,
      mediaMetadata TEXT,
      duration INT,
      status TEXT DEFAULT 'sent',
      isEdited BOOLEAN DEFAULT 0,
      editedAt DATETIME,
      isDeleted BOOLEAN DEFAULT 0,
      replyTo TEXT,
      reactions TEXT,
      isStarred BOOLEAN DEFAULT 0,
      forwardedFrom TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (chatId) REFERENCES chats(id) ON DELETE CASCADE,
      FOREIGN KEY (senderId) REFERENCES users(id)
    )
  `, (err) => {
    if (err) {
      console.error('Error creating new messages table:', err);
    } else {
      console.log('New messages table created successfully');
    }
  });

  // Check if chats table exists
  db.all("SELECT name FROM sqlite_master WHERE type='table' AND name='chats'", [], (err, rows) => {
    if (err) {
      console.error('Error checking chats table:', err);
    } else if (rows.length === 0) {
      console.log('Chats table not found, creating it...');
      db.run(`
        CREATE TABLE IF NOT EXISTS chats (
          id TEXT PRIMARY KEY,
          unreadCount TEXT,
          lastMessageAt DATETIME,
          isPinned INTEGER DEFAULT 0,
          isArchived INTEGER DEFAULT 0,
          isMuted INTEGER DEFAULT 0,
          mutedUntil DATETIME,
          senderId TEXT NOT NULL,
          receiverId TEXT NOT NULL,
          createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
          updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (senderId) REFERENCES users(id),
          FOREIGN KEY (receiverId) REFERENCES users(id),
          UNIQUE(senderId, receiverId)
        )
      `, (err) => {
        if (err) {
          console.error('Error creating chats table:', err);
        } else {
          console.log('Chats table created successfully');
        }
      });
    } else {
      console.log('Chats table already exists');
    }
  });

  setTimeout(() => {
    console.log('Migration completed!');
    db.close();
  }, 1000);
});