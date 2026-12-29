import { ClerkProvider } from "@clerk/clerk-expo";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setBaseUrl } from "@workspace/api-client-react";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useColors } from "@/hooks/useColors";
import {
  ClerkMobileAuthProvider,
  FallbackMobileAuthProvider,
  useMobileAuth,
} from "@/lib/auth";
import { tokenCache } from "@/lib/tokenCache";

if (process.env.EXPO_PUBLIC_DOMAIN) {
  setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);
}

const CLERK_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || "";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (
          typeof error === "object" &&
          error !== null &&
          "status" in error &&
          (error as { status?: unknown }).status === 401
        ) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});

function RootLayoutNav() {
  const { isLoaded, isSignedIn, isGuestMode } = useMobileAuth();
  const segments = useSegments();
  const router = useRouter();
  const colors = useColors();

  const isAuthRoute = segments[0] === "sign-in" || segments[0] === "sign-up";
  const hasAccess = isSignedIn || isGuestMode;

  useEffect(() => {
    if (!isLoaded) return;

    if (!hasAccess && !isAuthRoute) {
      router.replace("/sign-in");
    } else if (hasAccess && isAuthRoute) {
      router.replace("/(tabs)");
    }
  }, [isLoaded, hasAccess, isAuthRoute, router]);

  if (!isLoaded) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      <Stack.Screen name="sign-up" options={{ headerShown: false }} />
      <Stack.Screen
        name="add-item"
        options={{ presentation: "modal", title: "Add Item" }}
      />
      <Stack.Screen
        name="scan-items"
        options={{ presentation: "modal", title: "Scan Items" }}
      />
      <Stack.Screen name="+not-found" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  const content = (
    <GestureHandlerRootView style={styles.flex}>
      <KeyboardProvider>
        <RootLayoutNav />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          {CLERK_PUBLISHABLE_KEY ? (
            <ClerkProvider
              publishableKey={CLERK_PUBLISHABLE_KEY}
              tokenCache={tokenCache}
            >
              <ClerkMobileAuthProvider>{content}</ClerkMobileAuthProvider>
            </ClerkProvider>
          ) : (
            <FallbackMobileAuthProvider>{content}</FallbackMobileAuthProvider>
          )}
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
