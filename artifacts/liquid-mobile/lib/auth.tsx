import { useAuth } from "@clerk/clerk-expo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const GUEST_MODE_STORAGE_KEY = "liquid_mobile_guest_preview_v1";
export const GUEST_PREVIEW_TOKEN = "guest-mode";

export interface MobileAuthContextValue {
  /** True once Clerk (if configured) and guest preference have finished initializing. */
  isLoaded: boolean;
  /** True when authenticated with Clerk. */
  isSignedIn: boolean;
  /** True when the user explicitly chose Guest Preview mode. */
  isGuestMode: boolean;
  /** True when EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is configured. */
  isClerkConfigured: boolean;
  /** Activates Guest Preview mode and attaches the guest token contract. */
  enterGuestMode: () => Promise<void>;
  /** Exits Guest Preview mode and clears the auth token getter. */
  exitGuestMode: () => Promise<void>;
  /** Signs out of Clerk (if signed in) and exits Guest Preview mode. */
  signOutAll: () => Promise<void>;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

interface AuthBridgeProps {
  children: React.ReactNode;
  isClerkLoaded: boolean;
  isClerkSignedIn: boolean;
  isClerkConfigured: boolean;
  getClerkToken: () => Promise<string | null>;
  clerkSignOut: () => Promise<void>;
}

function MobileAuthStateProvider({
  children,
  isClerkLoaded,
  isClerkSignedIn,
  isClerkConfigured,
  getClerkToken,
  clerkSignOut,
}: AuthBridgeProps) {
  const queryClient = useQueryClient();
  const [guestLoaded, setGuestLoaded] = useState(false);
  const [isGuestMode, setIsGuestMode] = useState(false);

  // Restore explicit guest preview preference on boot
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(GUEST_MODE_STORAGE_KEY)
      .then((value) => {
        if (!active) return;
        const enabled = value === "true";
        if (enabled && !isClerkSignedIn) {
          setAuthTokenGetter(() => GUEST_PREVIEW_TOKEN);
        }
        setIsGuestMode(enabled);
      })
      .catch(() => {
        // Ignore storage read failure; default to signed-out auth screen
      })
      .finally(() => {
        if (active) setGuestLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [isClerkSignedIn]);

  // Automatically clear guest preview flag once user signs in with Clerk
  useEffect(() => {
    if (isClerkSignedIn && isGuestMode) {
      setIsGuestMode(false);
      AsyncStorage.removeItem(GUEST_MODE_STORAGE_KEY).catch(() => {});
    }
  }, [isClerkSignedIn, isGuestMode]);

  // Synchronize @workspace/api-client-react bearer token getter with auth state
  useEffect(() => {
    if (!isClerkLoaded || !guestLoaded) return;

    if (isClerkSignedIn) {
      setAuthTokenGetter(() => getClerkToken());
    } else if (isGuestMode) {
      // Clear any Clerk getter and explicitly attach the guest token contract
      // supported by artifacts/api-server/src/middlewares/clerkAuth.ts.
      setAuthTokenGetter(null);
      setAuthTokenGetter(() => GUEST_PREVIEW_TOKEN);
    } else {
      setAuthTokenGetter(null);
    }

    return () => {
      setAuthTokenGetter(null);
    };
  }, [isClerkLoaded, guestLoaded, isClerkSignedIn, isGuestMode, getClerkToken]);

  const enterGuestMode = useCallback(async () => {
    setAuthTokenGetter(null);
    setAuthTokenGetter(() => GUEST_PREVIEW_TOKEN);
    setIsGuestMode(true);
    try {
      await AsyncStorage.setItem(GUEST_MODE_STORAGE_KEY, "true");
    } catch {
      // Non-fatal: in-memory guest mode still works
    }
    await queryClient.invalidateQueries();
  }, [queryClient]);

  const exitGuestMode = useCallback(async () => {
    setIsGuestMode(false);
    setAuthTokenGetter(null);
    try {
      await AsyncStorage.removeItem(GUEST_MODE_STORAGE_KEY);
    } catch {
      // Ignore storage failure
    }
    queryClient.clear();
  }, [queryClient]);

  const signOutAll = useCallback(async () => {
    setIsGuestMode(false);
    setAuthTokenGetter(null);
    try {
      await AsyncStorage.removeItem(GUEST_MODE_STORAGE_KEY);
    } catch {
      // Ignore storage failure
    }
    if (isClerkSignedIn) {
      await clerkSignOut();
    }
    queryClient.clear();
  }, [isClerkSignedIn, clerkSignOut, queryClient]);

  const value = useMemo<MobileAuthContextValue>(
    () => ({
      isLoaded: isClerkLoaded && guestLoaded,
      isSignedIn: isClerkSignedIn,
      isGuestMode: !isClerkSignedIn && isGuestMode,
      isClerkConfigured,
      enterGuestMode,
      exitGuestMode,
      signOutAll,
    }),
    [
      isClerkLoaded,
      guestLoaded,
      isClerkSignedIn,
      isGuestMode,
      isClerkConfigured,
      enterGuestMode,
      exitGuestMode,
      signOutAll,
    ],
  );

  return (
    <MobileAuthContext.Provider value={value}>
      {children}
    </MobileAuthContext.Provider>
  );
}

/**
 * Used when ClerkProvider is mounted (EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is set).
 */
export function ClerkMobileAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isLoaded, isSignedIn, getToken, signOut } = useAuth();

  const getClerkToken = useCallback(async () => {
    try {
      return await getToken();
    } catch {
      return null;
    }
  }, [getToken]);

  const clerkSignOut = useCallback(async () => {
    await signOut();
  }, [signOut]);

  return (
    <MobileAuthStateProvider
      isClerkLoaded={isLoaded}
      isClerkSignedIn={Boolean(isSignedIn)}
      isClerkConfigured={true}
      getClerkToken={getClerkToken}
      clerkSignOut={clerkSignOut}
    >
      {children}
    </MobileAuthStateProvider>
  );
}

/**
 * Safe fallback when EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is not configured,
 * allowing Guest Preview mode to work without crashing on launch.
 */
export function FallbackMobileAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const getClerkToken = useCallback(async () => null, []);
  const clerkSignOut = useCallback(async () => {}, []);

  return (
    <MobileAuthStateProvider
      isClerkLoaded={true}
      isClerkSignedIn={false}
      isClerkConfigured={false}
      getClerkToken={getClerkToken}
      clerkSignOut={clerkSignOut}
    >
      {children}
    </MobileAuthStateProvider>
  );
}

export function useMobileAuth(): MobileAuthContextValue {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) {
    throw new Error("useMobileAuth must be used within MobileAuthProvider");
  }
  return ctx;
}
