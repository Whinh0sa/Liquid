import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import { useColors } from "@/hooks/useColors";
import { useMobileAuth } from "@/lib/auth";
import { getPlainErrorMessage, isUnauthorizedError } from "@/lib/errors";

interface QueryErrorViewProps {
  error: unknown;
  resourceLabel?: string;
  onRetry: () => void;
  paddingTop?: number;
}

/**
 * Auth-aware error screen shared across mobile tabs.
 * Distinguishes HTTP 401 responses from network/server errors and offers
 * Sign In, Guest Preview, and Retry paths without trapping the user.
 */
export function QueryErrorView({
  error,
  resourceLabel = "portfolio",
  onRetry,
  paddingTop = 0,
}: QueryErrorViewProps) {
  const colors = useColors();
  const router = useRouter();
  const { isGuestMode, enterGuestMode, signOutAll } = useMobileAuth();
  const [busyAction, setBusyAction] = useState<"signin" | "guest" | null>(null);

  const unauthorized = isUnauthorizedError(error);
  const message = getPlainErrorMessage(
    error,
    `Unable to load ${resourceLabel}. Please check your connection and try again.`,
  );

  async function handleSignIn() {
    setBusyAction("signin");
    try {
      await signOutAll();
      router.replace("/sign-in");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGuestPreview() {
    setBusyAction("guest");
    try {
      await enterGuestMode();
      onRetry();
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.background, paddingTop },
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: unauthorized ? colors.secondary : "#FEF2F2",
          },
        ]}
      >
        <Feather
          name={unauthorized ? "lock" : "wifi-off"}
          size={28}
          color={unauthorized ? colors.primary : colors.destructive}
        />
      </View>

      <Text style={[styles.title, { color: colors.foreground }]}>
        {unauthorized ? "Sign in required" : `Unable to load ${resourceLabel}`}
      </Text>
      <Text style={[styles.description, { color: colors.mutedForeground }]}>
        {message}
      </Text>

      <View style={styles.actions}>
        {unauthorized ? (
          <>
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.primary, borderRadius: colors.radius },
              ]}
              onPress={handleSignIn}
              disabled={busyAction !== null}
              activeOpacity={0.85}
            >
              {busyAction === "signin" ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
                  Sign In
                </Text>
              )}
            </TouchableOpacity>

            {!isGuestMode && (
              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: colors.primary + "35",
                    borderRadius: colors.radius,
                  },
                ]}
                onPress={handleGuestPreview}
                disabled={busyAction !== null}
                activeOpacity={0.85}
              >
                {busyAction === "guest" ? (
                  <ActivityIndicator size="small" color={colors.secondaryForeground} />
                ) : (
                  <Text style={[styles.secondaryBtnText, { color: colors.secondaryForeground }]}>
                    Continue in Guest Preview
                  </Text>
                )}
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.textBtn}
              onPress={onRetry}
              disabled={busyAction !== null}
            >
              <Text style={[styles.textBtnLabel, { color: colors.primary }]}>
                Retry
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.primary, borderRadius: colors.radius },
              ]}
              onPress={onRetry}
              disabled={busyAction !== null}
              activeOpacity={0.85}
            >
              <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
                Retry
              </Text>
            </TouchableOpacity>

            {!isGuestMode && (
              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: colors.primary + "35",
                    borderRadius: colors.radius,
                  },
                ]}
                onPress={handleGuestPreview}
                disabled={busyAction !== null}
                activeOpacity={0.85}
              >
                {busyAction === "guest" ? (
                  <ActivityIndicator size="small" color={colors.secondaryForeground} />
                ) : (
                  <Text style={[styles.secondaryBtnText, { color: colors.secondaryForeground }]}>
                    Continue in Guest Preview
                  </Text>
                )}
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.textBtn}
              onPress={handleSignIn}
              disabled={busyAction !== null}
            >
              <Text style={[styles.textBtnLabel, { color: colors.primary }]}>
                Sign In
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 12,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  title: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  description: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  actions: {
    width: "100%",
    maxWidth: 300,
    gap: 10,
    marginTop: 8,
  },
  primaryBtn: {
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  secondaryBtn: {
    paddingVertical: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  textBtn: {
    paddingVertical: 8,
    alignItems: "center",
  },
  textBtnLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
});
