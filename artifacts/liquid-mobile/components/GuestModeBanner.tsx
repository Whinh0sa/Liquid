import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { useColors } from "@/hooks/useColors";
import { useMobileAuth } from "@/lib/auth";

/**
 * Persistent banner shown across tabs while browsing in Guest Preview mode.
 */
export function GuestModeBanner() {
  const colors = useColors();
  const router = useRouter();
  const { isGuestMode, exitGuestMode } = useMobileAuth();

  if (!isGuestMode) return null;

  async function handleSignInPress() {
    await exitGuestMode();
    router.replace("/sign-in");
  }

  return (
    <View
      style={[
        styles.banner,
        {
          backgroundColor: colors.secondary,
          borderColor: colors.primary + "35",
          borderRadius: colors.radius,
        },
      ]}
    >
      <View style={styles.left}>
        <Feather name="eye" size={14} color={colors.secondaryForeground} />
        <Text style={[styles.text, { color: colors.secondaryForeground }]} numberOfLines={1}>
          Guest Preview · Demo data
        </Text>
      </View>
      <TouchableOpacity
        style={[styles.cta, { backgroundColor: colors.primary, borderRadius: colors.radius / 2 }]}
        onPress={handleSignInPress}
        activeOpacity={0.85}
      >
        <Text style={[styles.ctaText, { color: colors.primaryForeground }]}>Sign In</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  left: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  text: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    flex: 1,
  },
  cta: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  ctaText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
});
