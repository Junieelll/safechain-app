// constants/config.ts
import { IncidentType } from '../types/models';
import { Platform } from 'react-native';

const LOCAL_IP = '192.168.1.237'; // ← THIS IS YOUR IP
const PROJECT_PATH = 'safechain';

// Update this with your actual API URL
export const API_BASE_URL = __DEV__
  ? Platform.OS === 'android'
    ? `http://${LOCAL_IP}/${PROJECT_PATH}/api/mobilee`  // Android Emulator
    : `http://${LOCAL_IP}/${PROJECT_PATH}/api/mobilee`  // Physical Device / iOS
  : 'https://safechain.site/api/mobilee';

export const API_TIMEOUT = 10000; // 10 seconds

export const STORAGE_KEYS = {
  AUTH_TOKEN: 'authToken',
  USER_DATA: 'userData',
  SYNC_QUEUE: 'syncQueue',
  LAST_SYNC: 'lastSync',
  REMEMBER_ME: 'rememberMe', // ← Add this
} as const;

export const SYNC_CONFIG = {
  MAX_RETRY_ATTEMPTS: 3,
  RETRY_DELAY: 5000, // 5 seconds
  BATCH_SIZE: 10,
} as const;

// Map responder roles to their incident types
export const RESPONDER_INCIDENT_TYPES: Record<string, IncidentType[]> = {
  bpso: ['crime'],
  bhert: ['flood'],
  firefighter: ['fire'],
  admin: ['fire', 'flood', 'crime'], // Admin can see all
};