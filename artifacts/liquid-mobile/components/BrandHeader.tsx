import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { useColors } from "@/hooks/useColors";
import { useMobileAuth } from "@/lib/auth";
import { GuestModeBanner } from "./GuestModeBanner";

export function BrandHeader() {
  const colors = useColors();
  const router = useRouter();
  const { isSignedIn, signOutAll } = useMobileAuth();

  function handleSignOut() {
    Alert.alert("Sign Out", "Are you sure you want to sign out of Liquid?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign Out",
        style: "destructive",
        onPress: async () => {
          await signOutAll();
          router.replace("/sign-in");
        },
      },
    ]);
  }

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <View style={styles.brandGroup}>
          <Text style={[styles.brand, { color: colors.primary }]}>Liquid</Text>
          <View style={[styles.dot, { backgroundColor: colors.primary }]} />
        </View>
        {isSignedIn && (
          <TouchableOpacity
            style={[
              styles.signOutBtn,
              { borderColor: colors.border, borderRadius: colors.radius / 2 },
            ]}
            onPress={handleSignOut}
            accessibilityLabel="Sign out"
            activeOpacity={0.75}
          >
            <Feather name="log-out" size={14} color={colors.mutedForeground} />
            <Text style={[styles.signOutText, { color: colors.mutedForeground }]}>
              Sign Out
            </Text>
          </TouchableOpacity>
        )}
      </View>
      <GuestModeBanner />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 10,
    marginBottom: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  brand: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 10,
  },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  signOutText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
});
