import apiClient from "./client";
import {
  LoginCredentials,
  LoginResponse,
  RegisterCredentials,
  RegisterResponse,
  User,
} from "../types/auth";
import { ApiResponse } from "../types/api";

export const authApi = {
  login: async (credentials: LoginCredentials): Promise<LoginResponse> => {
    const response = await apiClient.post<LoginResponse>(
      "/auth/login.php",
      credentials,
    );
    return response.data;
  },

  register: async (
    credentials: RegisterCredentials,
  ): Promise<RegisterResponse> => {
    const response = await apiClient.post<RegisterResponse>(
      "/auth/register.php",
      credentials,
    );
    return response.data;
  },

  logout: async (): Promise<ApiResponse> => {
    const response = await apiClient.post<ApiResponse>("/auth/logout.php");
    return response.data;
  },

  getProfile: async (): Promise<ApiResponse<User>> => {
    const response =
      await apiClient.get<ApiResponse<User>>("/auth/profile.php");
    return response.data;
  },

  updateProfile: async (data: Partial<User>): Promise<ApiResponse<User>> => {
    const response = await apiClient.put<ApiResponse<User>>(
      "/auth/profile.php",
      data,
    );
    return response.data;
  },

  uploadProfilePicture: async (
    uri: string,
  ): Promise<
    ApiResponse<{ profile_picture: string; profile_picture_url: string }>
  > => {
    const filename = uri.split("/").pop() ?? "profile.jpg";
    const ext = filename.split(".").pop()?.toLowerCase() ?? "jpeg";

    const mimeMap: Record<string, string> = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      heic: "image/heic",
      heif: "image/heif",
    };

    const mimeType = mimeMap[ext] ?? "image/jpeg";

    const formData = new FormData();
    formData.append("photo", {
      uri,
      type: mimeType,
      name: `profile.${ext}`,
    } as any);

    const response = await apiClient.post<
      ApiResponse<{ profile_picture: string; profile_picture_url: string }>
    >("/auth/upload-picture.php", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });

    return response.data;
  },
  
  changePassword: async (data: {
    current_password: string;
    new_password: string;
    new_password_confirmation: string;
  }): Promise<ApiResponse> => {
    const response = await apiClient.post<ApiResponse>(
      "/auth/change-password.php",
      data,
    );
    return response.data;
  },
};
