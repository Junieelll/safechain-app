// store/authStore.ts
import { create } from "zustand";
import { storage } from "../utils/storage";
import { authApi } from "../api/auth";
import { User, LoginCredentials, RegisterCredentials } from "../types/auth";
import messaging from "@react-native-firebase/messaging";
import { requestNotificationPermission } from "@/utils/notifications";

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  error: string | null;

  // Actions
  login: (credentials: LoginCredentials, rememberMe?: boolean) => Promise<void>;
  register: (credentials: RegisterCredentials) => Promise<void>;
  logout: () => Promise<void>;
  loadStoredAuth: () => Promise<void>;
  clearError: () => void;
  setUser: (user: User) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isLoading: false,
  isAuthenticated: false,
  error: null,

  setUser: async (user: User) => {
    await storage.setUser(user); // persist to storage too
    set({ user });
  },

  login: async (credentials, rememberMe = false) => {
    set({ isLoading: true, error: null });
    try {
      const response = await authApi.login(credentials);

      if (!response.success)
        throw new Error(response.message || "Login failed");
      if (!response.data?.token || !response.data?.user)
        throw new Error("Invalid response data");

      const { token, user } = response.data;

      await storage.setAuthToken(token);
      await storage.setRememberMe(rememberMe);

      // 👇 Fetch full profile so profile_picture_url is included
      const profileRes = await authApi.getProfile();
      const fullUser =
        profileRes.success && profileRes.data ? profileRes.data : user;

      await storage.setUser(fullUser);

      set({
        user: fullUser,
        token,
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });

      await requestNotificationPermission();
    } catch (error: any) {
      set({ isLoading: false, error: error.message || "Login failed" });
      throw error;
    }
  },

  register: async (credentials) => {
    console.log("📝 Registration starting...");
    set({ isLoading: true, error: null });

    try {
      const response = await authApi.register(credentials);

      if (!response.success) {
        throw new Error(response.message || "Registration failed");
      }

      if (!response.data || !response.data.token || !response.data.user) {
        throw new Error("Invalid response data");
      }

      const { token, user } = response.data;

      console.log("💾 Storing new user data...");

      // Store auth data (auto-login after registration)
      await storage.setAuthToken(token);
      await storage.setUser(user);
      await storage.setRememberMe(true); // Auto-remember after registration

      set({
        user,
        token,
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });

      await requestNotificationPermission();

      console.log("✅ Registration successful");
    } catch (error: any) {
      console.error("❌ Registration error:", error);
      set({
        isLoading: false,
        error: error.message || "Registration failed",
      });
      throw error;
    }
  },

  logout: async () => {
    console.log("🚪 Starting logout process...");

    // Try to notify server, but don't fail if it errors
    try {
      await authApi.logout();
      console.log("✅ Server notified of logout");
    } catch (error: any) {
      console.warn(
        "⚠️ Logout API failed, continuing with local cleanup:",
        error.message,
      );
    }

    // Clear local storage
    console.log("🧹 Clearing local storage...");
    await storage.clearAll();

    // Update state
    set({
      user: null,
      token: null,
      isAuthenticated: false,
      error: null,
    });

    console.log("✅ Logout complete");
  },

  loadStoredAuth: async () => {
    set({ isLoading: true });
    try {
      const rememberMe = await storage.getRememberMe();
      if (!rememberMe) {
        await storage.clearAuth();
        set({ isLoading: false, isAuthenticated: false });
        return;
      }

      const token = await storage.getAuthToken();
      const user = await storage.getUser();

      if (token && user) {
        // Verify with server BEFORE setting authenticated
        try {
          const profileRes = await authApi.getProfile();

          if (profileRes.success && profileRes.data) {
            await storage.setUser(profileRes.data);
            set({
              user: profileRes.data,
              token,
              isAuthenticated: true,
              isLoading: false,
            });
          } else {
            // Profile fetch failed for unknown reason, use stored user
            set({ user, token, isAuthenticated: true, isLoading: false });
          }
        } catch (error: any) {
          // 401 is already handled by the interceptor in client.ts
          // which will emit 'forcedLogout' — so just clear state here
          await storage.clearAll();
          set({ isLoading: false, isAuthenticated: false });
        }
      } else {
        set({ isLoading: false, isAuthenticated: false });
      }
    } catch (error) {
      set({ isLoading: false, isAuthenticated: false });
    }
  },

  clearError: () => set({ error: null }),
}));
