// api/client.ts

import axios, { AxiosError } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, API_TIMEOUT, STORAGE_KEYS } from '../constants/config';
import { ApiError } from '../types/api';
import { suspensionEventEmitter, ForcedLogoutPayload } from '../utils/suspensionEvents';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
});

// Request interceptor - add auth token
apiClient.interceptors.request.use(
  async (config) => {
    const token = await AsyncStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor - handle errors globally
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiError>) => {

    if (error.response?.status === 401) {
      const data = error.response?.data as any;

      // Clear stored credentials
      await AsyncStorage.multiRemove([
        STORAGE_KEYS.AUTH_TOKEN,
        STORAGE_KEYS.USER_DATA,
      ]);

      // Fire the event — _layout.tsx is already listening for this
      const payload: ForcedLogoutPayload = {
        code:            data?.code    ?? 'UNAUTHORIZED',
        message:         data?.message ?? 'Your session has ended. Please log in again.',
        reason:          data?.reason  ?? null,
        suspended_until: data?.suspended_until ?? null,
      };

      suspensionEventEmitter.emit('forcedLogout', payload);
    }

    const apiError: ApiError = {
      success: false,
      message: error.response?.data?.message || 'An error occurred',
      errors:  error.response?.data?.errors,
      status:  error.response?.status,
    };

    return Promise.reject(apiError);
  }
);

export default apiClient;