// types/auth.ts

export type UserRole = 'admin' | 'bpso' | 'bhert' | 'firefighter' | 'resident';
export type UserStatus = 'active' | 'suspended';

export interface User {
  user_id: string;
  name: string;
  username: string;
  role: UserRole;
  status: UserStatus;
  suspended_until: string | null;
  suspension_reason: string | null;
  created_at: string;
  updated_at: string;
  last_login: string | null;
  profile_picture: string | null;
  profile_picture_url: string | null;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface RegisterCredentials {
  name: string;
  username: string;
  password: string;
  password_confirmation: string;
}

export interface LoginResponse {
  success: boolean;
  message: string;
  data: {
    token: string;
    user: User;
  };
}

export interface RegisterResponse {
  success: boolean;
  message: string;
  data: {
    token: string;
    user: User;
  };
}

export interface AuthError {
  success: false;
  message: string;
  errors?: Record<string, string[]>;
}