import { GridFSBucket, MongoClient } from 'mongodb';
import { MONGODB_DB, MONGODB_URI } from './config.js';

export async function connect(uri = MONGODB_URI, name = MONGODB_DB) {
  const client = await new MongoClient(uri, { serverSelectionTimeoutMS: 8000 }).connect();
  const db = client.db(name);
  return { client, db, images: new GridFSBucket(db, { bucketName: 'images' }) };
}

export async function ensureIndexes(db) {
  await Promise.all([
    db.collection('questions').createIndex({ subject: 1, order: 1 }),
    db.collection('questions').createIndex({ subject: 1, topic: 1, order: 1 }),
    db.collection('questions').createIndex({ 'exam.year': -1, subject: 1, order: 1 }),
    db.collection('records').createIndex({ user: 1 }),
    db.collection('chats').createIndex({ user: 1, updatedAt: -1 }),
    db.collection('usage').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('views').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('reports').createIndex({ questionId: 1, createdAt: -1 }),
  ]);
}
