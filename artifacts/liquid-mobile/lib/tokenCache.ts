import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

export interface TokenCache {
  getToken: (key: string) => Promise<string | undefined | null>;
  saveToken: (key: string, token: string) => Promise<void>;
  clearToken?: (key: string) => Promise<void>;
}

/**
 * Clerk Expo token cache backed by expo-secure-store on native platforms.
 * On web, Clerk manages its own session cookies/storage, so tokenCache is undefined.
 */
function createTokenCache(): TokenCache {
  return {
    getToken: async (key: string) => {
      try {
        return await SecureStore.getItemAsync(key);
      } catch {
        try {
          await SecureStore.deleteItemAsync(key);
        } catch {
          // Ignore cleanup errors on unreadable secure store entries
        }
        return null;
      }
    },
    saveToken: async (key: string, token: string) => {
      try {
        await SecureStore.setItemAsync(key, token);
      } catch {
        // Ignore storage errors so auth flow remains resilient
      }
    },
    clearToken: async (key: string) => {
      try {
        await SecureStore.deleteItemAsync(key);
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

export const tokenCache: TokenCache | undefined =
  Platform.OS !== "web" ? createTokenCache() : undefined;
