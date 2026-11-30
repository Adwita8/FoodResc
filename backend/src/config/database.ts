import mongoose from 'mongoose';
import dns from 'dns';
import { env } from './env';
import { logger } from '../utils/logger';

// Configure resilient DNS servers for MongoDB Atlas SRV query resolution on Windows/ISP networks
try {
  dns.setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4']);
} catch (dnsErr) {
  // Ignore if not supported in environment
}

let isConnected = false;
const MAX_CONNECTION_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;

const retryableNetworkErrorCodes = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
]);

function isRetryableConnectionError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  if (['MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoServerSelectionError', 'MongooseServerSelectionError'].includes(error.name)) {
    return true;
  }

  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && retryableNetworkErrorCodes.has(code);
}

mongoose.connection.on('connected', () => {
  isConnected = true;
  logger.info('MongoDB connected successfully');
});

mongoose.connection.on('error', (err) => {
  logger.error('MongoDB connection error', { error: err });
});

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  logger.warn('MongoDB disconnected');
});

export async function connectDatabase(): Promise<typeof mongoose> {
  if (isConnected) {
    return mongoose;
  }

  for (let attempt = 1; attempt <= MAX_CONNECTION_ATTEMPTS; attempt += 1) {
    try {
      const conn = await mongoose.connect(env.MONGODB_URI, {
        maxPoolSize: 20,
        minPoolSize: 5,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
      });
      isConnected = true;
      return conn;
    } catch (error) {
      if (!isRetryableConnectionError(error) || attempt === MAX_CONNECTION_ATTEMPTS) {
        logger.error('Failed to connect to MongoDB', { error });
        throw error;
      }

      const delay = RETRY_DELAY_MS * attempt;
      logger.warn(`MongoDB connection attempt ${attempt} failed due to a transient network error; retrying in ${delay}ms`, {
        error: error instanceof Error ? error.message : String(error),
      });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw new Error('MongoDB connection attempts ended unexpectedly');
}

export async function disconnectDatabase(): Promise<void> {
  if (isConnected) {
    await mongoose.disconnect();
    isConnected = false;
    logger.info('MongoDB disconnected cleanly');
  }
}
