import pg from "pg";

const { Pool } = pg;

let pool: pg.Pool | null = null;

export interface StoredMessage {
    id: number;
    room_id: string;
    message_id: string;
    sender_name: string;
    sender_avatar: number;
    message: string;
    is_gemini: boolean;
    is_system: boolean;
    had_media: boolean;
    media_type: string | null; // 'image' | 'audio' | null
    reply_to: string | null; // JSON string
    timestamp: number;
}

export async function initDB(): Promise<void> {
    const connectionString = process.env["DATABASE_URL"];
    if (!connectionString) {
        console.error("DATABASE_URL environment variable is not set. Messages will NOT be persisted.");
        return;
    }

    pool = new Pool({
        connectionString,
        ssl: { rejectUnauthorized: false }, // Neon requires SSL
        max: 10,
    });

    // Test connection
    try {
        const client = await pool.connect();
        console.log("Connected to PostgreSQL database.");
        client.release();
    } catch (err) {
        console.error("Failed to connect to PostgreSQL:", err);
        pool = null;
        return;
    }

    // Create table if not exists
    await pool.query(`
        CREATE TABLE IF NOT EXISTS room_messages (
            id SERIAL PRIMARY KEY,
            room_id VARCHAR(100) NOT NULL,
            message_id VARCHAR(200),
            sender_name VARCHAR(200) NOT NULL,
            sender_avatar INTEGER NOT NULL DEFAULT 1,
            message TEXT NOT NULL,
            is_gemini BOOLEAN NOT NULL DEFAULT FALSE,
            is_system BOOLEAN NOT NULL DEFAULT FALSE,
            had_media BOOLEAN NOT NULL DEFAULT FALSE,
            media_type VARCHAR(20),
            reply_to TEXT,
            timestamp BIGINT NOT NULL
        );
    `);

    // Index on room_id for fast lookups and deletions
    await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_room_messages_room_id
        ON room_messages (room_id);
    `);

    console.log("Database table 'room_messages' ready.");
}

export async function saveMessage(params: {
    roomId: string;
    messageId: string;
    senderName: string;
    senderAvatar: number;
    message: string;
    isGemini: boolean;
    isSystem: boolean;
    hasImage: boolean;
    hasAudio: boolean;
    replyTo?: { senderName: string; message?: string; imageUrl?: string } | null;
    timestamp: number;
}): Promise<void> {
    if (!pool) return;

    const hadMedia = params.hasImage || params.hasAudio;
    const mediaType = params.hasImage ? "image" : params.hasAudio ? "audio" : null;
    const replyToJson = params.replyTo
        ? JSON.stringify({
              senderName: params.replyTo.senderName,
              message: params.replyTo.message || null,
              // Don't store imageUrl in reply_to either — just flag it
              hadImage: !!params.replyTo.imageUrl,
          })
        : null;

    await pool.query(
        `INSERT INTO room_messages 
            (room_id, message_id, sender_name, sender_avatar, message, is_gemini, is_system, had_media, media_type, reply_to, timestamp)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
            params.roomId,
            params.messageId,
            params.senderName,
            params.senderAvatar,
            params.message,
            params.isGemini,
            params.isSystem,
            hadMedia,
            mediaType,
            replyToJson,
            params.timestamp,
        ]
    );
}

export async function getRecentMessages(roomId: string, limit: number = 30): Promise<StoredMessage[]> {
    if (!pool) return [];

    const result = await pool.query<StoredMessage>(
        `SELECT * FROM room_messages 
         WHERE room_id = $1 
         ORDER BY timestamp DESC 
         LIMIT $2`,
        [roomId, limit]
    );

    // Reverse so oldest comes first (chronological order)
    return result.rows.reverse();
}

export async function deleteRoomMessages(roomId: string): Promise<number> {
    if (!pool) return 0;

    const result = await pool.query(
        `DELETE FROM room_messages WHERE room_id = $1`,
        [roomId]
    );

    const count = result.rowCount ?? 0;
    if (count > 0) {
        console.log(`Cleaned up ${count} messages for room ${roomId}`);
    }
    return count;
}

export async function closeDB(): Promise<void> {
    if (pool) {
        await pool.end();
        console.log("Database connection pool closed.");
    }
}
